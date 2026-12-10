import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { workspaceRef } from "./domain.js";

export type FileRef = z.infer<typeof workspaceRef>;
type Tx = Prisma.TransactionClient;

export function fileRef(file: { id: string; name: string; mime: string }, version: { id: string; version: number }): FileRef {
  return { fileId: file.id, name: file.name, mime: file.mime, versionId: version.id, version: version.version };
}

export async function workspaceFiles(tx: Tx, draftId: string) {
  return tx.workspaceFile.findMany({
    where: { draftId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    include: { versions: { orderBy: { version: "desc" } } },
  });
}
