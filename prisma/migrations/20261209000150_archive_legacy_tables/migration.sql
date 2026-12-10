-- Retain historical rows before the existing cleanup migration drops the old public tables.
CREATE SCHEMA IF NOT EXISTS "zhaixing_legacy";
ALTER TABLE IF EXISTS "TopicSyncJob" SET SCHEMA "zhaixing_legacy";
ALTER TABLE IF EXISTS "MediaBrief" SET SCHEMA "zhaixing_legacy";
ALTER TABLE IF EXISTS "CreationPlan" SET SCHEMA "zhaixing_legacy";
ALTER TABLE IF EXISTS "ChatAttachment" SET SCHEMA "zhaixing_legacy";
