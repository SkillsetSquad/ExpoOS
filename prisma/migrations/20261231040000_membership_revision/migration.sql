ALTER TABLE "Membership" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;

-- Organization-wide access applies to the events that existed at the time.
UPDATE "AuditEntry" AS entry
SET "affectedEventIds" = ARRAY(
  SELECT event.id FROM "Event" AS event
  WHERE event."organizationId" = entry."organizationId"
    AND event."createdAt" <= entry."createdAt"
)
WHERE (
  entry.action = 'membership.created'
  AND entry.details ->> 'role' IN ('OWNER', 'ADMIN')
) OR (
  entry.action IN ('membership.updated', 'membership.removed')
  AND (
    COALESCE(entry.details #>> '{before,role}' = 'ADMIN', false)
    <> COALESCE(entry.details #>> '{after,role}' = 'ADMIN', false)
  )
);
