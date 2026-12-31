BEGIN;

UPDATE "Invitation"
SET "revokedAt" = CURRENT_TIMESTAMP
WHERE "role" = 'OWNER' AND "acceptedAt" IS NULL AND "revokedAt" IS NULL;

DROP TABLE "BrowserSetupAccess";

COMMIT;
