ALTER TABLE "AuditEntry"
  ADD COLUMN "affectedEventIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Each recorded grant is unique per event and permission. A grant present
-- in only one snapshot represents an access change for that event.
UPDATE "AuditEntry" AS entry
SET "affectedEventIds" = ARRAY(
  SELECT DISTINCT grant_row.grant ->> 'eventId'
  FROM (
    SELECT value AS grant
    FROM jsonb_array_elements(COALESCE(entry.details #> '{before,grants}', '[]'::jsonb))
    UNION ALL
    SELECT value
    FROM jsonb_array_elements(COALESCE(
      entry.details #> '{after,grants}', entry.details -> 'grants', '[]'::jsonb
    ))
  ) AS grant_row
  WHERE grant_row.grant ->> 'eventId' IS NOT NULL
  GROUP BY grant_row.grant
  HAVING COUNT(*) = 1
)
WHERE entry.action IN ('membership.created', 'membership.updated', 'membership.removed');

CREATE INDEX "AuditEntry_affectedEventIds_idx" ON "AuditEntry" USING GIN ("affectedEventIds");
