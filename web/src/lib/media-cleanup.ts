import { readSavedPosts } from "@/lib/collections";
import { getPendingImages, readImportedPosts, setPendingImages } from "@/lib/imported-posts";

const BATCH_SIZE = 500;
let cleanupQueue = Promise.resolve();

export function cleanupPendingImages(): Promise<void> {
  const cleanup = cleanupQueue.then(drainPendingImages);
  cleanupQueue = cleanup.catch(() => {});
  return cleanup;
}

async function drainPendingImages() {
  const attempted = new Set<string>();
  let hasFailures = false;
  while (true) {
    if (!getPendingImages().length) break;
    // 每批都重新读取引用，保护仍在列表或素材库中的图片。
    const posts = [...readImportedPosts(), ...readSavedPosts()];
    const protectedImages = new Set(posts.flatMap(post => post.images ?? []));
    const batch = getPendingImages()
      .filter(image => !protectedImages.has(image) && !attempted.has(image))
      .slice(0, BATCH_SIZE);
    if (!batch.length) break;

    const response = await fetch("/api/media/cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ candidates: batch }),
    });
    if (!response.ok) throw new Error("图片清理暂未完成");

    const result: { completed: string[] } = await response.json();
    const completed = new Set(batch.filter(image => result.completed.includes(image)));
    batch.forEach(image => {
      attempted.add(image);
      if (!completed.has(image)) hasFailures = true;
    });
    setPendingImages(getPendingImages().filter(image => !completed.has(image)));
  }

  if (hasFailures) throw new Error("部分图片暂时无法删除");
}
