import { creation, type ParsedXhsNote } from "../../../lib/api/creation";
import type { PiMessage } from "@/lib/api/pi";
import type { usePiSession } from "./use-pi-session";
import { parseMediaBatchOutput, parseXhsNoteOutput, type MediaBatch } from "./note-diff";

export const toolLabels: Record<string, string> = {
  star_note_snapshot: "查看当前笔记",
  star_stage_note: "生成修改候选",
  star_ask_user: "需求对齐",
  star_confirm_plan: "确认创作计划",
  star_render_cards: "生成文字卡片配图",
  star_generate_images: "AI 生成配图",
  star_generate_video: "AI 生成视频",
  star_fetch_xhs_note: "解析小红书链接",
  star_web_search: "联网搜索",
  star_fetch_webpage: "读取网页正文",
  read: "阅读参考资料",
  ls: "浏览资料目录",
  grep: "检索资料",
  find: "查找资料",
};

export const textOf = (message: PiMessage) => {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => part && typeof part === "object" && (part as { type?: string }).type === "text"
    ? [(part as { text?: string }).text ?? ""] : []).join("\n");
};

function hasThinking(message: PiMessage) {
  const content = (message as { content?: unknown }).content;
  return Array.isArray(content) && content.some((part) => part?.type === "thinking" && typeof part.thinking === "string" && part.thinking.trim());
}

const callsOf = (message: PiMessage) => {
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) => part && typeof part === "object" && (part as { type?: string }).type === "toolCall"
    ? [part as { id: string; name: string; arguments: Record<string, unknown> }] : []);
};

/** 网关会把左栏设置拼成一整段上下文再发给 Pi；气泡里只留用户自己写的那句。 */
const CONTEXT_MARK = "【用户请求】";
const TRAILING_PROMPT_RE = /\n\n(?:请直接产出整篇笔记，并通过|如果现有主题和信息够清楚，请直接产出|这轮只改用户点名的部分：)[\s\S]*$/;
export const spoken = (raw: string) => {
  const index = raw.lastIndexOf(CONTEXT_MARK);
  if (index === -1) return { text: raw.trim(), contextual: false };
  const text = raw.slice(index + CONTEXT_MARK.length).replace(TRAILING_PROMPT_RE, "").trim();
  return { text, contextual: true };
};

export const queueText = (raw: string) => {
  const extracted = spoken(raw).text.replace(/\s+/g, " ").trim();
  if (!extracted || extracted.startsWith("【摘星上下文】")) return "等待发送的指令";
  return extracted;
};

function webSearchOutputOf(output?: string): { query?: string; provider?: string; status?: "ok" | "empty" | "unavailable"; results: Array<{ title: string; url: string; snippet?: string }> } | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output) as {
      query?: string; provider?: string; status?: "ok" | "empty" | "unavailable";
      results?: Array<{ title?: string; url?: string; snippet?: string }>;
    };
    if (!Array.isArray(parsed.results)) return null;
    const results = parsed.results.flatMap((item) => item?.title && item?.url && /^https?:\/\//i.test(item.url)
      ? [{ title: item.title, url: item.url, snippet: item.snippet }] : []);
    return { query: parsed.query, provider: parsed.provider, status: parsed.status, results };
  } catch {
    return null;
  }
}

export type TurnSummary = { text: string; sources: Array<{ title: string; url: string }> };

export type InlineArtifact =
  | { kind: "candidate"; runId: string }
  | { kind: "media"; batch: MediaBatch }
  | { kind: "xhsNote"; key: string; note: ParsedXhsNote };
type ResolvedCall = { id: string; name: string; status: string; output?: string };

type TimelineInput = Pick<ReturnType<typeof usePiSession>, "messages" | "tools" | "artifacts">;

export function buildSessionTimeline(session: TimelineInput, sessionBusy: boolean) {
  const toolResultMap = new Map<string, { text: string; isError: boolean }>();
  for (const msg of session.messages) {
    if (msg.role !== "toolResult") continue;
    const tr = msg as { toolCallId?: string; content?: { text?: string }[]; isError?: boolean };
    if (!tr.toolCallId) continue;
    toolResultMap.set(tr.toolCallId, {
      text: (tr.content ?? []).map((part) => part.text ?? "").join("\n"),
      isError: Boolean(tr.isError),
    });
  }
  const liveToolMap = new Map(session.tools.map((tool) => [tool.id, tool]));
  const renderedCallIds = new Set<string>();
  const collectArtifacts = createArtifactCollector(session.artifacts);
  const callsByIndex = new Map<number, ResolvedCall[]>();
  const artifactsByIndex = new Map<number, InlineArtifact[]>();
  let totalInlineCount = 0;

  session.messages.forEach((msg, index) => {
    if (msg.role !== "assistant") return;
    const calls = callsOf(msg);
    const resolvedCalls: ResolvedCall[] = calls.map((call) => {
      renderedCallIds.add(call.id);
      const persisted = toolResultMap.get(call.id);
      const live = liveToolMap.get(call.id);
      return {
        id: call.id,
        name: call.name,
        status: persisted ? (persisted.isError ? "failed" : "done") : live ? live.status : sessionBusy ? "running" : "done",
        output: persisted?.text ?? live?.output,
      };
    });
    callsByIndex.set(index, resolvedCalls);
    const artifacts = collectArtifacts(resolvedCalls);
    artifactsByIndex.set(index, artifacts);
    totalInlineCount += artifacts.length;
  });

  const orphanTools = session.tools.filter((tool) => !renderedCallIds.has(tool.id));
  const orphanArtifacts = collectArtifacts(orphanTools);
  totalInlineCount += orphanArtifacts.length;

  const { summaries, currentSummary } = summarizeTurns(session.messages, callsByIndex, artifactsByIndex);
  return { summaries, currentSummary, artifactsByIndex, orphanTools, orphanArtifacts, totalInlineCount };
}

function createArtifactCollector(artifacts: TimelineInput["artifacts"]) {
  const seenStages = new Set<string>();
  const seenBatches = new Set<string>();
  const seenXhsNotes = new Set<string>();

  return (items: ResolvedCall[]): InlineArtifact[] => {
    const out: InlineArtifact[] = [];
    for (const item of items) {
      if (item.status !== "done") continue;
      const structured = artifacts[item.id];
      if (structured) {
        if (structured.kind === "candidate" && !seenStages.has(structured.runId)) {
          seenStages.add(structured.runId);
          out.push({ kind: "candidate", runId: structured.runId });
          continue;
        }
        if (structured.kind === "media" && !seenBatches.has(item.id)) {
          seenBatches.add(item.id);
          out.push({
            kind: "media",
            batch: {
              key: item.id,
              engine: structured.batch.engine,
              items: structured.batch.items.map((entry) => ({ ...entry, url: creation.media(entry.mediaId) })),
            },
          });
          continue;
        }
      }
      if (!item.output) continue;
      if (item.name === "star_stage_note") {
        const match = item.output.match(/"runId":"([0-9a-f-]{36})"/);
        if (match && !seenStages.has(match[1])) {
          seenStages.add(match[1]);
          out.push({ kind: "candidate", runId: match[1] });
        }
      } else if (item.name === "star_render_cards" || item.name === "star_generate_images" || item.name === "star_generate_video") {
        const parsed = parseMediaBatchOutput(item.output, item.id);
        if (parsed && !seenBatches.has(parsed.key)) {
          seenBatches.add(parsed.key);
          out.push({ kind: "media", batch: parsed });
        }
      } else if (item.name === "star_fetch_xhs_note") {
        const parsed = parseXhsNoteOutput(item.output);
        if (parsed && !seenXhsNotes.has(item.id)) {
          seenXhsNotes.add(item.id);
          out.push({ kind: "xhsNote", key: item.id, note: parsed });
        }
      }
    }
    return out;
  };
}

function summarizeTurns(
  messages: PiMessage[],
  callsByIndex: Map<number, ResolvedCall[]>,
  artifactsByIndex: Map<number, InlineArtifact[]>,
) {
  const summaries = new Map<number, TurnSummary>();
  let assistantIndex: number | undefined;
  let replyIndex: number | undefined;
  let thought = false;
  let failed = false;
  let steps = new Set<string>();
  let sources = new Map<string, { title: string; url: string }>();
  const finishTurn = () => {
    const index = replyIndex ?? assistantIndex;
    if (index !== undefined && (thought || steps.size || failed)) {
      const actions = [...steps].slice(0, 3);
      const text = actions.length ? `思考小结 · ${actions.join("、")}` : failed ? "思考小结 · 部分操作未完成" : "思考小结 · 已梳理当前请求";
      summaries.set(index, { text: actions.length && failed ? text + "，部分操作未完成" : text, sources: [...sources.values()].slice(0, 5) });
    }
    return index;
  };
  messages.forEach((msg, index) => {
    if (msg.role === "user") {
      finishTurn();
      assistantIndex = replyIndex = undefined;
      thought = failed = false;
      steps = new Set();
      sources = new Map();
    }
    if (msg.role !== "assistant") return;
    assistantIndex = index;
    if (textOf(msg) || artifactsByIndex.get(index)?.length) replyIndex = index;
    thought ||= hasThinking(msg);
    for (const call of callsByIndex.get(index) ?? []) {
      if (call.status === "failed") failed = true;
      if (call.status !== "done") continue;
      const action = ["ls", "read", "grep", "find"].includes(call.name) ? "梳理参考资料" : toolLabels[call.name];
      if (action) steps.add(action);
      if (call.name === "star_web_search") {
        for (const source of webSearchOutputOf(call.output)?.results ?? []) sources.set(source.url, source);
      }
    }
  });
  const currentSummary = finishTurn();
  return { summaries, currentSummary };
}
