-- DropForeignKey
ALTER TABLE "WorkspaceFile" DROP CONSTRAINT "WorkspaceFile_draftId_fkey";

-- DropForeignKey
ALTER TABLE "WorkspaceVersion" DROP CONSTRAINT "WorkspaceVersion_fileId_fkey";

-- CreateTable
CREATE TABLE "TopicCategory" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "slug" TEXT,
    "name" TEXT NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "color" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TopicCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicWatch" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "categoryId" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "autoSync" BOOLEAN NOT NULL DEFAULT false,
    "lastSyncedAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TopicWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicItem" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "categoryId" UUID,
    "watchId" UUID,
    "dedupKey" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'manual',
    "sourceNoteId" TEXT,
    "sourceUrl" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "author" TEXT NOT NULL DEFAULT '',
    "authorId" TEXT,
    "noteType" TEXT NOT NULL DEFAULT 'image',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "likes" INTEGER NOT NULL DEFAULT 0,
    "favorites" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "heatScore" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TEXT,
    "mediaRefs" JSONB NOT NULL DEFAULT '[]',
    "metadata" JSONB,
    "status" TEXT NOT NULL DEFAULT 'active',
    "savedMaterialId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TopicItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicSyncJob" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "watchId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "mode" TEXT NOT NULL DEFAULT 'auto',
    "input" JSONB,
    "result" JSONB,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TopicSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialFolder" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialItem" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "folderId" UUID,
    "dedupKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourceType" TEXT NOT NULL DEFAULT 'manual',
    "sourceTopicItemId" UUID,
    "sourceNoteId" TEXT,
    "sourceUrl" TEXT,
    "author" TEXT NOT NULL DEFAULT '',
    "likes" INTEGER NOT NULL DEFAULT 0,
    "mediaRefs" JSONB NOT NULL DEFAULT '[]',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TopicCategory_ownerId_sortOrder_idx" ON "TopicCategory"("ownerId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "TopicCategory_ownerId_name_key" ON "TopicCategory"("ownerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "TopicCategory_ownerId_slug_key" ON "TopicCategory"("ownerId", "slug");

-- CreateIndex
CREATE INDEX "TopicWatch_ownerId_updatedAt_idx" ON "TopicWatch"("ownerId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TopicWatch_ownerId_keyword_key" ON "TopicWatch"("ownerId", "keyword");

-- CreateIndex
CREATE INDEX "TopicItem_ownerId_status_createdAt_idx" ON "TopicItem"("ownerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "TopicItem_ownerId_categoryId_createdAt_idx" ON "TopicItem"("ownerId", "categoryId", "createdAt");

-- CreateIndex
CREATE INDEX "TopicItem_ownerId_watchId_createdAt_idx" ON "TopicItem"("ownerId", "watchId", "createdAt");

-- CreateIndex
CREATE INDEX "TopicItem_ownerId_heatScore_idx" ON "TopicItem"("ownerId", "heatScore");

-- CreateIndex
CREATE INDEX "TopicItem_ownerId_likes_idx" ON "TopicItem"("ownerId", "likes");

-- CreateIndex
CREATE UNIQUE INDEX "TopicItem_ownerId_dedupKey_key" ON "TopicItem"("ownerId", "dedupKey");

-- CreateIndex
CREATE INDEX "TopicSyncJob_ownerId_createdAt_idx" ON "TopicSyncJob"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "TopicSyncJob_watchId_createdAt_idx" ON "TopicSyncJob"("watchId", "createdAt");

-- CreateIndex
CREATE INDEX "TopicSyncJob_status_updatedAt_idx" ON "TopicSyncJob"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "MaterialFolder_ownerId_sortOrder_idx" ON "MaterialFolder"("ownerId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialFolder_ownerId_name_key" ON "MaterialFolder"("ownerId", "name");

-- CreateIndex
CREATE INDEX "MaterialItem_ownerId_kind_updatedAt_idx" ON "MaterialItem"("ownerId", "kind", "updatedAt");

-- CreateIndex
CREATE INDEX "MaterialItem_ownerId_folderId_updatedAt_idx" ON "MaterialItem"("ownerId", "folderId", "updatedAt");

-- CreateIndex
CREATE INDEX "MaterialItem_ownerId_likes_idx" ON "MaterialItem"("ownerId", "likes");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialItem_ownerId_dedupKey_key" ON "MaterialItem"("ownerId", "dedupKey");

-- AddForeignKey
ALTER TABLE "WorkspaceFile" ADD CONSTRAINT "WorkspaceFile_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "Draft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceVersion" ADD CONSTRAINT "WorkspaceVersion_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "WorkspaceFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicWatch" ADD CONSTRAINT "TopicWatch_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "TopicCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicItem" ADD CONSTRAINT "TopicItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "TopicCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicItem" ADD CONSTRAINT "TopicItem_watchId_fkey" FOREIGN KEY ("watchId") REFERENCES "TopicWatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicSyncJob" ADD CONSTRAINT "TopicSyncJob_watchId_fkey" FOREIGN KEY ("watchId") REFERENCES "TopicWatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialItem" ADD CONSTRAINT "MaterialItem_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "MaterialFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
