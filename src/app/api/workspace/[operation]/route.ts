import { z } from 'zod';
import { createApiKey, revokeApiKey } from '@/features/api/keys';
import { changeVerification, disconnectSmtp, saveSmtp, testSmtp } from '@/features/email/settings';
import {
  prepareVisualTemplate,
  previewEmailTemplate,
  updateEmailTemplate
} from '@/features/email/template-settings';
import { defineRoute } from '@/server/entrypoints';
import { CookieResult, OperationError } from '@/server/entrypoint-policy';
import {
  acceptInvitation,
  createInvitation,
  invitationCookie,
  manageInvitation,
  tokenFromRequest
} from '@/features/workspace/invitations';
import { changeMembership } from '@/features/workspace/members';
import { saveEvent } from '@/features/workspace/events';
import { updateOrganization } from '@/features/workspace/settings';
import { input, recordId } from '@/features/workspace/validation';
import { requireAppOrigin } from '@/server/request-origin';

const withId = z.object({ id: recordId });
const memberVersion = withId.extend({ revision: z.int().nonnegative() });

export const POST = defineRoute('signed-in', async ({ params, body, request }, identity) => {
  requireAppOrigin(request);
  const userId = identity.userId!;
  switch (params.operation) {
    case 'organization':
      await updateOrganization(userId, body);
      return { saved: true };
    case 'email-smtp':
      await saveSmtp(userId, request!.headers, body);
      return { saved: true };
    case 'email-disconnect':
      await disconnectSmtp(userId, request!.headers, body);
      return { disconnected: true };
    case 'email-test':
      await testSmtp(userId, body);
      return { accepted: true };
    case 'email-template-visual':
      return prepareVisualTemplate(userId, body);
    case 'email-template-preview':
      return previewEmailTemplate(userId, body);
    case 'email-template-save':
      return updateEmailTemplate(userId, request!.headers, body);
    case 'email-template-restore':
      return updateEmailTemplate(userId, request!.headers, body, true);
    case 'email-verification':
      await changeVerification(userId, request!.headers, body);
      return { saved: true };
    case 'create-event':
      return saveEvent(userId, body);
    case 'edit-event':
      return saveEvent(userId, body, input(withId, body).id);
    case 'invite':
      return createInvitation(userId, body);
    case 'manage-invite': {
      const { id, action } = input(withId.extend({ action: z.enum(['resend', 'revoke']) }), body);
      return manageInvitation(userId, id, action);
    }
    case 'edit-member': {
      const { id, revision } = input(memberVersion, body);
      await changeMembership(userId, id, revision, body);
      return { saved: true };
    }
    case 'remove-member': {
      const { id, revision } = input(memberVersion, body);
      await changeMembership(userId, id, revision);
      return { removed: true };
    }
    case 'create-api-key':
      return createApiKey(userId, body);
    case 'revoke-api-key':
      return revokeApiKey(userId, input(withId, body).id);
    case 'accept-invitation':
      await acceptInvitation(userId, tokenFromRequest(request!));
      return new CookieResult({ accepted: true }, invitationCookie('', 0));
    default:
      throw new OperationError(404);
  }
});
