"use client";

import { useLayoutEffect } from "react";

// Next replaces route metadata in two commits. Keep the workspace tab populated
// between them without taking ownership of any framework-managed nodes.
export function WorkspaceHead() {
  useLayoutEffect(() => {
    const title = document.createElement("title");
    title.textContent = "创作工作区 · 摘星";
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.href = "/icon.png";

    function sync() {
      const titles = document.head.querySelectorAll("title");
      if (!titles.length) document.head.append(title);
      else if (titles.length > 1 && title.isConnected) title.remove();

      const current = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
        .find(node => node !== icon);
      if (current) {
        icon.remove();
        icon.href = current.href;
      } else if (!icon.isConnected) document.head.append(icon);
    }

    const observer = new MutationObserver(sync);
    observer.observe(document.head, { childList: true });
    sync();
    return () => {
      observer.disconnect();
      title.remove();
      icon.remove();
    };
  }, []);
  return null;
}
