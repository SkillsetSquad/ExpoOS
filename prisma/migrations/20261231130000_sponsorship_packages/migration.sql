-- CreateTable
CREATE TABLE "SponsorshipPackage" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "price" DECIMAL(18,3) NOT NULL,
    "capacity" INTEGER,
    "position" INTEGER NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SponsorshipPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipLine" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "deliverable" BOOLEAN NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,

    CONSTRAINT "SponsorshipLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipAssignment" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "packageRevision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "price" DECIMAL(18,3) NOT NULL,
    "unitPrice" DECIMAL(18,3) NOT NULL,
    "units" INTEGER NOT NULL,
    "benefits" JSONB NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SponsorshipAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipDelivery" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "quantity" BIGINT NOT NULL,
    "unit" TEXT NOT NULL,
    "completed" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "SponsorshipDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipPackage_eventId_id_key" ON "SponsorshipPackage"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipLine_packageId_deliverable_position_key" ON "SponsorshipLine"("packageId", "deliverable", "position");

-- CreateIndex
CREATE INDEX "SponsorshipAssignment_eventId_packageId_cancelledAt_idx" ON "SponsorshipAssignment"("eventId", "packageId", "cancelledAt");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipAssignment_companyId_eventId_requestId_key" ON "SponsorshipAssignment"("companyId", "eventId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipDelivery_assignmentId_position_key" ON "SponsorshipDelivery"("assignmentId", "position");

-- AddForeignKey
ALTER TABLE "SponsorshipPackage" ADD CONSTRAINT "SponsorshipPackage_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipLine" ADD CONSTRAINT "SponsorshipLine_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SponsorshipPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipAssignment" ADD CONSTRAINT "SponsorshipAssignment_companyId_eventId_fkey" FOREIGN KEY ("companyId", "eventId") REFERENCES "CompanyEvent"("companyId", "eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipAssignment" ADD CONSTRAINT "SponsorshipAssignment_eventId_packageId_fkey" FOREIGN KEY ("eventId", "packageId") REFERENCES "SponsorshipPackage"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipDelivery" ADD CONSTRAINT "SponsorshipDelivery_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "SponsorshipAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "SponsorshipPackage" ADD CHECK ("price" >= 0 AND "capacity" > 0);
ALTER TABLE "SponsorshipLine" ADD CHECK ("quantity" > 0);
ALTER TABLE "SponsorshipAssignment" ADD CHECK ("units" > 0 AND "unitPrice" >= 0);
ALTER TABLE "SponsorshipDelivery" ADD CHECK ("quantity" > 0 AND "completed" BETWEEN 0 AND "quantity");
