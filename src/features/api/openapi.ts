import 'server-only';
import { appOrigin } from '@/features/auth/config';
import type { Operation, Param } from './define';
import { keyedGroups } from './registry';
import { apiBasePath } from './scopes';

function schema({ type, description }: Param) {
  if (type === 'file') return { type: 'string', format: 'binary', description };
  if (type === 'array') return { type, items: {}, description };
  return { type, description };
}

function describe(group: string, operation: Operation) {
  const inPath = [...operation.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name: name!,
    in: 'path',
    required: true,
    schema: { type: 'string' }
  }));
  const inQuery = (operation.query ?? []).map((param) => ({
    name: param.name,
    in: 'query',
    required: !!param.required,
    description: param.description,
    schema: { type: param.type }
  }));
  const required = operation.body?.filter((param) => param.required).map((param) => param.name);
  return {
    operationId: group + '.' + operation.id,
    tags: [group],
    summary: operation.title,
    description: [operation.summary, ...(operation.notes ?? [])].join(' '),
    parameters: [...inPath, ...inQuery],
    ...(operation.body
      ? {
          requestBody: {
            required: !!required?.length,
            content: {
              [operation.multipart ? 'multipart/form-data' : 'application/json']: {
                schema: {
                  type: 'object',
                  properties: Object.fromEntries(
                    operation.body.map((param) => [param.name, schema(param)])
                  ),
                  ...(required?.length ? { required } : {})
                },
                ...(operation.example?.body ? { example: operation.example.body } : {})
              }
            }
          }
        }
      : {}),
    responses: {
      [operation.status ?? 200]:
        typeof operation.response === 'string'
          ? {
              description: operation.response,
              content: { 'application/octet-stream': {} }
            }
          : {
              description: 'OK',
              content: { 'application/json': { example: operation.response } }
            }
    }
  };
}

export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const group of keyedGroups)
    for (const operation of group.operations)
      (paths[operation.path] ??= {})[operation.method.toLowerCase()] = describe(
        group.id,
        operation
      );
  return {
    openapi: '3.1.0',
    info: { title: 'ExpoOS API', version: '1' },
    servers: [{ url: appOrigin + apiBasePath }],
    components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer' } } },
    security: [{ apiKey: [] }],
    tags: keyedGroups.map((group) => ({ name: group.id, description: group.description })),
    paths
  };
}
