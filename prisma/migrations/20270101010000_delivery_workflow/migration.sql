-- CreateEnum
CREATE TYPE "DeliveryProgress" AS ENUM ('PENDING', 'IN_PROGRESS', 'CONFIRMED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "DeliveryApproval" AS ENUM ('NOT_SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED');

-- AlterTable
ALTER TABLE "SponsorshipLine" ADD COLUMN     "deadline" DATE,
ADD COLUMN     "deadlineOffsetDays" INTEGER,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "ownerId" TEXT;

-- AlterTable
ALTER TABLE "SponsorshipDelivery" ADD COLUMN     "approval" "DeliveryApproval" NOT NULL DEFAULT 'NOT_SUBMITTED',
ADD COLUMN     "deadline" DATE,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "status" "DeliveryProgress" NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "DeliveryAttachment" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "DeliveryAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryActivity" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryAttachment_deliveryId_requestId_key" ON "DeliveryAttachment"("deliveryId", "requestId");

-- CreateIndex
CREATE INDEX "DeliveryActivity_deliveryId_at_idx" ON "DeliveryActivity"("deliveryId", "at");

-- CreateIndex
CREATE INDEX "SponsorshipDelivery_ownerId_idx" ON "SponsorshipDelivery"("ownerId");

-- AddForeignKey
ALTER TABLE "SponsorshipLine" ADD CONSTRAINT "SponsorshipLine_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryAttachment" ADD CONSTRAINT "DeliveryAttachment_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "SponsorshipDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryActivity" ADD CONSTRAINT "DeliveryActivity_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "SponsorshipDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipDelivery" ADD CONSTRAINT "SponsorshipDelivery_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Keep previously recorded delivery counts and flag incomplete setup via nullable fields.
UPDATE "SponsorshipDelivery"
SET "status" = CASE WHEN "completed" = "quantity" THEN 'COMPLETED'::"DeliveryProgress"
                    ELSE 'IN_PROGRESS'::"DeliveryProgress" END
WHERE "completed" > 0;
