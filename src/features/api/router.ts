import 'server-only';
import { imageKinds } from '@/features/workspace/event-types';
import { recordId } from '@/features/workspace/validation';
import { runAsApiKey } from '@/server/api-principal';
import { OperationError } from '@/server/entrypoint-policy';
import { defineRoute } from '@/server/entrypoints';
import { reachOf, type Operation, type Param } from './define';
import { authenticateApiKey, countRequest, type ApiKeyPrincipal } from './keys';
import { matchRoutes, type Route } from './registry';
import { apiBasePath, grants, requestsPerMinute } from './scopes';

const maxJsonBytes = 1024 * 1024;

function failure(status: number, error: string, headers: Record<string, string> = {}) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

const isObject = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function matchesType(value: unknown, type: Param['type']) {
  if (type === 'integer') return Number.isInteger(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return isObject(value);
  if (type === 'file') return value instanceof File;
  return typeof value === type;
}

/** The documented fields are the accepted ones, so a misspelt field never passes silently. */
function checkFields(entries: [string, unknown][], params: Param[], multipart = false) {
  const values = new Map(entries);
  if (values.size !== entries.length) throw new OperationError(400, 'Send each field once.');
  for (const [name, value] of entries) {
    const param = params.find((item) => item.name === name);
    if (!param) throw new OperationError(400, 'Unknown field: ' + name + '.');
    // Form and query values arrive as text, and null clears an optional field.
    const checked = multipart ? param.type === 'file' : value !== null || param.required;
    // Number('') is 0, so a blank or mistyped revision must stop here.
    const badNumber = multipart && param.type === 'integer' && !/^\d+$/.test(String(value));
    if (badNumber || (checked && !matchesType(value, param.type)))
      throw new OperationError(400, name + ' must be of type ' + param.type + '.');
  }
  for (const param of params)
    if (param.required && !values.has(param.name))
      throw new OperationError(400, 'Missing required field: ' + param.name + '.');
}

function checkInput(operation: Operation, query: Record<string, string>, body: unknown) {
  checkFields(Object.entries(query), operation.query ?? [], true);
  if (operation.multipart) {
    if (!(body instanceof FormData)) throw new OperationError(400, 'Send multipart/form-data.');
    checkFields([...body.entries()], operation.body ?? [], true);
    return body;
  }
  const json = body ?? {};
  if (!isObject(json)) throw new OperationError(400, 'Send a JSON object.');
  checkFields(Object.entries(json), operation.body ?? []);
  return json;
}

function validParams(params: Record<string, string>) {
  return Object.entries(params).every(([name, value]) =>
    name === 'kind' ? imageKinds.some((kind) => kind === value) : recordId.safeParse(value).success
  );
}

function refusal(key: ApiKeyPrincipal, { group, operation, params }: Route) {
  if (group.resource && !grants(key.scopes, group.resource, operation.access))
    return failure(403, `This key needs the ${group.resource}:${operation.access} permission.`);
  if (!validParams(params)) return failure(404, 'Not found');
  const reach = reachOf(operation);
  if (reach === 'all-events' && !key.allEvents)
    return failure(403, 'This endpoint needs a key for all events.');
  // The same answer as a missing event, so a key cannot discover other events.
  if (reach === 'event' && !key.allEvents && !key.eventIds.includes(params.eventId!))
    return failure(404, 'Not found');
  return null;
}

/**
 * A running server hands every POST and DELETE a body stream, even when nothing was sent.
 * Without this, an action with no fields would be refused for lacking a Content-Type.
 */
async function withoutEmptyBody(request: Request) {
  if (request.method === 'GET' || !request.body) return request;
  const reader = request.clone().body!.getReader();
  let chunk = await reader.read();
  while (!chunk.done && !chunk.value.byteLength) chunk = await reader.read();
  void reader.cancel();
  return chunk.done
    ? new Request(request.url, { method: request.method, headers: request.headers })
    : request;
}

async function dispatch(request: Request, key: ApiKeyPrincipal) {
  const path = new URL(request.url).pathname.slice(apiBasePath.length);
  const routes = matchRoutes(path.split('/').filter(Boolean));
  if (!routes.length) return failure(404, 'Not found');
  const route = routes.find((item) => item.operation.method === request.method);
  if (!route)
    return failure(405, 'Method not allowed', {
      Allow: [...new Set(routes.map((item) => item.operation.method))].join(', ')
    });
  const refused = refusal(key, route);
  if (refused) return refused;

  const { operation, params } = route;
  // The key is already checked; this adds body limits and error answers.
  const handle = defineRoute(
    'public',
    async ({ query, body }) => {
      const checked = checkInput(operation, query, body);
      const result = await runAsApiKey(
        {
          actorId: key.actorId,
          name: 'API key · ' + key.name,
          agreements: grants(key.scopes, 'sponsorship', 'write'),
          attendees: grants(key.scopes, 'attendees', operation.access),
          eventOnly: !key.allEvents
        },
        () => operation.run({ key, userId: key.actorId, params, query, body: checked as never })
      );
      if (operation.status && !(result instanceof Response))
        return Response.json(result, {
          status: operation.status,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
        });
      return result;
    },
    operation.multipart ? 'multipart' : 'json',
    undefined,
    maxJsonBytes
  );
  return handle(await withoutEmptyBody(request));
}

export async function handleApi(request: Request): Promise<Response> {
  try {
    const key = await authenticateApiKey(request.headers.get('authorization'));
    if (!key)
      return failure(401, 'Send a valid API key as Authorization: Bearer <key>.', {
        'WWW-Authenticate': 'Bearer'
      });
    const rate = await countRequest(key.id);
    const response = rate.allowed
      ? await dispatch(request, key)
      : failure(429, 'Too many requests. Wait and try again.', {
          'Retry-After': String(rate.retryAfter)
        });
    response.headers.set('X-RateLimit-Limit', String(requestsPerMinute));
    response.headers.set('X-RateLimit-Remaining', String(rate.remaining));
    return response;
  } catch (error) {
    console.error(
      'ExpoOS API request failed',
      request.method,
      new URL(request.url).pathname,
      error
    );
    return failure(500, 'Internal server error');
  }
}
