-- CreateEnum
CREATE TYPE "CancellationPolicy" AS ENUM ('RELEASE', 'KEEP');

-- CreateEnum
CREATE TYPE "AllocationCounting" AS ENUM ('PER_DAY', 'EVENT');

-- CreateEnum
CREATE TYPE "HoldSource" AS ENUM ('API', 'PUBLIC');

-- AlterTable
ALTER TABLE "AttendeeRegistration" ADD COLUMN     "releasedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "cancellationPolicy" "CancellationPolicy" NOT NULL DEFAULT 'RELEASE',
ADD COLUMN     "capacityVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dailyCapacity" INTEGER,
ADD COLUMN     "holdMinutes" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "lowStockPercent" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "publicCheckout" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TicketIssuance" ADD COLUMN     "holdsStock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paymentReference" TEXT;

-- AlterTable
ALTER TABLE "TicketType" ADD COLUMN     "allocationId" TEXT;

-- CreateTable
CREATE TABLE "EventDayCapacity" (
    "eventId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "capacity" INTEGER NOT NULL,

    CONSTRAINT "EventDayCapacity_pkey" PRIMARY KEY ("eventId","day")
);

-- CreateTable
CREATE TABLE "CapacityAllocation" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "counting" "AllocationCounting" NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,

    CONSTRAINT "CapacityAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketHold" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "source" "HoldSource" NOT NULL,
    "clientKey" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "issuanceId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockAlert" (
    "eventId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockAlert_pkey" PRIMARY KEY ("eventId","scope")
);

-- CreateIndex
CREATE INDEX "CapacityAllocation_eventId_position_idx" ON "CapacityAllocation"("eventId", "position");

-- CreateIndex
CREATE INDEX "TicketHold_eventId_expiresAt_idx" ON "TicketHold"("eventId", "expiresAt");

-- CreateIndex
CREATE INDEX "TicketHold_ticketId_expiresAt_idx" ON "TicketHold"("ticketId", "expiresAt");

-- CreateIndex
CREATE INDEX "TicketHold_clientKey_expiresAt_idx" ON "TicketHold"("clientKey", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TicketHold_eventId_requestId_key" ON "TicketHold"("eventId", "requestId");

-- CreateIndex
CREATE INDEX "TicketType_allocationId_idx" ON "TicketType"("allocationId");

-- AddForeignKey
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "CapacityAllocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDayCapacity" ADD CONSTRAINT "EventDayCapacity_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapacityAllocation" ADD CONSTRAINT "CapacityAllocation_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketHold" ADD CONSTRAINT "TicketHold_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketHold" ADD CONSTRAINT "TicketHold_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "TicketType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketHold" ADD CONSTRAINT "TicketHold_issuanceId_fkey" FOREIGN KEY ("issuanceId") REFERENCES "TicketIssuance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Places cancelled before this release were given back when they were cancelled.
UPDATE "AttendeeRegistration" SET "releasedAt" = "cancelledAt" WHERE "cancelledAt" IS NOT NULL;

CREATE UNIQUE INDEX "CapacityAllocation_default" ON "CapacityAllocation" ("eventId") WHERE "isDefault";

ALTER TABLE "CapacityAllocation" ADD CONSTRAINT "CapacityAllocation_capacity" CHECK ("capacity" >= 0);
ALTER TABLE "EventDayCapacity" ADD CONSTRAINT "EventDayCapacity_capacity" CHECK ("capacity" >= 0);
