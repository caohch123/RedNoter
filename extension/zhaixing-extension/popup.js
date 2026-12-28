"use strict";

const { noteId, imageUrl } = globalThis.RedNoterMedia;

const connPill = document.getElementById("conn-pill");
const toggleSettings = document.getElementById("toggle-settings");
const settingsPanel = document.getElementById("settings-panel");
const address = document.getElementById("address");
const saveAddress = document.getElementById("save-address");
const pageState = document.getElementById("page-state");
const categorySelect = document.getElementById("category-select");
const saveNoteBtn = document.getElementById("save-note");
const cover = document.getElementById("cover");
const author = document.getElementById("author");
const kind = document.getElementById("kind");
const progress = document.getElementById("progress");
const textProgress = document.getElementById("text-progress");
const imageProgress = document.getElementById("image-progress");
const images = document.getElementById("images");
const hint = document.getElementById("hint");
let saved = null;
let activeId = "";
let detection = 0;
const resultOpen = document.getElementById("result-open");
const statusBox = document.getElementById("status-box");
const statusText = document.getElementById("status");
const statusActions = document.getElementById("status-actions");

const importPrefix = "#rednoter-import=";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

let currentUser = null;
let noteReady = false;
let saving = false;
let lastViewUrl = "";

address.value = localStorage.getItem("rednoter-origin") || address.value;

const XHS_EMOJI_MAP = {
  "[笑哭R]": "😂", "[笑哭]": "😂", "[捂脸R]": "🤦", "[捂脸]": "🤦",
  "[赞R]": "👍", "[赞]": "👍", "[点赞R]": "👍", "[大赞R]": "👍",
  "[狗头R]": "🐶", "[doge]": "🐶", "[吃瓜R]": "🍉", "[吃瓜]": "🍉",
  "[哭惹R]": "😭", "[大哭R]": "😭", "[流泪R]": "😢", "[破防R]": "😭",
  "[派对R]": "🎉", "[偷笑R]": "🤭", "[捂嘴笑R]": "🤭", "[偷笑]": "🤭",
  "[大笑R]": "😄", "[哈哈R]": "😄", "[微笑R]": "🙂", "[微笑]": "🙂",
  "[开心R]": "😊", "[萌萌哒R]": "🥰", "[爱心R]": "❤️", "[心]": "❤️",
  "[火R]": "🔥", "[生气R]": "😠", "[惊恐R]": "😱", "[斜眼R]": "😒",
  "[汗颜R]": "😅", "[擦汗R]": "😅", "[石化R]": "🗿", "[扶额R]": "🤦",
  "[暗中观察R]": "👀", "[盯R]": "👀", "[害羞R]": "😳", "[害羞]": "😳",
  "[色色R]": "😍", "[飞吻R]": "😘", "[可怜R]": "🥺", "[喝奶茶R]": "🧋",
  "[棒R]": "👏", "[鼓掌R]": "👏", "[打卡R]": "✅", "[失望R]": "😞",
  "[叹气R]": "😮‍💨", "[抠鼻R]": "🤨", "[发呆R]": "😶", "[懵逼R]": "😵‍💫",
  "[嘘R]": "🤫", "[调皮R]": "😜", "[鬼脸R]": "😝", "[裂开R]": "🤯",
  "[得意R]": "😎", "[鄙视R]": "🙄", "[赞同R]": "👌", "[合十R]": "🙏",
  "[玫瑰R]": "🌹", "[烟花R]": "🎆", "[闪耀R]": "✨", "[星星R]": "⭐",
};

const XHS_EMOJI_RE = new RegExp(
  Object.keys(XHS_EMOJI_MAP).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
  "g",
);

function cleanNoteText(text) {
  return String(text ?? "")
    .replace(/#[^#\r\n]+?\[[^\]]+\]#/g, "")
    .replace(XHS_EMOJI_RE, (token) => XHS_EMOJI_MAP[token] ?? token)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getWorkspaceOrigin() {
  let url;
  try {
    url = new URL(address.value.trim());
  } catch {
    throw new Error("请输入完整的工作区地址。");
  }
  if (url.username || url.password) {
    throw new Error("工作区地址不能包含账号密码。");
  }
  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (isLocal) {
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("工作区地址仅支持 http 或 https。");
    }
    return url.origin;
  }
  if (url.protocol !== "https:") {
    throw new Error("公网服务器地址必须使用 HTTPS。");
  }
  return url.origin;
}

async function ensureHostPermission(origin) {
  const url = new URL(origin);
  if (LOCAL_HOSTS.has(url.hostname) || !chrome.permissions?.request) return true;
  try {
    return await chrome.permissions.request({ origins: [`${origin}/*`] });
  } catch {
    return false;
  }
}

function setStatus(message, tone = "info", actionButtons = []) {
  if (!message) {
    statusBox.hidden = true;
    statusText.textContent = "";
    statusActions.replaceChildren();
    statusActions.hidden = true;
    return;
  }
  statusBox.hidden = false;
  statusBox.dataset.tone = tone;
  statusText.textContent = message;
  statusActions.replaceChildren(...actionButtons);
  statusActions.hidden = actionButtons.length === 0;
}

function makeActionButton(label, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.addEventListener("click", onClick);
  return btn;
}

async function openWorkspaceUrl(targetUrl) {
  const origin = new URL(targetUrl).origin;
  const targetPath = new URL(targetUrl).pathname.replace(/\/$/, "");
  const tabs = (await chrome.tabs.query({})).flatMap((tab) => {
    if (tab.id == null || !tab.url) return [];
    try {
      const parsed = new URL(tab.url);
      return parsed.origin === origin ? [{ tab, parsed }] : [];
    } catch {
      return [];
    }
  });
  const match = tabs.find((item) => item.parsed.pathname.replace(/\/$/, "") === targetPath) || tabs[0];
  if (match) {
    await chrome.tabs.update(match.tab.id, { active: true, url: targetUrl });
    await chrome.windows.update(match.tab.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: targetUrl });
  }
}

function updateSaveButton() {
  const failed = saved?.outcome.imagesFailed;
  categorySelect.disabled = saving || !!saved;
  saveAddress.disabled = saving;
  address.disabled = saving;
  connPill.disabled = saving;
  saveNoteBtn.disabled = saving || !noteReady;
  saveNoteBtn.textContent = saving ? "正在存入…" : !saved ? "存入话题追踪"
    : failed ? `重试 ${failed} 张图片` : "在话题追踪中查看 ↗";
  resultOpen.hidden = !failed;
  hint.hidden = !!failed;
  hint.textContent = saved ? "已存入话题追踪，可在工作区引用。" : "存入后可在工作区引用这篇笔记。";
}

function resetResult() {
  saved = null;
  lastViewUrl = "";
  progress.hidden = true;
  author.textContent = kind.textContent = pageState.title = "";
  cover.hidden = true;
  images.replaceChildren();
  setStatus("");
  updateSaveButton();
}

function present(draft, outcome) {
  pageState.textContent = draft.title;
  pageState.title = draft.title;
  author.textContent = draft.author;
  const total = draft.urls.length;
  const missing = new Set(outcome?.failedIndices ?? []);
  const failed = outcome?.imagesFailed ?? 0;
  kind.textContent = (draft.noteType === "video" ? "视频" : "图文") + " · " + total + " 张";
  cover.hidden = !total;
  if (total) cover.src = draft.urls[0];
  progress.hidden = false;
  textProgress.className = outcome ? "ok" : "";
  textProgress.textContent = outcome ? (draft.content ? "✓ 正文已存入" : "✓ 笔记已存入") : draft.content ? "笔记正文已识别" : "已识别笔记标题";
  imageProgress.hidden = !total;
  imageProgress.className = failed ? "missing" : outcome ? "ok" : "";
  imageProgress.textContent = failed ? `⚠ ${failed} 张图片未下载` : outcome ? "✓ 图片已全部存入" : "配图";
  const count = document.createElement("span");
  count.textContent = outcome ? `${total-failed} / ${total}` : total + " 张";
  imageProgress.append(count);
  images.replaceChildren(...draft.urls.map((url, i) => {
    if (missing.has(i)) {
      const slot = document.createElement("span");
      slot.textContent = "⚠ " + (i+1);
      slot.title = "第 " + (i+1) + " 张未下载";
      return slot;
    }
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.alt = "图 " + (i+1);
    img.src = url;
    return img;
  }));
}

async function syncConnection() {
  let origin;
  try {
    origin = getWorkspaceOrigin();
    localStorage.setItem("rednoter-origin", origin);
  } catch (err) {
    currentUser = null;
    connPill.dataset.state = "error";
    connPill.textContent = "地址无效";
    setStatus(err.message, "error");
    return;
  }

  connPill.dataset.state = "checking";
  connPill.textContent = "连接中…";
  try {
    const meRes = await fetch(`${origin}/api/auth/me`, { credentials: "include" });
    if (meRes.status === 401) {
      currentUser = null;
      connPill.dataset.state = "warn";
      connPill.textContent = "未登录 · 去登录";
      return;
    }
    if (!meRes.ok) throw new Error(`HTTP ${meRes.status}`);
    const meData = await meRes.json();
    if (!meData?.user?.id) {
      currentUser = null;
      connPill.dataset.state = "warn";
      connPill.textContent = "未登录 · 去登录";
      return;
    }
    if (saved && (saved.owner !== meData.user.id || saved.origin !== origin)) resetResult();
    currentUser = meData.user;
    connPill.dataset.state = "ok";
    connPill.textContent = `已连接 · ${currentUser.username || "当前账号"}`;

    const catRes = await fetch(`${origin}/api/v1/creation/topics/categories`, { credentials: "include" });
    if (catRes.ok) {
      const catData = await catRes.json();
      const prev = categorySelect.value;
      const options = [new Option("不指定分类", "")];
      for (const cat of catData?.items ?? []) {
        options.push(new Option(cat.name, cat.id));
      }
      categorySelect.replaceChildren(...options);
      if ([...categorySelect.options].some((o) => o.value === prev)) {
        categorySelect.value = prev;
      }
    }
  } catch {
    currentUser = null;
    connPill.dataset.state = "error";
    connPill.textContent = "未连接工作区";
  }
}

async function detectActivePage() {
  const sequence = ++detection;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (sequence !== detection) return;
    const id = noteId(tab?.url) || "";
    if (activeId !== id || !id) {
      activeId = id;
      noteReady = false;
      resetResult();
    }
    if (!tab?.url?.startsWith("https://www.xiaohongshu.com/")) {
      pageState.textContent = "打开小红书笔记详情页即可采集";
    } else {
      const check = await chrome.tabs.sendMessage(tab.id, { action: "checkIsNotePage" }).catch(() => null);
      if (sequence !== detection) return;
      noteReady = Boolean(check?.isNotePage || id);
      pageState.textContent = noteReady ? check?.title || "已识别当前笔记" : "请点开一篇小红书笔记详情";
      if (saved) present(saved.draft, saved.outcome);
      else if (noteReady) {
        const preview = await chrome.tabs.sendMessage(tab.id, { action: "extractNoteData" }).catch(() => null);
        if (sequence !== detection || saved || saving) return;
        if (preview?.success) {
          try { present(formatDraft(preview.data, tab.url)); } catch { /* 单击存入时重新读取 */ }
        }
      }
    }
    pageState.dataset.ready = String(noteReady);
  } catch {
    if (sequence !== detection) return;
    noteReady = false;
    resetResult();
    pageState.textContent = "打开小红书笔记详情页即可采集";
  } finally {
    updateSaveButton();
  }
}

function splitValues(value, separator) {
  return (Array.isArray(value) ? value : String(value ?? "").split(separator))
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatDraft(data, tabUrl) {
  const id = noteId(data.url) || noteId(tabUrl);
  if (!id) throw new Error("未找到笔记 ID，请打开笔记详情页再采集。");
  const title = String(data.title ?? "").trim();
  const content = cleanNoteText(data.content ?? "");
  if (!title && !content) throw new Error("未读到笔记内容，请刷新详情页后重试。");

  const tags = splitValues(data.tags, /[#,，、\n]+/).map((tag) => tag.replace(/^#|\[话题\]$/g, "").trim());
  const urls = splitValues(data.imageUrls, /[,\n]+/).map(imageUrl).filter(Boolean);
  const cover = imageUrl(data.coverImageUrl) || imageUrl(data.image);
  if (!urls.length && cover) urls.push(cover);
  const likes = String(data.likes ?? "0").replace(/[,，+\s]/g, "").match(/^(\d+(?:\.\d+)?)([万千wk]?)$/i);
  const multiplier = { 万: 10000, 千: 1000, w: 10000, k: 1000 }[likes?.[2]?.toLowerCase()] || 1;
  const count = likes ? Math.round(Number(likes[1]) * multiplier) : 0;

  return {
    id,
    title: (title || content.split("\n")[0] || "无标题笔记").slice(0, 200),
    author: String(data.author ?? "").trim().slice(0, 200) || "未知作者",
    content: content.slice(0, 20000),
    tags: [...new Set(tags.filter(Boolean))].slice(0, 40),
    likes: Number.isSafeInteger(count) ? count : 0,
    noteType: data.noteType === "video" ? "video" : "image",
    urls: [...new Map(urls.map(url => [new URL(url).pathname.split("!")[0],url])).values()].slice(0, 18),
  };
}

async function fallbackHashImport(origin, draft) {
  const payload = { mode: "single", posts: [draft] };
  const target = `${origin}/workspace/topics${importPrefix}${encodeURIComponent(JSON.stringify(payload))}`;
  await openWorkspaceUrl(target);
  setStatus("已发送到网页确认窗口。", "info");
}

toggleSettings.addEventListener("click", () => {
  const open = settingsPanel.hidden;
  settingsPanel.hidden = !open;
  toggleSettings.setAttribute("aria-expanded", String(open));
});

connPill.addEventListener("click", async () => {
  try {
    const origin = getWorkspaceOrigin();
    if (!currentUser) {
      await openWorkspaceUrl(`${origin}/login?next=%2Fworkspace%2Ftopics`);
    } else {
      await syncConnection();
    }
  } catch (err) {
    setStatus(err.message, "error");
  }
});

saveAddress.addEventListener("click", async () => {
  setStatus("");
  try {
    const origin = getWorkspaceOrigin();
    await ensureHostPermission(origin);
    await syncConnection();
    settingsPanel.hidden = true;
    toggleSettings.setAttribute("aria-expanded", "false");
  } catch (err) {
    setStatus(err.message, "error");
  }
});

resultOpen.addEventListener("click", () => {
  if (lastViewUrl) void openWorkspaceUrl(lastViewUrl);
});

saveNoteBtn.addEventListener("click", async () => {
  if (saving || !noteReady) return;
  if (saved && !saved.outcome.imagesFailed) return void openWorkspaceUrl(lastViewUrl);
  const retry = saved;
  const targetId = activeId;
  const expectedOwner = currentUser?.id;
  saving = true;
  setStatus("");
  updateSaveButton();

  let origin;
  let capturedDraft = null;
  try {
    origin = getWorkspaceOrigin();
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null || !tab.url?.startsWith("https://www.xiaohongshu.com/")) {
      throw new Error("请先打开小红书笔记详情页。");
    }

    if (!targetId) throw new Error("未找到笔记 ID，请打开笔记详情页。");
    if (noteId(tab.url) !== targetId) {
      void detectActivePage();
      return;
    }
    if (retry) {
      capturedDraft = retry.draft;
    } else {
      const ask = async (action, data = {}) => {
        try {
          return await chrome.tabs.sendMessage(tab.id, { action, ...data });
        } catch {
          throw new Error("无法读取页面，请刷新小红书网页后重试。");
        }
      };

      const result = await ask("extractNoteData");
      if (!result?.success || !result.data) {
        throw new Error(result?.error || "未能读取当前笔记。");
      }

      capturedDraft = formatDraft(result.data, tab.url);
      const [recovery, richText] = await Promise.all([
        ask("readRedNoterNoteImages", { id: capturedDraft.id }).catch(() => null),
        ask("readRedNoterNoteText", { id: capturedDraft.id }).catch(() => null),
      ]);

      const cleanedDomText = cleanNoteText(richText?.text || "");
      if (cleanedDomText && cleanedDomText.length >= capturedDraft.content.length) {
        capturedDraft.content = cleanedDomText.slice(0, 20000);
      }
      const gallery = (recovery?.urls ?? []).map(imageUrl).filter(Boolean);
      if (gallery.length) {
        const merged = new Map();
        const candidates = recovery.complete && gallery.length >= capturedDraft.urls.length
          ? gallery
          : [...gallery, ...capturedDraft.urls];
        for (const url of candidates) {
          const key = new URL(url).pathname.split("!")[0];
          if (!merged.has(key)) merged.set(key, url);
        }
        capturedDraft.urls = [...merged.values()].slice(0, 18);
      }
    }
    if (activeId !== targetId) return;
    if (capturedDraft.id !== targetId) {
      capturedDraft = null;
      throw new Error("笔记已变化，请刷新页面后再试。");
    }
    await syncConnection();
    if (activeId !== targetId) return;
    if (!currentUser) {
      setStatus("请先登录摘星后再存入。", "error", [
        makeActionButton("去登录 ↗", () => void openWorkspaceUrl(`${origin}/login?next=%2Fworkspace%2Ftopics`)),
        ...(!retry ? [makeActionButton("网页确认", () => void fallbackHashImport(origin, capturedDraft))] : []),
      ]);
      return;
    }

    if ((expectedOwner && currentUser.id !== expectedOwner) ||
        (retry && (currentUser.id !== retry.owner || origin !== retry.origin))) {
      resetResult();
      throw new Error("账号或工作区已变化，请核对后重新采集。");
    }
    const categoryId = categorySelect.value || null;
    const res = await fetch(`${origin}/api/v1/creation/topics/items/extension-capture`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "zhaixing-extension",
      },
      body: JSON.stringify({
        posts: [capturedDraft],
        expectedOwnerId: currentUser.id,
        categoryId,
        retryItemId: retry?.outcome.item.id,
      }),
    });

    if (res.status === 401) {
      throw Object.assign(new Error("登录状态已过期，请重新登录。"), { authExpired: true });
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.message || `保存失败（HTTP ${res.status}）`);
    }

    const data = await res.json();
    if (activeId !== targetId) return;
    const outcome = data?.results?.[0];
    if (!outcome?.item?.id) throw new Error("未收到完整的保存结果，请在工作区核对。");
    lastViewUrl = `${origin}/workspace/topics?item=${outcome.item.id}`;
    saved = { draft: capturedDraft, owner: currentUser.id, origin, outcome };
    present(capturedDraft, outcome);
  } catch (error) {
    if (activeId !== targetId) return;
    if (error?.authExpired && origin) {
      setStatus(error.message, "error", [
        makeActionButton("重新登录 ↗", () => void openWorkspaceUrl(`${origin}/login?next=%2Fworkspace%2Ftopics`)),
      ]);
    } else if (retry) {
      setStatus(error.message || "重试失败，已存入的内容会保留。", "error");
    } else if (capturedDraft && origin && !error.message?.includes("账号")) {
      setStatus(error.message || "保存失败", "error", [
        makeActionButton("网页确认", () => void fallbackHashImport(origin, capturedDraft)),
      ]);
    } else {
      setStatus(error.message || "采集失败", "error");
    }
  } finally {
    saving = false;
    updateSaveButton();
  }
});

chrome.tabs.onActivated.addListener(() => {
  void detectActivePage();
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (tab?.active === false) return;
  if (changeInfo.url || changeInfo.status === "complete") {
    void detectActivePage();
  }
});

void syncConnection();
void detectActivePage();
