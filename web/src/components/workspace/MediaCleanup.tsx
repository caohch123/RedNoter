"use client";

import { useEffect, useState } from "react";
import type { Post } from "@/lib/collections";
import { cleanupPendingImages } from "@/lib/media-cleanup";

export function MediaCleanup({ posts }: { posts: Post[] | null }) {
  const [error, setError] = useState("");

  useEffect(() => {
    if (!posts) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function cleanup() {
      try {
        await cleanupPendingImages();
        if (!stopped) setError("");
      } catch {
        if (stopped) return;
        setError("自动清理图片暂未完成，稍后会自动重试。");
        timer = setTimeout(() => void cleanup(), 30_000);
      }
    }

    void cleanup();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [posts]);

  return error ? <p role="status" className="mt-4 text-sm text-amber-700">{error}</p> : null;
}
