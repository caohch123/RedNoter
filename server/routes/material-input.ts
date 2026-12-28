import { z } from "zod";
import { db } from "../config.js";
import { missing } from "../http-helpers.js";

export const materialKindSchema = z.enum(["post", "title", "body", "selling_point", "image", "video"]);

export async function requireMaterialFolder(ownerId: string, folderId: string | null | undefined) {
  if (!folderId) return;
  const folder = await db.materialFolder.findFirst({ where: { id: folderId, ownerId }, select: { id: true } });
  if (!folder) throw missing("没有找到目标文件夹");
}
