-- Add single previous text-only version snapshot on Draft
ALTER TABLE "Draft" ADD COLUMN "previousNote" JSONB;
