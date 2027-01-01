import 'server-only';

export type AccessPolicy = 'public' | 'signed-in';

export interface Identity {
  userId: string | null;
}

type ReadIdentity = () => Promise<Identity>;
export interface OperationInput {
  params: Record<string, string | string[]>;
  query: Record<string, string>;
  body: unknown;
  /** The body exactly as it arrived, for checking a signature. */
  rawBody?: string;
  request?: Request;
}

/** A result that also sets a cookie, such as a guest's sign-in. */
export class CookieResult<Result> {
  constructor(
    readonly body: Result,
    readonly cookie: string,
    readonly status = 200
  ) {}
}

/** A private WebP image. Immutable responses require a versioned URL. */
export class ImageResult {
  constructor(
    readonly data: Uint8Array,
    readonly immutable = true
  ) {}
}

export class DownloadResult {
  constructor(
    readonly data: Uint8Array,
    readonly name: string,
    readonly mime: string
  ) {}
}

type Operation<Result> = (input: OperationInput, identity: Identity) => Promise<Result>;

const anonymous: Identity = { userId: null };
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const maxBodyBytes = 64 * 1024;
// One 5 MB file plus room for the multipart boundaries and the other fields.
const maxUploadBytes = 5 * 1024 * 1024 + 16 * 1024;
const maxQueryLength = 8 * 1024;
const responseHeaders = {
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff'
};

const errorMessages = {
  400: 'Bad request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not found',
  409: 'Conflict',
  413: 'Request body too large',
  414: 'Query string too long',
  415: 'Unsupported request body type',
  429: 'Too many attempts',
  500: 'Internal server error',
  503: 'Service unavailable'
} as const;

export class OperationError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 429 | 503,
    message?: string
  ) {
    super(message ?? errorMessages[status]);
  }
}

function errorResponse(status: keyof typeof errorMessages): Response {
  return Response.json({ error: errorMessages[status] }, { status, headers: responseHeaders });
}

async function authorize(policy: AccessPolicy, readIdentity: ReadIdentity) {
  if (policy === 'public') return { identity: anonymous } as const;
  if (policy !== 'signed-in') {
    throw new Error('Unknown access policy');
  }

  const identity = await readIdentity();
  if (!identity.userId) return { status: 401 } as const;
  return { identity } as const;
}

function isAllowedBrowserRequest(request: Request): boolean {
  const site = request.headers.get('Sec-Fetch-Site');
  if (site === 'cross-site' || site === 'same-site') return false;

  // Cross-origin browser code cannot set this header without CORS permission.
  return safeMethods.has(request.method) || request.headers.get('X-ExpoOS-Request') === '1';
}

async function readBody(
  request: Request,
  multipart: boolean,
  limit: number
): Promise<{ body: unknown; rawBody?: string } | { status: 400 | 413 | 415 }> {
  if (request.body === null) return { body: undefined };
  if (safeMethods.has(request.method)) return { status: 400 };

  const mediaType = request.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== (multipart ? 'multipart/form-data' : 'application/json'))
    return { status: 415 };
  const contentLength = Number(request.headers.get('Content-Length'));
  if (contentLength > limit) return { status: 413 };

  const reader = request.body.getReader();
  // Kept as they arrive: a buffer of the whole limit would cost megabytes for every request.
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        return { status: 413 };
      }
      chunks.push(chunk.value);
    }
    const bytes = Buffer.concat(chunks, size);
    if (multipart) {
      const form = await new Response(bytes, {
        headers: { 'Content-Type': request.headers.get('Content-Type')! }
      }).formData();
      return { body: form };
    }
    const rawBody = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const body: unknown = JSON.parse(rawBody);
    return { body, rawBody };
  } catch {
    return { status: 400 };
  } finally {
    reader.releaseLock();
  }
}

export function createEntrypoints(
  readIdentity: ReadIdentity,
  reportUnexpectedError?: (error: unknown, request: Request) => void
) {
  function defineRoute<Result>(
    policy: AccessPolicy,
    operation: Operation<Result>,
    format: 'json' | 'multipart' = 'json',
    multipartLimit = maxUploadBytes,
    jsonLimit = maxBodyBytes
  ) {
    return async function handle(
      request: Request,
      context?: { params: Promise<Record<string, string | string[]>> }
    ): Promise<Response> {
      try {
        if (policy !== 'public' && !isAllowedBrowserRequest(request)) return errorResponse(403);
        const access = await authorize(policy, readIdentity);
        if (access.status) return errorResponse(access.status);

        const url = new URL(request.url);
        if (url.search.length > maxQueryLength) return errorResponse(414);
        const entries = [...url.searchParams];
        const query = Object.fromEntries(entries);
        if (Object.keys(query).length !== entries.length) return errorResponse(400);

        const rawAuth = policy === 'public' && url.pathname.startsWith('/api/auth/');
        if (
          rawAuth &&
          request.method === 'POST' &&
          !request.headers.get('content-type')?.startsWith('application/json')
        )
          return errorResponse(415);
        const multipart = format === 'multipart';
        const payload = await readBody(
          rawAuth ? request.clone() : request,
          multipart,
          multipart ? multipartLimit : jsonLimit
        );
        if ('status' in payload) {
          if (payload.status === 415)
            return Response.json(
              {
                error:
                  format === 'multipart'
                    ? 'Expected a multipart/form-data request body'
                    : 'Expected an application/json request body'
              },
              { status: 415, headers: responseHeaders }
            );
          return errorResponse(payload.status);
        }

        const { body, rawBody } = payload;
        const input = { params: (await context?.params) ?? {}, query, body, rawBody, request };
        const result = await operation(input, access.identity);
        if (result instanceof Response && policy === 'public') return result;
        if (result instanceof DownloadResult) {
          return new Response(new Uint8Array(result.data), {
            headers: {
              ...responseHeaders,
              'Content-Type': result.mime,
              'Content-Disposition':
                "attachment; filename*=UTF-8''" +
                encodeURIComponent(result.name).replace(
                  /['()*]/g,
                  (c) => '%' + c.charCodeAt(0).toString(16)
                ),
              'Content-Security-Policy': "default-src 'none'; sandbox"
            }
          });
        }
        if (result instanceof ImageResult) {
          return new Response(new Uint8Array(result.data), {
            headers: {
              ...responseHeaders,
              'Cache-Control': result.immutable
                ? 'private, max-age=31536000, immutable'
                : 'private, no-store',
              'Content-Type': 'image/webp'
            }
          });
        }
        if (result instanceof CookieResult) {
          return Response.json(result.body, {
            status: result.status,
            headers: { ...responseHeaders, 'Set-Cookie': result.cookie }
          });
        }
        return Response.json(result, { headers: responseHeaders });
      } catch (error) {
        if (error instanceof OperationError) {
          return Response.json(
            { error: error.message },
            { status: error.status, headers: responseHeaders }
          );
        }
        reportUnexpectedError?.(error, request);
        return errorResponse(500);
      }
    };
  }

  async function runAction<Result>(
    policy: Exclude<AccessPolicy, 'public'>,
    operation: Operation<Result>,
    input: unknown
  ): Promise<Result> {
    const access = await authorize(policy, readIdentity);
    if (access.status) throw new Error(errorMessages[access.status]);
    return operation({ params: {}, query: {}, body: input }, access.identity);
  }

  return { defineRoute, runAction };
}
