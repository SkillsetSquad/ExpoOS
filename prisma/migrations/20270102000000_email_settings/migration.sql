CREATE TABLE "EmailSettings" (
    "organizationId" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "verificationRequired" BOOLEAN NOT NULL DEFAULT true,
    "hostname" TEXT,
    "port" INTEGER,
    "username" TEXT,
    "passwordEncrypted" TEXT,
    "fromAddress" TEXT,
    "fromName" TEXT,

    CONSTRAINT "EmailSettings_pkey" PRIMARY KEY ("organizationId"),
    CONSTRAINT "EmailSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
