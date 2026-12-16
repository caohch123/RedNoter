-- CreateTable
CREATE TABLE IF NOT EXISTS "MobilePublishConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "appId" TEXT NOT NULL DEFAULT '',
    "launchEnvironment" TEXT NOT NULL DEFAULT 'trial',
    "publicUrl" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MobilePublishConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MobileHandoff" (
    "id" TEXT NOT NULL,
    "finalizationId" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "ticketHash" TEXT NOT NULL,
    "receiverHash" TEXT,
    "snapshot" JSONB NOT NULL,
    "events" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MobileHandoff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "MobileHandoff_finalizationId_key" ON "MobileHandoff"("finalizationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MobileHandoff_ownerId_updatedAt_idx" ON "MobileHandoff"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MobileHandoff_ticketHash_idx" ON "MobileHandoff"("ticketHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MobileHandoff_receiverHash_idx" ON "MobileHandoff"("receiverHash");

-- Some existing installations already have both tables from prisma db push.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = '"MobileHandoff"'::regclass
      AND conname = 'MobileHandoff_finalizationId_fkey'
  ) THEN
    ALTER TABLE "MobileHandoff" ADD CONSTRAINT "MobileHandoff_finalizationId_fkey" FOREIGN KEY ("finalizationId") REFERENCES "Finalization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

  END IF;
END $$;
