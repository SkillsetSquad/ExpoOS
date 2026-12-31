-- CreateEnum
CREATE TYPE "CompanyEventRole" AS ENUM ('SPONSOR', 'EXHIBITOR', 'BOTH');

-- CreateEnum
CREATE TYPE "CompanyInteractionChannel" AS ENUM ('NOTE', 'EMAIL', 'WHATSAPP', 'CALL', 'MEETING', 'OTHER');

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "organizationId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "website" TEXT,
    "websiteDomain" TEXT,
    "industry" TEXT,
    "country" TEXT,
    "email" TEXT,
    "whatsapp" TEXT,
    "billingName" TEXT,
    "billingTaxId" TEXT,
    "billingEmail" TEXT,
    "billingAddress" TEXT,
    "managerId" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyLogo" (
    "companyId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "CompanyLogo_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "CompanyContact" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "email" TEXT,
    "whatsapp" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CompanyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyEvent" (
    "companyId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "role" "CompanyEventRole" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CompanyEvent_pkey" PRIMARY KEY ("companyId","eventId")
);

-- CreateTable
CREATE TABLE "CompanyEventContact" (
    "companyId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,

    CONSTRAINT "CompanyEventContact_pkey" PRIMARY KEY ("companyId","eventId","contactId")
);

-- CreateTable
CREATE TABLE "CompanyInteraction" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "eventId" TEXT,
    "contactId" TEXT,
    "channel" "CompanyInteractionChannel" NOT NULL,
    "summary" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,

    CONSTRAINT "CompanyInteraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorshipPayment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amount" DECIMAL(18,3) NOT NULL,
    "paidOn" DATE NOT NULL,
    "reference" TEXT,
    "receiptId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SponsorshipPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Company_organizationId_normalizedName_id_idx" ON "Company"("organizationId", "normalizedName", "id");

-- CreateIndex
CREATE INDEX "Company_organizationId_websiteDomain_idx" ON "Company"("organizationId", "websiteDomain");

-- CreateIndex
CREATE INDEX "Company_managerId_idx" ON "Company"("managerId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyContact_companyId_email_key" ON "CompanyContact"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyContact_companyId_id_key" ON "CompanyContact"("companyId", "id");

-- CreateIndex
CREATE INDEX "CompanyEvent_eventId_companyId_idx" ON "CompanyEvent"("eventId", "companyId");

-- CreateIndex
CREATE INDEX "CompanyEventContact_companyId_contactId_idx" ON "CompanyEventContact"("companyId", "contactId");

-- CreateIndex
CREATE INDEX "CompanyInteraction_companyId_occurredAt_id_idx" ON "CompanyInteraction"("companyId", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "CompanyInteraction_companyId_eventId_occurredAt_id_idx" ON "CompanyInteraction"("companyId", "eventId", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "SponsorshipPayment_companyId_paidOn_id_idx" ON "SponsorshipPayment"("companyId", "paidOn", "id");

-- CreateIndex
CREATE INDEX "SponsorshipPayment_companyId_eventId_receiptId_idx" ON "SponsorshipPayment"("companyId", "eventId", "receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipPayment_companyId_eventId_id_key" ON "SponsorshipPayment"("companyId", "eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorshipPayment_companyId_eventId_requestId_key" ON "SponsorshipPayment"("companyId", "eventId", "requestId");

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyLogo" ADD CONSTRAINT "CompanyLogo_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyContact" ADD CONSTRAINT "CompanyContact_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEvent" ADD CONSTRAINT "CompanyEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEvent" ADD CONSTRAINT "CompanyEvent_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEventContact" ADD CONSTRAINT "CompanyEventContact_companyId_eventId_fkey" FOREIGN KEY ("companyId", "eventId") REFERENCES "CompanyEvent"("companyId", "eventId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEventContact" ADD CONSTRAINT "CompanyEventContact_companyId_contactId_fkey" FOREIGN KEY ("companyId", "contactId") REFERENCES "CompanyContact"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyInteraction" ADD CONSTRAINT "CompanyInteraction_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyInteraction" ADD CONSTRAINT "CompanyInteraction_companyId_eventId_fkey" FOREIGN KEY ("companyId", "eventId") REFERENCES "CompanyEvent"("companyId", "eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyInteraction" ADD CONSTRAINT "CompanyInteraction_companyId_contactId_fkey" FOREIGN KEY ("companyId", "contactId") REFERENCES "CompanyContact"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipPayment" ADD CONSTRAINT "SponsorshipPayment_companyId_eventId_fkey" FOREIGN KEY ("companyId", "eventId") REFERENCES "CompanyEvent"("companyId", "eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsorshipPayment" ADD CONSTRAINT "SponsorshipPayment_companyId_eventId_receiptId_fkey" FOREIGN KEY ("companyId", "eventId", "receiptId") REFERENCES "SponsorshipPayment"("companyId", "eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Receipts add revenue and refunds subtract it.
ALTER TABLE "SponsorshipPayment" ADD CONSTRAINT "SponsorshipPayment_amount_direction_check"
CHECK (("receiptId" IS NULL AND "amount" > 0) OR ("receiptId" IS NOT NULL AND "amount" < 0));
