"use strict";

(() => {
  const source = "https://www.xiaohongshu.com";
  const imageAttributes = ["data-src", "data-origin-src", "data-lazy-src", "lazy-src", "src", "data-srcset", "srcset", "poster"];

  function noteId(input) {
    if (typeof input !== "string" || !input.trim()) return null;
    try {
      const url = new URL(input, source);
      if (url.origin !== source) return null;
      const match = url.pathname.match(/^\/(?:explore|discovery\/item|note|item|user\/profile\/[a-f0-9]{24})\/([a-f0-9]{24})\/?$/i);
      return match ? match[1].toLowerCase() : null;
    } catch {
      return null;
    }
  }

  function imageUrl(input) {
    if (typeof input !== "string" || !input.trim() || input.length > 2048) return null;
    try {
      const url = new URL(input.trim().replaceAll("&amp;", "&"), source);
      if (!["http:", "https:"].includes(url.protocol) || !url.hostname.endsWith(".xhscdn.com")
        || url.port || url.username || url.password
        || /(?:^|[\/._-])(?:avatar|placeholder|blank|spacer)(?:$|[\/._-])/i.test(url.pathname)) return null;
      url.protocol = "https:";
      url.hash = "";
      return url.href.length <= 2048 ? url.href : null;
    } catch {
      return null;
    }
  }

  function imageFromElement(element) {
    const candidates = [element.currentSrc];
    for (const attribute of imageAttributes) {
      const raw = element.getAttribute(attribute);
      if (!raw) continue;
      if (attribute.endsWith("srcset")) {
        for (const candidate of raw.split(/,\s+|,(?=https?:|\/\/)/i)) {
          candidates.push(candidate.trim().split(/\s+/)[0]);
        }
      } else {
        candidates.push(raw);
      }
    }
    for (const candidate of candidates) {
      const url = imageUrl(candidate);
      if (url) return url;
    }
    const background = getComputedStyle(element).backgroundImage;
    for (const value of background.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      const url = imageUrl(value[1]);
      if (url) return url;
    }
    return null;
  }

  globalThis.RedNoterMedia = { noteId, imageUrl, imageFromElement, imageAttributes };
})();
