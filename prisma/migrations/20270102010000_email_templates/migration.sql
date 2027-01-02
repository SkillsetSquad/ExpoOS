CREATE TABLE "EmailTemplate" (
    "organizationId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "subject" TEXT,
    "html" TEXT,

    CONSTRAINT "EmailTemplate_pkey" PRIMARY KEY ("organizationId", "kind"),
    CONSTRAINT "EmailTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
