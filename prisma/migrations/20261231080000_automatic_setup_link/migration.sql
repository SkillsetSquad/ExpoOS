CREATE TABLE "BrowserSetupAccess" (
    "id" INTEGER NOT NULL,
    "nonce" TEXT NOT NULL,

    CONSTRAINT "BrowserSetupAccess_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BrowserSetupAccess_singleton" CHECK ("id" = 1)
);
