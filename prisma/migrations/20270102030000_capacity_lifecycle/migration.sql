ALTER TABLE "Event" ADD COLUMN "waitlistEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateEnum
CREATE TYPE "WaitlistState" AS ENUM ('WAITING', 'OFFERED', 'CLAIMED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CapacityJobKind" AS ENUM ('STOCK_MAIL', 'WAITLIST_MAIL');

-- AlterEnum
ALTER TYPE "HoldSource" ADD VALUE 'WAITLIST';

-- AlterTable
ALTER TABLE "TicketHold" ADD COLUMN     "expiredAt" TIMESTAMPTZ(3),
ADD COLUMN     "footprint" JSONB;

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" BIGSERIAL NOT NULL,
    "eventId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "heldDelta" INTEGER NOT NULL DEFAULT 0,
    "committedDelta" INTEGER NOT NULL DEFAULT 0,
    "retainedDelta" INTEGER NOT NULL DEFAULT 0,
    "footprint" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "state" "WaitlistState" NOT NULL DEFAULT 'WAITING',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "offeredAt" TIMESTAMPTZ(3),
    "offerHoldId" TEXT,
    "tokenDigest" TEXT,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CapacityJob" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" "CapacityJobKind" NOT NULL,
    "payload" JSONB NOT NULL,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "error" TEXT,

    CONSTRAINT "CapacityJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CapacityReceipt" (
    "eventId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CapacityReceipt_pkey" PRIMARY KEY ("eventId","operation","requestId")
);

-- CreateIndex
CREATE INDEX "InventoryMovement_eventId_id_idx" ON "InventoryMovement"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_offerHoldId_key" ON "WaitlistEntry"("offerHoldId");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_tokenDigest_key" ON "WaitlistEntry"("tokenDigest");

-- CreateIndex
CREATE INDEX "WaitlistEntry_eventId_state_joinedAt_id_idx" ON "WaitlistEntry"("eventId", "state", "joinedAt", "id");

-- CreateIndex
CREATE INDEX "CapacityJob_finishedAt_availableAt_idx" ON "CapacityJob"("finishedAt", "availableAt");

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "TicketType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_offerHoldId_fkey" FOREIGN KEY ("offerHoldId") REFERENCES "TicketHold"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapacityJob" ADD CONSTRAINT "CapacityJob_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapacityReceipt" ADD CONSTRAINT "CapacityReceipt_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A reservation has exactly one terminal outcome.
ALTER TABLE "TicketHold" ADD CONSTRAINT "TicketHold_one_terminal"
  CHECK (num_nonnulls("confirmedAt", "releasedAt", "expiredAt") <= 1);
CREATE INDEX "TicketHold_due" ON "TicketHold" ("expiresAt", "eventId")
  WHERE "confirmedAt" IS NULL AND "releasedAt" IS NULL AND "expiredAt" IS NULL;
CREATE UNIQUE INDEX "WaitlistEntry_live_identity"
  ON "WaitlistEntry" ("eventId", "ticketId", "emailKey")
  WHERE "state" IN ('WAITING', 'OFFERED');
CREATE UNIQUE INDEX "TicketType_eventId_id_key" ON "TicketType" ("eventId", id);
ALTER TABLE "TicketHold" ADD CONSTRAINT "TicketHold_event_ticket_fkey"
  FOREIGN KEY ("eventId", "ticketId") REFERENCES "TicketType" ("eventId", "id") ON DELETE CASCADE;
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_event_ticket_fkey"
  FOREIGN KEY ("eventId", "ticketId") REFERENCES "TicketType" ("eventId", "id") ON DELETE CASCADE;

-- Snapshot the currently effective entitlement of legacy live holds. Earlier entitlements were
-- never stored. Leave terminal rows untouched instead of attributing a footprint to them.
UPDATE "TicketHold" h
SET "footprint" = jsonb_build_object(
  'ticketId', t.id, 'allocationId', t."allocationId",
  'validFrom', t."validFrom", 'validThrough', t."validThrough",
  'days', COALESCE((
    SELECT COALESCE(
      jsonb_agg(to_char(d, 'YYYY-MM-DD') ORDER BY d) FILTER (
        WHERE (t."validFrom" IS NULL OR d >= t."validFrom") AND
              (t."validThrough" IS NULL OR d <= t."validThrough")
      ),
      jsonb_agg(to_char(d, 'YYYY-MM-DD') ORDER BY d)
    )
    FROM generate_series(
      COALESCE(e."startDate", e."endDate")::timestamp,
      LEAST(COALESCE(e."endDate", e."startDate"), COALESCE(e."startDate", e."endDate") + 365)::timestamp,
      '1 day'
    ) d
  ), '[]'::jsonb), 'units', 1
)
FROM "TicketType" t, "Event" e
WHERE h."ticketId" = t.id AND h."eventId" = e.id
  AND h."confirmedAt" IS NULL AND h."releasedAt" IS NULL;

INSERT INTO "InventoryMovement" ("eventId", "subjectId", "reason", "heldDelta", "footprint")
SELECT "eventId", id, 'BASELINE_HOLD', 1, "footprint" FROM "TicketHold"
WHERE "confirmedAt" IS NULL AND "releasedAt" IS NULL;
INSERT INTO "InventoryMovement" ("eventId", "subjectId", "reason", "committedDelta", "retainedDelta")
SELECT "eventId", id, 'BASELINE_REGISTRATION',
  ("cancelledAt" IS NULL)::int, ("cancelledAt" IS NOT NULL)::int
FROM "AttendeeRegistration" WHERE "releasedAt" IS NULL;
INSERT INTO "InventoryMovement" ("eventId", "subjectId", "reason", "committedDelta", "retainedDelta", "footprint")
SELECT "eventId", id, 'BASELINE_TICKET', (state = 'ISSUED')::int, "holdsStock"::int,
  jsonb_build_object('ticketId', "ticketId")
FROM "TicketIssuance" WHERE state = 'ISSUED' OR "holdsStock";

CREATE FUNCTION record_capacity_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_held int := 0;
  new_held int := 0;
  old_committed int := 0;
  new_committed int := 0;
  old_retained int := 0;
  new_retained int := 0;
  movement_reason text;
  movement_footprint jsonb;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'TicketHold' THEN
      IF TG_OP = 'UPDATE' THEN
        old_held := (num_nonnulls(OLD."confirmedAt", OLD."releasedAt", OLD."expiredAt") = 0)::int;
      END IF;
      new_held := (num_nonnulls(NEW."confirmedAt", NEW."releasedAt", NEW."expiredAt") = 0)::int;
      movement_reason := CASE
        WHEN NEW."confirmedAt" IS NOT NULL THEN 'CONSUME'
        WHEN NEW."expiredAt" IS NOT NULL THEN 'EXPIRE'
        WHEN NEW."releasedAt" IS NOT NULL THEN 'RELEASE'
        ELSE 'RESERVE'
      END;
      movement_footprint := NEW."footprint";
    WHEN 'AttendeeRegistration' THEN
      IF TG_OP = 'UPDATE' THEN
        old_committed := (OLD."cancelledAt" IS NULL AND OLD."releasedAt" IS NULL)::int;
        old_retained := (OLD."cancelledAt" IS NOT NULL AND OLD."releasedAt" IS NULL)::int;
      END IF;
      new_committed := (NEW."cancelledAt" IS NULL AND NEW."releasedAt" IS NULL)::int;
      new_retained := (NEW."cancelledAt" IS NOT NULL AND NEW."releasedAt" IS NULL)::int;
      movement_reason := CASE WHEN new_committed > old_committed THEN 'REGISTER'
        WHEN new_retained > old_retained THEN 'RETAIN'
        WHEN old_retained > new_retained THEN 'RELEASE_RETAINED' ELSE 'CANCEL' END;
    WHEN 'TicketIssuance' THEN
      IF TG_OP = 'UPDATE' THEN
        old_committed := (OLD.state = 'ISSUED')::int;
        old_retained := OLD."holdsStock"::int;
      END IF;
      new_committed := (NEW.state = 'ISSUED')::int;
      new_retained := NEW."holdsStock"::int;
      movement_reason := 'TICKET_STOCK';
      movement_footprint := jsonb_build_object('ticketId', NEW."ticketId") ||
        COALESCE(jsonb_strip_nulls(jsonb_build_object(
          'allocationId', NEW.snapshot->'allocationId',
          'validFrom', NEW.snapshot->'validFrom', 'validThrough', NEW.snapshot->'validThrough'
        )), '{}'::jsonb);
  END CASE;
  IF (new_held, new_committed, new_retained) <> (old_held, old_committed, old_retained) THEN
    INSERT INTO "InventoryMovement"
      ("eventId", "subjectId", "reason", "heldDelta", "committedDelta", "retainedDelta", "footprint", "createdAt")
    VALUES (NEW."eventId", NEW.id, movement_reason,
      new_held - old_held, new_committed - old_committed, new_retained - old_retained, movement_footprint, clock_timestamp());
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "TicketHold_movement" AFTER INSERT OR UPDATE OF "confirmedAt", "releasedAt", "expiredAt"
  ON "TicketHold" FOR EACH ROW EXECUTE FUNCTION record_capacity_movement();
CREATE TRIGGER "AttendeeRegistration_movement" AFTER INSERT OR UPDATE OF "cancelledAt", "releasedAt"
  ON "AttendeeRegistration" FOR EACH ROW EXECUTE FUNCTION record_capacity_movement();
CREATE TRIGGER "TicketIssuance_movement" AFTER INSERT OR UPDATE OF state, "holdsStock"
  ON "TicketIssuance" FOR EACH ROW EXECUTE FUNCTION record_capacity_movement();
