ALTER TABLE "Invitation" ADD COLUMN "lastIssuedById" TEXT;

-- The original sender remains recorded separately from the latest resend.
UPDATE "Invitation" AS invite
SET "lastIssuedById" = latest."actorId"
FROM (
  SELECT DISTINCT ON ("targetId") "targetId", "actorId" FROM "AuditEntry"
  WHERE action = 'invitation.resent' AND "targetId" IS NOT NULL
  ORDER BY "targetId", "createdAt" DESC, id DESC
) AS latest
WHERE invite.id = latest."targetId";

UPDATE "AuditEntry" AS entry
SET "affectedEventIds" = ARRAY(
  SELECT DISTINCT grant_row."eventId" FROM "InviteGrant" AS grant_row
  WHERE grant_row."invitationId" = entry."targetId"
)
WHERE entry.action IN ('invitation.created', 'invitation.resent', 'invitation.revoked', 'invitation.accepted');
