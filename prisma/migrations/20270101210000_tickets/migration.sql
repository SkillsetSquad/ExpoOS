-- CreateEnum
CREATE TYPE "TicketPricing" AS ENUM ('FREE', 'PAID');

-- CreateEnum
CREATE TYPE "TicketTaxMode" AS ENUM ('NONE', 'INCLUSIVE', 'EXCLUSIVE');

-- CreateEnum
CREATE TYPE "TicketVisibility" AS ENUM ('PUBLIC', 'HIDDEN', 'INVITE_ONLY', 'ACCESS_CODE', 'INTERNAL');

-- CreateEnum
CREATE TYPE "TicketControl" AS ENUM ('DRAFT', 'OPEN', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TicketIssuanceState" AS ENUM ('PENDING', 'ISSUED', 'DECLINED', 'STALE', 'VOIDED');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "ticketCapacity" INTEGER;

-- CreateTable
CREATE TABLE "TicketCategory" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "TicketCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketType" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "categoryId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "pricing" "TicketPricing" NOT NULL,
    "price" DECIMAL(18,3) NOT NULL,
    "currency" TEXT NOT NULL,
    "taxMode" "TicketTaxMode" NOT NULL,
    "taxLabel" TEXT NOT NULL,
    "taxRate" DECIMAL(6,3) NOT NULL,
    "inventory" INTEGER NOT NULL,
    "minPurchase" INTEGER NOT NULL,
    "maxPurchase" INTEGER NOT NULL,
    "maxPerAttendee" INTEGER NOT NULL,
    "salesStart" TIMESTAMPTZ(3),
    "salesEnd" TIMESTAMPTZ(3),
    "validFrom" DATE,
    "validThrough" DATE,
    "benefits" TEXT NOT NULL,
    "terms" TEXT NOT NULL,
    "cancellationPolicy" TEXT NOT NULL,
    "approvalRequired" BOOLEAN NOT NULL,
    "transferEligible" BOOLEAN NOT NULL,
    "waitlistEligible" BOOLEAN NOT NULL,
    "visibility" "TicketVisibility" NOT NULL,
    "control" "TicketControl" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketCredential" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "visibility" "TicketVisibility" NOT NULL,
    "digest" TEXT NOT NULL,
    "attendeeId" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketIssuance" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "attendeeId" TEXT NOT NULL,
    "registrationId" TEXT,
    "credentialId" TEXT,
    "state" "TicketIssuanceState" NOT NULL,
    "requestId" TEXT NOT NULL,
    "code" TEXT,
    "snapshot" JSONB,
    "complimentary" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "TicketIssuance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TicketCategory_eventId_position_idx" ON "TicketCategory"("eventId", "position");

-- CreateIndex
CREATE INDEX "TicketType_eventId_createdAt_id_idx" ON "TicketType"("eventId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "TicketType_categoryId_idx" ON "TicketType"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketType_eventId_requestId_key" ON "TicketType"("eventId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketCredential_digest_key" ON "TicketCredential"("digest");

-- CreateIndex
CREATE INDEX "TicketCredential_eventId_ticketId_revokedAt_idx" ON "TicketCredential"("eventId", "ticketId", "revokedAt");

-- CreateIndex
CREATE INDEX "TicketCredential_attendeeId_idx" ON "TicketCredential"("attendeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketIssuance_code_key" ON "TicketIssuance"("code");

-- CreateIndex
CREATE INDEX "TicketIssuance_ticketId_state_idx" ON "TicketIssuance"("ticketId", "state");

-- CreateIndex
CREATE INDEX "TicketIssuance_registrationId_state_idx" ON "TicketIssuance"("registrationId", "state");

-- CreateIndex
CREATE INDEX "TicketIssuance_eventId_state_createdAt_idx" ON "TicketIssuance"("eventId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "TicketIssuance_attendeeId_idx" ON "TicketIssuance"("attendeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketIssuance_eventId_requestId_key" ON "TicketIssuance"("eventId", "requestId");

-- AddForeignKey
ALTER TABLE "TicketCategory" ADD CONSTRAINT "TicketCategory_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "TicketCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketCredential" ADD CONSTRAINT "TicketCredential_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketCredential" ADD CONSTRAINT "TicketCredential_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "TicketType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketCredential" ADD CONSTRAINT "TicketCredential_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "Attendee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketIssuance" ADD CONSTRAINT "TicketIssuance_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketIssuance" ADD CONSTRAINT "TicketIssuance_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "TicketType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketIssuance" ADD CONSTRAINT "TicketIssuance_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "Attendee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketIssuance" ADD CONSTRAINT "TicketIssuance_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "AttendeeRegistration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketIssuance" ADD CONSTRAINT "TicketIssuance_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "TicketCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "TicketIssuance_active_attendee" ON "TicketIssuance" ("eventId", "attendeeId")
WHERE "state" IN ('PENDING', 'ISSUED');

ALTER TABLE "TicketIssuance" ADD CONSTRAINT "TicketIssuance_requires_registration"
CHECK ("state" <> 'ISSUED' OR ("registrationId" IS NOT NULL AND "code" IS NOT NULL));
