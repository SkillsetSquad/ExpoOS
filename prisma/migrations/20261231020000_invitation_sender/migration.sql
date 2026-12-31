-- Record who sent each invitation so it can be revoked when that person loses admin access.
ALTER TABLE "Invitation" ADD COLUMN "invitedById" TEXT;

UPDATE "Invitation" AS i
  SET "invitedById" = a."actorId"
  FROM "AuditEntry" AS a
  WHERE a."action" = 'invitation.created' AND a."targetId" = i."id";
