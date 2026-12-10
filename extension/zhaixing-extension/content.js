"use strict";

(() => {
  const { noteId, imageUrl, imageFromElement } = globalThis.RedNoterMedia;

  const DETAIL_ROOTS = [
    "#noteContainer",
    ".note-detail-mask .note-container",
    ".note-detail",
    ".detail-container",
    ".note-container",
    ".post-container",
  ];
  const MEDIA_SELECTORS = [
    ".swiper-slide:not(.swiper-slide-duplicate) img",
    ".image-container img",
    ".media-content img",
    ".note-images img",
    ".note-image img",
    "video[poster]",
    "xg-poster",
  ].join(", ");

  function isXhsPage() {
    return window.location.hostname === "www.xiaohongshu.com" || window.location.hostname.endsWith(".xiaohongshu.com");
  }

  function findDetailRoot() {
    for (const selector of DETAIL_ROOTS) {
      const node = [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length > 0);
      if (node) return node;
    }
    return null;
  }

  function firstText(root, selectors) {
    for (const selector of selectors) {
      const el = root.querySelector(selector);
      const text = el?.textContent?.trim();
      if (text) return text;
    }
    return "";
  }

  function readBodyText(container) {
    if (!container) return "";
    const chunks = [];
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        chunks.push(node.textContent || "");
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      const tag = el.tagName.toLowerCase();
      if (tag === "br") {
        chunks.push("\n");
        return;
      }
      if (tag === "img") {
        const alt = (el.getAttribute("alt") || "").trim();
        if (alt) chunks.push(alt);
        return;
      }
      if (el.matches("a.tag, .tag, [class*='topic-tag']")) {
        return;
      }
      for (const child of el.childNodes) {
        walk(child);
      }
      if (tag === "p" || tag === "div" || tag === "li") {
        chunks.push("\n");
      }
    };
    walk(container);
    return chunks.join("").replace(/\n{3,}/g, "\n\n").trim();
  }

  function parseLikes(raw) {
    const cleaned = String(raw ?? "").replace(/[\s,，+]/g, "");
    if (!cleaned) return 0;
    const match = cleaned.match(/^(\d+(?:\.\d+)?)([万wWkK千]?)/);
    if (!match) return 0;
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return 0;
    const unit = match[2].toLowerCase();
    const factor = unit === "万" || unit === "w" ? 10000 : unit === "千" || unit === "k" ? 1000 : 1;
    return Math.round(base * factor);
  }

  function detectNoteState() {
    if (!isXhsPage()) return { isNotePage: false, noteId: null, title: "" };
    const currentId = noteId(window.location.href);
    const root = findDetailRoot();
    const hasInteraction = Boolean(document.querySelector(".like-wrapper, .collect-wrapper, .engage-bar, .comment-container"));
    const isNote = Boolean(currentId || (root && hasInteraction));
    if (!isNote) return { isNotePage: false, noteId: null, title: "" };
    const title = firstText(root || document, [
      "#detail-title",
      ".note-content .title",
      ".detail-title",
      ".title",
    ]);
    return { isNotePage: true, noteId: currentId, title };
  }

  function extractNoteData() {
    const state = detectNoteState();
    if (!state.isNotePage) {
      throw new Error("请先打开一篇小红书笔记详情页。");
    }
    const root = findDetailRoot() || document;

    const title = firstText(root, [
      "#detail-title",
      ".note-content .title",
      ".detail-title",
      ".title",
      "h1",
    ]);
    const author = firstText(root, [
      ".author-container .username",
      ".user-info .username",
      ".username",
      ".nickname",
      ".author .name",
    ]);

    const descEl = root.querySelector("#detail-desc .note-text, #detail-desc, .note-text, .desc, [class*='note-content']");
    const content = readBodyText(descEl);

    const tagSource = descEl || root;
    const tags = [...tagSource.querySelectorAll("a.tag, .tag, [class*='topic-tag']")]
      .map((el) => (el.textContent || "").trim().replace(/^#/, "").replace(/\[话题\]$/g, "").trim())
      .filter(Boolean);

    const likeRaw = firstText(root, [
      ".engage-bar .like-wrapper .count",
      ".interact-container .like-wrapper .count",
      ".like-wrapper .count",
    ]);
    const likes = parseLikes(likeRaw);

    const urls = [];
    const seen = new Set();
    for (const el of root.querySelectorAll(MEDIA_SELECTORS)) {
      const candidate = imageFromElement(el);
      if (candidate && !seen.has(candidate)) {
        seen.add(candidate);
        urls.push(candidate);
      }
    }
    if (!urls.length) {
      for (const meta of document.querySelectorAll('meta[property="og:image"], meta[property="og:image:secure_url"]')) {
        const candidate = imageUrl(meta.getAttribute("content"));
        if (candidate && !seen.has(candidate)) {
          seen.add(candidate);
          urls.push(candidate);
        }
      }
    }

    const hasVideoPlayer = Boolean(root.querySelector("video, .xgplayer, xg-poster, [data-xhs-video]"));
    const noteType = hasVideoPlayer && urls.length <= 1 ? "video" : "image";

    return {
      url: window.location.href,
      id: state.noteId || "",
      title,
      author,
      content,
      tags: [...new Set(tags)],
      likes,
      noteType,
      imageUrls: urls,
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.action === "checkIsNotePage") {
      respond(detectNoteState());
      return;
    }
    if (message?.action === "extractNoteData") {
      try {
        respond({ success: true, data: extractNoteData() });
      } catch (err) {
        respond({ success: false, error: err?.message || "读取当前笔记失败，请刷新页面后重试。" });
      }
      return;
    }
  });
})();
