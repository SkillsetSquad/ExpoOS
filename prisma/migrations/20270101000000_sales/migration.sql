-- CreateEnum
CREATE TYPE "SalesOutcome" AS ENUM ('OPEN', 'WON', 'LOST');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "salesVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "SalesStage" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "outcome" "SalesOutcome" NOT NULL DEFAULT 'OPEN',

    CONSTRAINT "SalesStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesLostReason" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "SalesLostReason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesDeal" (
    "id" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "eventId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactId" TEXT,
    "salespersonId" TEXT,
    "stageId" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "value" DECIMAL(24,3) NOT NULL,
    "expectedClose" DATE,
    "closedAt" TIMESTAMPTZ(3),
    "lostReason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesDeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesProposal" (
    "dealId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "price" DECIMAL(18,3) NOT NULL,
    "units" INTEGER NOT NULL,
    "unitPrice" DECIMAL(18,3) NOT NULL,
    "assignmentId" TEXT,

    CONSTRAINT "SalesProposal_pkey" PRIMARY KEY ("dealId")
);

-- CreateTable
CREATE TABLE "SalesFollowUp" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),
    "result" TEXT,

    CONSTRAINT "SalesFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesActivity" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "author" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "requestId" UUID,
    "interactionId" TEXT,

    CONSTRAINT "SalesActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesAttachment" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "requestId" UUID NOT NULL,

    CONSTRAINT "SalesAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesStage_eventId_id_key" ON "SalesStage"("eventId", "id");

-- CreateIndex
CREATE INDEX "SalesLostReason_eventId_position_idx" ON "SalesLostReason"("eventId", "position");

-- CreateIndex
CREATE INDEX "SalesDeal_eventId_stageId_idx" ON "SalesDeal"("eventId", "stageId");

-- CreateIndex
CREATE INDEX "SalesDeal_companyId_eventId_idx" ON "SalesDeal"("companyId", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDeal_eventId_requestId_key" ON "SalesDeal"("eventId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesProposal_assignmentId_key" ON "SalesProposal"("assignmentId");

-- CreateIndex
CREATE INDEX "SalesFollowUp_dealId_endedAt_idx" ON "SalesFollowUp"("dealId", "endedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SalesActivity_interactionId_key" ON "SalesActivity"("interactionId");

-- CreateIndex
CREATE INDEX "SalesActivity_dealId_at_idx" ON "SalesActivity"("dealId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "SalesActivity_dealId_requestId_key" ON "SalesActivity"("dealId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesAttachment_dealId_requestId_key" ON "SalesAttachment"("dealId", "requestId");

-- AddForeignKey
ALTER TABLE "SalesStage" ADD CONSTRAINT "SalesStage_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLostReason" ADD CONSTRAINT "SalesLostReason_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDeal" ADD CONSTRAINT "SalesDeal_companyId_eventId_fkey" FOREIGN KEY ("companyId", "eventId") REFERENCES "CompanyEvent"("companyId", "eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDeal" ADD CONSTRAINT "SalesDeal_companyId_contactId_fkey" FOREIGN KEY ("companyId", "contactId") REFERENCES "CompanyContact"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDeal" ADD CONSTRAINT "SalesDeal_salespersonId_fkey" FOREIGN KEY ("salespersonId") REFERENCES "Membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDeal" ADD CONSTRAINT "SalesDeal_eventId_stageId_fkey" FOREIGN KEY ("eventId", "stageId") REFERENCES "SalesStage"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesProposal" ADD CONSTRAINT "SalesProposal_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "SalesDeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesProposal" ADD CONSTRAINT "SalesProposal_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "SponsorshipAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesFollowUp" ADD CONSTRAINT "SalesFollowUp_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "SalesDeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "SalesDeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "CompanyInteraction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesAttachment" ADD CONSTRAINT "SalesAttachment_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "SalesDeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;


CREATE UNIQUE INDEX "SalesFollowUp_pending" ON "SalesFollowUp" ("dealId") WHERE "endedAt" IS NULL;
INSERT INTO "SalesStage" ("id","eventId","name","position","outcome")
SELECT replace(gen_random_uuid()::text,'-',''), e.id, s.name, s.pos-1,
  CASE s.pos WHEN 7 THEN 'WON' WHEN 8 THEN 'LOST' ELSE 'OPEN' END::"SalesOutcome"
FROM "Event" e CROSS JOIN unnest(ARRAY['New Lead','Contacted','Interested','Proposal Sent','Negotiation','Contract Signed','Closed Won','Closed Lost']) WITH ORDINALITY s(name,pos);
INSERT INTO "SalesLostReason" ("id","eventId","name","position")
SELECT replace(gen_random_uuid()::text,'-',''), e.id, s.name, s.pos-1
FROM "Event" e CROSS JOIN unnest(ARRAY['Budget constraints','Competitor selected','Pricing disagreement','No response','Event postponed','No longer interested','Other']) WITH ORDINALITY s(name,pos);
