"use client";

import { useEffect, useRef } from "react";

export function SiteVisit() {
  const id = useRef<string | null>(null);
  useEffect(() => {
    function recordVisit() {
      if (document.visibilityState !== "visible" || id.current) return;
      id.current = crypto.randomUUID();
      void fetch("/api/site/page-views", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: id.current }), keepalive: true,
      }).catch(() => {});
    }
    recordVisit();
    document.addEventListener("visibilitychange", recordVisit);
    return () => document.removeEventListener("visibilitychange", recordVisit);
  }, []);
  return null;
}
