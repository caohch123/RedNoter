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
const resultRow = document.getElementById("result-row");
const resultThumb = document.getElementById("result-thumb");
const resultTitle = document.getElementById("result-title");
const resultMeta = document.getElementById("result-meta");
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
  saveNoteBtn.disabled = saving || !noteReady;
  saveNoteBtn.textContent = saving ? "正在存入…" : "存入话题追踪";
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
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !tab.url.startsWith("https://www.xiaohongshu.com/")) {
      noteReady = false;
      pageState.dataset.ready = "false";
      pageState.textContent = "打开小红书笔记详情页即可采集";
      updateSaveButton();
      return;
    }

    const check = await chrome.tabs.sendMessage(tab.id, { action: "checkIsNotePage" }).catch(() => null);
    const hasId = Boolean(noteId(tab.url));
    noteReady = Boolean(check?.isNotePage || hasId);
    pageState.dataset.ready = noteReady ? "true" : "false";
    if (noteReady) {
      pageState.textContent = check?.title ? `笔记：${check.title}` : "已识别当前笔记";
    } else {
      pageState.textContent = "请点开一篇小红书笔记详情";
    }
    updateSaveButton();
  } catch {
    noteReady = false;
    pageState.dataset.ready = "false";
    pageState.textContent = "打开小红书笔记详情页即可采集";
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
    urls: [...new Set(urls)].slice(0, 18),
  };
}

async function fallbackHashImport(origin, draft) {
  const payload = { mode: "single", posts: [draft] };
  const target = `${origin}/workspace/topics${importPrefix}${encodeURIComponent(JSON.stringify(payload))}`;
  await openWorkspaceUrl(target);
  setStatus("已发送到网页确认窗口。", "info");
}

function showResult(draft, outcome, viewUrl) {
  lastViewUrl = viewUrl;
  resultTitle.textContent = draft.title;
  const imgSuffix = outcome.imagesFailed ? `（${outcome.imagesFailed} 张图未下载）` : "";
  resultMeta.textContent = `${outcome.created ? "已存入" : "已更新"} · ${draft.urls.length} 张图${imgSuffix}`;
  if (draft.urls[0]) {
    resultThumb.src = draft.urls[0];
    resultThumb.hidden = false;
  } else {
    resultThumb.removeAttribute("src");
    resultThumb.hidden = true;
  }
  resultRow.hidden = false;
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
  saving = true;
  resultRow.hidden = true;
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

    await syncConnection();
    if (!currentUser) {
      setStatus("请先登录摘星后再存入。", "error", [
        makeActionButton("去登录 ↗", () => void openWorkspaceUrl(`${origin}/login?next=%2Fworkspace%2Ftopics`)),
        makeActionButton("网页确认", () => void fallbackHashImport(origin, capturedDraft)),
      ]);
      return;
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
    const outcome = data?.results?.[0] ?? { created: true, imagesFailed: 0 };
    const singleId = outcome?.item?.id;
    const viewUrl = singleId ? `${origin}/workspace/topics?item=${singleId}` : `${origin}/workspace/topics`;
    showResult(capturedDraft, outcome, viewUrl);
  } catch (error) {
    if (error?.authExpired && origin) {
      setStatus(error.message, "error", [
        makeActionButton("重新登录 ↗", () => void openWorkspaceUrl(`${origin}/login?next=%2Fworkspace%2Ftopics`)),
      ]);
    } else if (capturedDraft && origin) {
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

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === "complete") {
    void detectActivePage();
  }
});

void syncConnection();
void detectActivePage();
