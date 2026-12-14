import type { Finalization } from "@prisma/client";
import { zipSync } from "fflate";
import { db } from "./config.js";
import { ApiError } from "./http-helpers.js";
import { mediaBytes } from "./media.js";

export function orderedImages(item: Pick<Finalization, "coverId" | "imageIds">) {
  return [...new Set(item.coverId ? [item.coverId, ...item.imageIds] : item.imageIds)];
}

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
};

export async function publishPackage(item: Finalization) {
  const files: Record<string, Uint8Array> = {};
  const tags = item.tags.map(tag => tag.replace(/^[#＃\s]+/, "").trim()).filter(Boolean).map(tag => `#${tag}`).join(" ");
  files["文案.txt"] = Buffer.from([item.title, item.body, tags].filter(Boolean).join("\n\n"));
  const images = item.videoId ? (item.coverId ? [item.coverId] : []) : orderedImages(item);
  const ids = item.videoId ? [...images, item.videoId] : images;
  const rows = await db.media.findMany({ where: { draftId: item.draftId, id: { in: ids } } });
  for (const [index, id] of ids.entries()) {
    const row = rows.find(m => m.id === id);
    const video = id === item.videoId;
    const kind = id === item.coverId ? "封面" : "配图";
    const label = video ? "视频" : item.videoId ? "封面" : `${String(index + 1).padStart(2, "0")}_${kind}`;
    const bytes = row && extensions[row.mime] && row.mime.startsWith(video ? "video/" : "image/")
      ? await mediaBytes(row.objectKey).catch(() => null) : null;
    if (!row || !bytes?.length) throw new ApiError(409, "EXPORT_INCOMPLETE", `无法读取「${label}」，发布包未导出，请重试。`);
    files[`${label}.${extensions[row.mime]}`] = bytes;
  }
  // Media is already compressed. Finish the archive before sending any bytes.
  const title = Array.from(item.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim()).slice(0, 48).join("") || "笔记";
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "medium",
  }).format(item.finalizedAt).replace(/:/g, "").replace(" ", "_");
  const archive = zipSync(files, { level: 0 });
  return { filename: `${title}_${stamp}.zip`, bytes: Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength) };
}
