-- CreateTable
CREATE TABLE "Form" (
    "id" TEXT NOT NULL,
    "organizationId" INTEGER NOT NULL,
    "eventId" TEXT,
    "title" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Form_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormVersion" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "schemaHash" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedBy" TEXT NOT NULL,
    "withdrawnAt" TIMESTAMPTZ(3),

    CONSTRAINT "FormVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormField" (
    "versionId" TEXT NOT NULL,
    "logicalKey" TEXT NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,

    CONSTRAINT "FormField_pkey" PRIMARY KEY ("versionId","logicalKey")
);

-- CreateTable
CREATE TABLE "FormBinding" (
    "eventId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "ticketId" TEXT,
    "versionId" TEXT NOT NULL,

    CONSTRAINT "FormBinding_pkey" PRIMARY KEY ("eventId","scope")
);

-- CreateTable
CREATE TABLE "FormPin" (
    "eventId" TEXT NOT NULL,
    "holdId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,

    CONSTRAINT "FormPin_pkey" PRIMARY KEY ("holdId","scope")
);

-- CreateTable
CREATE TABLE "FormSubmission" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "validatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnswerIndex" (
    "eventId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "text" TEXT,
    "number" DOUBLE PRECISION,
    "flag" BOOLEAN,
    "date" DATE,

    CONSTRAINT "AnswerIndex_pkey" PRIMARY KEY ("submissionId","fieldKey","ordinal")
);

-- CreateTable
CREATE TABLE "FormCommand" (
    "scope" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormCommand_pkey" PRIMARY KEY ("scope","actorId","requestId")
);

-- CreateIndex
CREATE INDEX "Form_organizationId_eventId_createdAt_id_idx" ON "Form"("organizationId", "eventId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Form_eventId_id_key" ON "Form"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FormVersion_formId_version_key" ON "FormVersion"("formId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "FormVersion_eventId_id_key" ON "FormVersion"("eventId", "id");

-- CreateIndex
CREATE INDEX "FormField_versionId_position_idx" ON "FormField"("versionId", "position");

-- CreateIndex
CREATE INDEX "FormBinding_versionId_idx" ON "FormBinding"("versionId");

-- CreateIndex
CREATE INDEX "FormPin_versionId_idx" ON "FormPin"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "FormSubmission_registrationId_versionId_key" ON "FormSubmission"("registrationId", "versionId");

-- CreateIndex
CREATE UNIQUE INDEX "FormSubmission_eventId_id_key" ON "FormSubmission"("eventId", "id");

-- CreateIndex
CREATE INDEX "AnswerIndex_eventId_fieldKey_text_submissionId_idx" ON "AnswerIndex"("eventId", "fieldKey", "text", "submissionId");

-- CreateIndex
CREATE INDEX "AnswerIndex_eventId_fieldKey_number_submissionId_idx" ON "AnswerIndex"("eventId", "fieldKey", "number", "submissionId");

-- CreateIndex
CREATE INDEX "AnswerIndex_eventId_fieldKey_flag_submissionId_idx" ON "AnswerIndex"("eventId", "fieldKey", "flag", "submissionId");

-- CreateIndex
CREATE INDEX "AnswerIndex_eventId_fieldKey_date_submissionId_idx" ON "AnswerIndex"("eventId", "fieldKey", "date", "submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "AttendeeRegistration_eventId_id_key" ON "AttendeeRegistration"("eventId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Event_organizationId_id_key" ON "Event"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TicketHold_eventId_id_key" ON "TicketHold"("eventId", "id");

-- AddForeignKey
ALTER TABLE "Form" ADD CONSTRAINT "Form_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Form" ADD CONSTRAINT "Form_organizationId_eventId_fkey" FOREIGN KEY ("organizationId", "eventId") REFERENCES "Event"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormVersion" ADD CONSTRAINT "FormVersion_eventId_formId_fkey" FOREIGN KEY ("eventId", "formId") REFERENCES "Form"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormField" ADD CONSTRAINT "FormField_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "FormVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormBinding" ADD CONSTRAINT "FormBinding_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormBinding" ADD CONSTRAINT "FormBinding_eventId_ticketId_fkey" FOREIGN KEY ("eventId", "ticketId") REFERENCES "TicketType"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormBinding" ADD CONSTRAINT "FormBinding_eventId_versionId_fkey" FOREIGN KEY ("eventId", "versionId") REFERENCES "FormVersion"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormPin" ADD CONSTRAINT "FormPin_eventId_holdId_fkey" FOREIGN KEY ("eventId", "holdId") REFERENCES "TicketHold"("eventId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormPin" ADD CONSTRAINT "FormPin_eventId_versionId_fkey" FOREIGN KEY ("eventId", "versionId") REFERENCES "FormVersion"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_eventId_registrationId_fkey" FOREIGN KEY ("eventId", "registrationId") REFERENCES "AttendeeRegistration"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_eventId_versionId_fkey" FOREIGN KEY ("eventId", "versionId") REFERENCES "FormVersion"("eventId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerIndex" ADD CONSTRAINT "AnswerIndex_eventId_submissionId_fkey" FOREIGN KEY ("eventId", "submissionId") REFERENCES "FormSubmission"("eventId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "FormBinding" ADD CONSTRAINT "FormBinding_scope_check"
CHECK (("ticketId" IS NULL AND "scope" = '@event') OR ("ticketId" IS NOT NULL AND "scope" = "ticketId"));

ALTER TABLE "AnswerIndex" ADD CONSTRAINT "AnswerIndex_one_type_check"
CHECK (num_nonnulls("text", "number", "flag", "date") = 1);

-- Withdrawal changes availability, while the published definition remains readable.
CREATE FUNCTION "protect_form_version"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."withdrawnAt" IS NULL AND NEW."withdrawnAt" IS NOT NULL
    AND (to_jsonb(OLD) - 'withdrawnAt') = (to_jsonb(NEW) - 'withdrawnAt') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Published form versions are immutable';
END;
$$;

CREATE TRIGGER "FormVersion_immutable" BEFORE UPDATE OR DELETE ON "FormVersion"
FOR EACH ROW EXECUTE FUNCTION "protect_form_version"();

CREATE FUNCTION "protect_form_field"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published form fields are immutable';
END;
$$;

CREATE TRIGGER "FormField_immutable" BEFORE UPDATE OR DELETE ON "FormField"
FOR EACH ROW EXECUTE FUNCTION "protect_form_field"();
