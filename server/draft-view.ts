import type { Draft } from "@prisma/client";
import { z } from "zod";
import { draftSchema, emptyDraft } from "./domain.js";

const emptyWorkingData = JSON.stringify(emptyDraft);
const previousNoteSchema = z.object({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  recordedAt: z.string().optional(),
});
export type DraftNoteSnapshot = { title: string; body: string; tags: string[] };
export const noteOf = (data: DraftNoteSnapshot): DraftNoteSnapshot => ({
  title: data.title,
  body: data.body,
  tags: data.tags,
});
export const noteEqual = (a: DraftNoteSnapshot, b: DraftNoteSnapshot) =>
  a.title === b.title && a.body === b.body && JSON.stringify(a.tags) === JSON.stringify(b.tags);
export const parsePreviousNote = (raw: unknown) => {
  const parsed = previousNoteSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

export function draftView(draft: Draft) {
  const data = draftSchema.parse(draft.data);
  const savedParsed = draft.savedData ? draftSchema.parse(draft.savedData) : null;
  const hasUnsavedChanges = savedParsed
    ? draft.name !== draft.savedName || JSON.stringify(data) !== JSON.stringify(savedParsed)
    : Boolean(draft.name || JSON.stringify(data) !== emptyWorkingData);
  const savedNote = savedParsed ? noteOf(savedParsed) : null;
  const previousNote = parsePreviousNote(draft.previousNote);
  return { id: draft.id, revision: draft.revision, name: draft.name, data, updatedAt: draft.updatedAt,
    savedAt: draft.savedAt, savedNote, previousNote, hasUnsavedChanges };
}
