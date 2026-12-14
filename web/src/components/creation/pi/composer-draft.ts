import { useCallback, useEffect, useState } from "react";
import type { PiFilesResult, PiWorkspaceRef } from "@/lib/api/pi";
import type { Settings } from "@/lib/api/creation";

export const topicPlaceholder = "【请补写主题】";

export function briefPrompt(s: Settings) {
  const rewrite = s.mode === "rewrite";
  const length = { short: "约 250 字", standard: "400–600 字", long: "约 800 字" }[s.length];
  const keep = [s.keepHook && "开头钩子", s.keepParagraphs && "段落结构", s.keepTags && "标签"].filter(Boolean);
  return [
    rewrite ? `请参考已解析的笔记${s.referenceTitle ? `《${s.referenceTitle}》` : ""}，写一版仿写初稿。` : "请按以下要求写一篇小红书笔记初稿。",
    (!rewrite || s.topic.trim()) && `主题：${s.topic.trim() || topicPlaceholder}`,
    s.category && `品类：${s.category}`,
    s.facts && `素材与事实：${s.facts}`,
    rewrite && s.angle && `仿写角度：${s.angle}`,
    rewrite && `改写强度：${s.intensity}，保留：${keep.join("、") || "无"}`,
    s.audience && `受众：${s.audience}`,
    `语气：${s.tone}，篇幅：${length}，标题风格：${s.titleStyle}`,
    `添加 ${s.tagCount} 个话题标签，${s.emoji ? "适量使用" : "不用"} emoji。`,
    s.instructions && `补充要求：${s.instructions}`,
  ].filter(Boolean).join("\n");
}

type Draft = { text: string; generate: boolean; refs: PiWorkspaceRef[] };
const empty: Draft = { text: "", generate: false, refs: [] };

function restore(key: string): Draft {
  if (!key) return empty;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (typeof saved?.text === "string" && Array.isArray(saved.refs)) {
      return {
        text: saved.text, generate: saved.generate === true,
        refs: saved.refs.filter((r: PiWorkspaceRef) => typeof r?.path === "string" &&
          typeof r.name === "string" && (r.kind === "file" || r.kind === "dir")),
      };
    }
  } catch { /* Storage can be unavailable in private browsing. */ }
  return empty;
}

// The owning panel is keyed by account, draft and conversation.
export function useComposerDraft(key: string) {
  const [draft, setDraft] = useState(() => restore(key));
  useEffect(() => {
    if (!key) return;
    try {
      if (draft.text || draft.refs.length) sessionStorage.setItem(key, JSON.stringify(draft));
      else sessionStorage.removeItem(key);
    } catch { /* Keep the in-memory draft if the tab's quota is exhausted. */ }
  }, [draft, key]);

  const setText = useCallback((text: string, generate?: boolean) => {
    setDraft(d => ({ ...d, text, generate: Boolean(text.trim()) && (generate ?? d.generate) }));
  }, []);
  const setWorkspaceRefs = useCallback((change: (items: PiWorkspaceRef[]) => PiWorkspaceRef[]) => {
    setDraft(d => ({ ...d, refs: change(d.refs) }));
  }, []);
  const validateRefs = useCallback((files: PiFilesResult) => {
    const paths = new Set(files.files.map(f => f.path));
    setWorkspaceRefs(items => items.filter(r => r.kind === "dir" ? files.directories.includes(r.path) : paths.has(r.path)));
  }, [setWorkspaceRefs]);
  const clearSent = () => setDraft(current => ({
    text: current.text === draft.text ? "" : current.text,
    generate: current.text !== draft.text && current.generate,
    refs: current.refs.filter(ref => !draft.refs.includes(ref)),
  }));
  return { text: draft.text, generate: draft.generate, workspaceRefs: draft.refs, setWorkspaceRefs, setText, clearSent, validateRefs };
}
