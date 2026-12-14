ALTER TABLE "Finalization"
  ADD COLUMN "publishedAt" TIMESTAMP(3),
  ADD COLUMN "publicationUpdatedAt" TIMESTAMP(3);

CREATE INDEX "Finalization_ownerId_finalizedAt_position_idx"
  ON "Finalization"("ownerId", "finalizedAt", "position");
