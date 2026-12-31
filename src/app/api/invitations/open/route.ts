import { z } from 'zod';
import { defineRoute } from '@/server/entrypoints';
import { CookieResult } from '@/server/entrypoint-policy';
import {
  invitationCookie,
  invitationStatus,
  readInvitation
} from '@/features/workspace/invitations';
import { invitationToken } from '@/features/workspace/validation';
import { requireAppOrigin } from '@/server/request-origin';

function rejectLink(error: string, status: number) {
  return new CookieResult({ error }, invitationCookie('', 0), status);
}

export const POST = defineRoute('public', async ({ request, body }) => {
  requireAppOrigin(request);
  const parsed = z.object({ token: invitationToken }).safeParse(body);
  if (!parsed.success) return rejectLink('Open the latest invitation email.', 400);
  const { token } = parsed.data;
  const invite = await readInvitation(token);
  if (!invite) return rejectLink('Open the latest invitation email.', 404);
  const status = invitationStatus(invite);
  if (status === 'expired' || status === 'revoked') {
    return rejectLink(
      'This invitation is ' + status + '. Ask your team for a new invitation.',
      409
    );
  }
  return new CookieResult({ opened: true }, invitationCookie(token));
});
