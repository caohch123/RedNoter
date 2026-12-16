export async function auditEditorialPage(
  page,
  {
    expectedMode = "light",
    routeLabel = "page",
    checkModalSelector = null,
    skipTagColorCheck = false,
  } = {},
) {
  const result = await page.evaluate(
    ({ mode, modalSel, skipTags }) => {
      const violations = [];
      const htmlMode = document.documentElement.dataset.creationMode ?? null;
      if (htmlMode !== mode) {
        violations.push(`html[data-creation-mode] expected "${mode}", got "${htmlMode}"`);
      }

      const parseRgb = (cssColor) => {
        if (!cssColor || cssColor === "transparent") return null;
        const m = cssColor.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (!m) return null;
        const a = m[4] !== undefined ? Number(m[4]) : 1;
        return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
      };

      const rgbKey = (c) => (c ? `${c.r},${c.g},${c.b}` : "");

      const isVisible = (el) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0.5 && rect.height > 0.5;
      };

      const effectiveBg = (el) => {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const c = parseRgb(window.getComputedStyle(cur).backgroundColor);
          if (c && c.a > 0.85) return c;
          cur = cur.parentElement;
        }
        return mode === "dark" ? { r: 25, g: 24, b: 22, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
      };

      const luminance = ({ r, g, b }) => {
        const chan = [r, g, b].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
      };

      const contrastRatio = (fg, bg) => {
        const l1 = luminance(fg);
        const l2 = luminance(bg);
        const hi = Math.max(l1, l2);
        const lo = Math.min(l1, l2);
        return (hi + 0.05) / (lo + 0.05);
      };

      // Forbidden legacy tokens across computed colors
      const FORBIDDEN_BG = new Set([
        "90,69,224",   // #5a45e0 galaxy purple
        "109,169,233", // #6da9e9 sky-blue .sendBerryBtn
        "93,151,214",  // #5d97d6 sky-blue hover
        "248,250,252", // #f8fafc slate background
      ]);
      const FORBIDDEN_TEXT_OR_BORDER = new Set([
        "90,69,224",
        "109,169,233",
        "93,151,214",
      ]);
      const BERRY_REDS = new Set([
        "176,42,74",  // #b02a4a light --accent
        "148,32,60",  // #94203c light hover
        "232,93,125", // #e85d7d dark --accent
        "240,114,143",// #f0728f dark hover
      ]);
      const BERRY_TEXT_OR_TAG_REDS = new Set([
        ...BERRY_REDS,
        "158,36,66",  // #9e2442 --xhs-tag
        "142,30,58",  // #8e1e3a --accent-ink
        "248,164,183",// #f8a4b7 dark --accent-ink
      ]);

      // 1. Check shell / stage / main backgrounds
      const shellEl = document.querySelector('[class*="shell"]');
      const stageEl = document.querySelector('[class*="stage"]');
      const mainEl = document.querySelector("main");

      const expectedShellKey = mode === "dark" ? "25,24,22" : "255,255,255";
      const validDarkMains = new Set(["25,24,22", "29,28,25", "35,34,31", "32,31,28"]);

      if (shellEl && isVisible(shellEl)) {
        const bg = effectiveBg(shellEl);
        if (rgbKey(bg) !== expectedShellKey) {
          violations.push(`.shell background expected ${expectedShellKey}, got rgb(${rgbKey(bg)})`);
        }
      }
      if (stageEl && isVisible(stageEl)) {
        const bg = effectiveBg(stageEl);
        const key = rgbKey(bg);
        if (FORBIDDEN_BG.has(key)) {
          violations.push(`.stage has forbidden background rgb(${key})`);
        } else if (mode === "dark" && !validDarkMains.has(key)) {
          violations.push(`.stage dark background expected #191816/#1d1c19, got rgb(${key})`);
        } else if (mode === "light" && key !== expectedShellKey) {
          violations.push(`.stage light background expected white, got rgb(${key})`);
        }
      }
      if (mainEl && isVisible(mainEl)) {
        const bg = effectiveBg(mainEl);
        const key = rgbKey(bg);
        if (FORBIDDEN_BG.has(key)) {
          violations.push(`<main> has forbidden background rgb(${key})`);
        } else if (mode === "dark" && !validDarkMains.has(key)) {
          violations.push(`<main> dark background expected Charcoal, got rgb(${key})`);
        } else if (mode === "light" && key !== expectedShellKey) {
          violations.push(`<main> light background expected white, got rgb(${key})`);
        }
      }

      const resolveModalEl = (sel) => {
        if (!sel) return null;
        return Array.from(document.querySelectorAll(sel)).reverse().find(isVisible) ?? document.querySelector(sel);
      };

      if (modalSel) {
        const modalEl = resolveModalEl(modalSel);
        if (!modalEl || !isVisible(modalEl)) {
          violations.push(`Expected visible modal matching "${modalSel}"`);
        } else {
          const mBg = effectiveBg(modalEl);
          const mKey = rgbKey(mBg);
          if (FORBIDDEN_BG.has(mKey)) {
            violations.push(`Modal "${modalSel}" has forbidden background rgb(${mKey})`);
          }
          if (mode === "dark" && mBg.r > 180 && mBg.g > 180 && mBg.b > 180) {
            violations.push(`Modal "${modalSel}" rendered bright white rgb(${mKey}) in dark mode`);
          }
        }
      }

      // 2. Scan visible UI elements for forbidden tokens, Berry Red exclusivity, and contrast
      const rootScope = modalSel ? (resolveModalEl(modalSel) ?? document.body) : document.body;
      const allEls = Array.from(
        rootScope.querySelectorAll("button, a, [role='tab'], [role='button'], span, small, p, h1, h2, h3, label, input, textarea, select, div"),
      );

      for (const el of allEls) {
        if (!isVisible(el)) continue;
        const style = window.getComputedStyle(el);
        const bg = parseRgb(style.backgroundColor);
        const fg = parseRgb(style.color);
        const border = parseRgb(style.borderTopColor);

        const bgKey = bg && bg.a > 0.2 ? rgbKey(bg) : "";
        const fgKey = fg && fg.a > 0.2 ? rgbKey(fg) : "";
        const bdKey = border && border.a > 0.2 ? rgbKey(border) : "";

        const descriptor = `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}("${(el.textContent ?? "").trim().slice(0, 24)}")`;

        if (bgKey && FORBIDDEN_BG.has(bgKey)) {
          violations.push(`Forbidden backgroundColor rgb(${bgKey}) on ${descriptor}`);
        }
        if (fgKey && FORBIDDEN_TEXT_OR_BORDER.has(fgKey)) {
          violations.push(`Forbidden text color rgb(${fgKey}) on ${descriptor}`);
        }
        if (bdKey && FORBIDDEN_TEXT_OR_BORDER.has(bdKey)) {
          violations.push(`Forbidden border color rgb(${bdKey}) on ${descriptor}`);
        }

        // Berry Red exclusivity check:
        if (bgKey && BERRY_REDS.has(bgKey)) {
          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute("role");
          const isFilterGroup = Boolean(
            el.closest('[role="tablist"]') ||
            el.closest('[role="group"][aria-label*="筛选"]') ||
            el.closest('[role="group"][aria-label*="分区"]') ||
            el.closest('[role="group"][aria-label*="视图"]'),
          );
          const text = (el.textContent ?? "").trim();
          const isTagPill = /^#[^\s]+/.test(text) || /tag|pill|badge|count|stat/i.test(String(el.className));
          const isSidebarUserAvatar = Boolean(
            el.closest("[data-user-settings-trigger]") && /userAvatar/i.test(String(el.className)),
          );
          const isButtonOrCta = tag === "button" || tag === "a" || el.dataset.primaryCta === "true";

          if (!isSidebarUserAvatar && (!isButtonOrCta || role === "tab" || isFilterGroup || isTagPill)) {
            violations.push(`Berry Red background rgb(${bgKey}) used on non-CTA element ${descriptor}`);
          }
        }

        // Tag pills & counts must stay neutral (no Berry Red text/bg)
        if (!skipTags) {
          const text = (el.textContent ?? "").trim();
          const looksLikeHashTag =
            /^#[^\s#]{1,30}$/.test(text) && el.children.length === 0 && el.tagName.toLowerCase() !== "textarea";
          if (looksLikeHashTag) {
            if ((bgKey && BERRY_REDS.has(bgKey)) || (fgKey && BERRY_TEXT_OR_TAG_REDS.has(fgKey))) {
              violations.push(`#tag pill "${text}" must use neutral tokens, found fg=${fgKey} bg=${bgKey}`);
            }
          }
        }

        // Text contrast sanity for enabled interactive controls & headings
        const tag = el.tagName.toLowerCase();
        const isInteractiveOrHeading =
          tag === "button" || tag === "a" || tag === "h1" || tag === "h2" || tag === "h3" || el.getAttribute("role") === "tab";
        const disabled = el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
        if (isInteractiveOrHeading && !disabled && fg && (el.textContent ?? "").trim().length > 0) {
          const effBg = effectiveBg(el);
          const ratio = contrastRatio(fg, effBg);
          if (ratio < 2.6) {
            violations.push(
              `Low contrast (${ratio.toFixed(2)}) on ${descriptor}: fg=rgb(${fgKey}) bg=rgb(${rgbKey(effBg)})`,
            );
          }
        }
      }

      // 3. Layout overflow & bounding-box clipping / sibling overlap
      const scrollWidth = document.documentElement.scrollWidth;
      const clientWidth = document.documentElement.clientWidth;
      if (scrollWidth > clientWidth + 1) {
        violations.push(`Horizontal overflow: scrollWidth(${scrollWidth}) > clientWidth(${clientWidth})`);
      }

      const vw = window.innerWidth;
      const toolbarContainers = Array.from(
        document.querySelectorAll("header, nav, [role='toolbar'], [role='tablist'], [role='group']"),
      );
      for (const container of toolbarContainers) {
        if (!isVisible(container)) continue;
        const buttons = Array.from(container.querySelectorAll(":scope > button, :scope > a, :scope > [role='tab']")).filter(
          isVisible,
        );
        const rects = [];
        for (const btn of buttons) {
          const r = btn.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          if (r.left < -2 || r.right > vw + 2) {
            violations.push(
              `Control clipped outside viewport (${Math.round(r.left)}..${Math.round(r.right)} vs vw=${vw}): "${(btn.textContent ?? "").trim().slice(0, 20)}"`,
            );
          }
          for (const prev of rects) {
            const overlapX = Math.min(r.right, prev.r.right) - Math.max(r.left, prev.r.left);
            const overlapY = Math.min(r.bottom, prev.r.bottom) - Math.max(r.top, prev.r.top);
            if (overlapX > 3 && overlapY > 3) {
              violations.push(
                `Overlapping sibling controls "${prev.label}" and "${(btn.textContent ?? "").trim().slice(0, 20)}"`,
              );
            }
          }
          rects.push({ r, label: (btn.textContent ?? "").trim().slice(0, 20) });
        }
      }

      return {
        htmlMode,
        scrollWidth,
        clientWidth,
        violations: Array.from(new Set(violations)),
      };
    },
    { mode: expectedMode, modalSel: checkModalSelector, skipTags: skipTagColorCheck },
  );

  if (result.violations.length > 0) {
    throw new Error(
      `[VisualAudit:${routeLabel}:${expectedMode}] ${result.violations.length} violation(s):\n  - ${result.violations.slice(0, 8).join("\n  - ")}`,
    );
  }
  return result;
}
