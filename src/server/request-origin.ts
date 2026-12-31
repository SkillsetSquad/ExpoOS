import 'server-only';

import { appHost, appOrigin } from '@/features/auth/config';
import { OperationError } from './entrypoint-policy';

/** Rejects writes that did not come from this app's own pages. */
export function requireAppOrigin(request: Request | undefined) {
  if (
    request?.headers.get('origin') !== appOrigin ||
    request.headers.get('host')?.toLowerCase() !== appHost ||
    request.headers.get('X-ExpoOS-Request') !== '1'
  )
    throw new OperationError(403);
}
