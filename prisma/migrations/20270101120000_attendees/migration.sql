-- AlterEnum
ALTER TYPE "EventPermission" ADD VALUE 'ATTENDEES';

-- CreateTable
CREATE TABLE "Attendee" (
    "id" TEXT NOT NULL,
    "organizationId" INTEGER NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3),
    "phone" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "company" TEXT NOT NULL DEFAULT '',
    "companyId" TEXT,
    "jobTitle" TEXT NOT NULL DEFAULT '',
    "industry" TEXT NOT NULL DEFAULT '',
    "socials" TEXT[],
    "tags" TEXT[],
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "mergedIntoId" TEXT,

    CONSTRAINT "Attendee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendeePhoto" (
    "attendeeId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "AttendeePhoto_pkey" PRIMARY KEY ("attendeeId")
);

-- CreateTable
CREATE TABLE "AttendeeRegistration" (
    "id" TEXT NOT NULL,
    "attendeeId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "answers" JSONB NOT NULL,
    "registeredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "AttendeeRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendeeEntry" (
    "id" TEXT NOT NULL,
    "attendeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "details" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendeeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Attendee_organizationId_firstName_lastName_id_idx" ON "Attendee"("organizationId", "firstName", "lastName", "id");

-- CreateIndex
CREATE INDEX "Attendee_organizationId_phone_idx" ON "Attendee"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "Attendee_mergedIntoId_idx" ON "Attendee"("mergedIntoId");

-- CreateIndex
CREATE INDEX "AttendeeRegistration_attendeeId_registeredAt_idx" ON "AttendeeRegistration"("attendeeId", "registeredAt");

-- CreateIndex
CREATE INDEX "AttendeeRegistration_eventId_registeredAt_idx" ON "AttendeeRegistration"("eventId", "registeredAt");

-- CreateIndex
CREATE INDEX "AttendeeEntry_attendeeId_at_idx" ON "AttendeeEntry"("attendeeId", "at");

-- AddForeignKey
ALTER TABLE "Attendee" ADD CONSTRAINT "Attendee_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendee" ADD CONSTRAINT "Attendee_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendee" ADD CONSTRAINT "Attendee_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Attendee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendeePhoto" ADD CONSTRAINT "AttendeePhoto_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "Attendee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendeeRegistration" ADD CONSTRAINT "AttendeeRegistration_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "Attendee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendeeRegistration" ADD CONSTRAINT "AttendeeRegistration_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendeeEntry" ADD CONSTRAINT "AttendeeEntry_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "Attendee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A merged identity and a cancelled registration retain their history.
CREATE UNIQUE INDEX "Attendee_active_email" ON "Attendee" ("organizationId","emailKey") WHERE "mergedIntoId" IS NULL;
CREATE UNIQUE INDEX "Registration_active_event" ON "AttendeeRegistration" ("attendeeId","eventId") WHERE "cancelledAt" IS NULL;
