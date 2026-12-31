BEGIN;
CREATE TYPE "EventStatus" AS ENUM ('DRAFT','PLANNING','PUBLISHED','LIVE','COMPLETED','CANCELLED');
ALTER TABLE "Event"
  ADD COLUMN "slug" TEXT,
  ADD COLUMN "status" "EventStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "everPublished" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "country" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "venue" TEXT,
  ADD COLUMN "expectedAttendance" INTEGER,
  ADD COLUMN "revenueTarget" DECIMAL(18,3),
  ADD COLUMN "expenseBudget" DECIMAL(18,3),
  ADD COLUMN "managerId" TEXT REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "public_dates" CHECK ("status" NOT IN ('PUBLISHED','LIVE') OR
    ("everPublished" AND "startDate" IS NOT NULL AND "endDate" IS NOT NULL AND "endDate">="startDate"));
CREATE UNIQUE INDEX "Event_slug_key" ON "Event"("slug");
CREATE INDEX "Event_managerId_idx" ON "Event"("managerId");
DO $$
DECLARE r RECORD; base TEXT; candidate TEXT; n INTEGER;
BEGIN
 FOR r IN SELECT id,name FROM "Event" ORDER BY "createdAt",id LOOP
   base := coalesce(nullif(trim(both '-' from left(regexp_replace(lower(r.name),'[^a-z0-9]+','-','g'),90)),''),'event');
   candidate := base;
   n := 1;
   WHILE EXISTS (SELECT FROM "Event" WHERE slug=candidate) LOOP
     n := n+1;
     candidate := base || '-' || n;
   END LOOP;
   UPDATE "Event" SET slug=candidate WHERE id=r.id;
 END LOOP;
END $$;
ALTER TABLE "Event" ALTER COLUMN "slug" SET NOT NULL;
CREATE TABLE "EventImage" (
  "eventId" TEXT NOT NULL REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('logo','banner')),
  "data" BYTEA NOT NULL,
  PRIMARY KEY ("eventId","kind")
);
COMMIT;
