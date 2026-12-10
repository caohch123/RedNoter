"use strict";

(() => {
  const { noteId, imageUrl, imageFromElement } = globalThis.RedNoterMedia;
  const detailRoots = ["#noteContainer", ".note-detail-mask .note-container", ".note-detail", ".detail-container", ".note-container", ".post-container"];
  const slides = ".swiper-slide:not(.swiper-slide-duplicate), [data-swiper-slide-index]:not(.swiper-slide-duplicate)";
  const mediaContainers = ".image-container, .media-content, .content-media, .note-images, .note-image, .video-container, .player-container, .swiper";
  const mediaElements = "img, picture source, video[poster], xg-poster, [class*='poster'], [style*='background-image']";

  function slideImage(slide) {
    for (const element of [slide, ...slide.querySelectorAll(mediaElements)]) {
      const url = imageFromElement(element);
      if (url) return url;
    }
    return null;
  }

  function readGallery(root) {
    const items = [...root.querySelectorAll(slides)];
    if (items.length) {
      const slots = new Map();
      for (const item of items) {
        const index = item.getAttribute("data-swiper-slide-index") ?? item;
        if (!slots.get(index)) slots.set(index, slideImage(item));
      }
      const urls = [...slots.values()].filter(Boolean);
      return { urls, complete: urls.length === slots.size };
    }

    const found = new Set();
    for (const group of root.querySelectorAll(mediaContainers)) {
      for (const element of [group, ...group.querySelectorAll(mediaElements)]) {
        const url = imageFromElement(element);
        if (url) found.add(url);
      }
    }
    if (!found.size) {
      for (const poster of root.querySelectorAll("video[poster], xg-poster")) {
        const url = imageFromElement(poster);
        if (url) found.add(url);
      }
    }
    return { urls: [...found], complete: found.size > 0 };
  }

  function readMetadata(id) {
    const ogUrl = document.querySelector('meta[property="og:url"]')?.content;
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    if (noteId(ogUrl) !== id && noteId(canonical) !== id) return [];
    return [...document.querySelectorAll('meta[property="og:image"], meta[property="og:image:secure_url"]')]
      .map(tag => imageUrl(tag.content)).filter(Boolean);
  }

  function findDetail() {
    for (const selector of detailRoots) {
      const root = [...document.querySelectorAll(selector)].find(node => node.getClientRects().length);
      if (root) return root;
    }
    return null;
  }

  async function waitForImages(id) {
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) return { urls: [], complete: false };
    let best = [];
    const deadline = performance.now() + 1800;
    do {
      if (noteId(location.href) !== id) return { urls: [], complete: false };
      const root = findDetail();
      if (root) {
        const gallery = readGallery(root);
        if (gallery.complete) return gallery;
        if (gallery.urls.length > best.length) best = gallery.urls;
      }
      await new Promise(resolve => setTimeout(resolve, 120));
    } while (performance.now() < deadline);
    return { urls: best.length ? best : readMetadata(id), complete: false };
  }

  function serializeNodeWithEmojis(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const tag = node.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (tag === "img") {
      const alt = (node.getAttribute("alt") || "").trim();
      return alt || "";
    }
    let out = "";
    for (const child of node.childNodes) {
      out += serializeNodeWithEmojis(child);
    }
    if (tag === "p" || tag === "div" || tag === "li") out += "\n";
    return out;
  }

  function readNoteText(id) {
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) return { text: "" };
    if (noteId(location.href) !== id) return { text: "" };
    const root = findDetail() || document;
    const desc = root.querySelector("#detail-desc .note-text, #detail-desc, .note-text, .desc, [class*='note-content']");
    if (!desc) return { text: "" };
    const raw = serializeNodeWithEmojis(desc).replace(/\n{3,}/g, "\n\n").trim();
    return { text: raw };
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.action === "readRedNoterNoteText") {
      respond(readNoteText(message.id));
      return;
    }
    if (message.action !== "readRedNoterNoteImages") return;
    waitForImages(message.id).then(respond, () => respond({ urls: [], complete: false }));
    return true;
  });
})();
