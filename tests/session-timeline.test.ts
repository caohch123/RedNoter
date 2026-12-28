import assert from "node:assert/strict";
import test from "node:test";
import { buildSessionTimeline, queueText, spoken } from "../web/src/components/creation/pi/session-timeline.js";

const name = "star_stage_note";
const runId = "01234567-89ab-cdef-0123-456789abcdef";
const call = (id: string, tool = name) => ({ type: "toolCall" as const, id, name: tool, arguments: {} });

test("候选稿按运行编号去重，未绑定消息的工具仍保留在时间线末尾", () => {
  const result = buildSessionTimeline({
    messages: [{ role: "assistant", content: [call("a")] }],
    tools: [
      { id: "a", name, args: {}, status: "done" },
      { id: "b", name, args: {}, status: "done", output: JSON.stringify({ runId }) },
      { id: "c", name, args: {}, status: "done" },
    ],
    artifacts: {
      a: { kind: "candidate", toolCallId: "a", runId },
      c: { kind: "candidate", toolCallId: "c", runId: "other" },
    },
  }, false);
  assert.deepEqual(result.artifactsByIndex.get(0), [{ kind: "candidate", runId }]);
  assert.deepEqual(result.orphanTools.map((item) => item.id), ["b", "c"]);
  assert.deepEqual(result.orphanArtifacts, [{ kind: "candidate", runId: "other" }]);
  assert.equal(result.totalInlineCount, 2);
});

test("已保存的失败结果优先于实时状态，下一轮不沿用上一轮的小结", () => {
  const result = buildSessionTimeline({
    messages: [
      { role: "assistant", content: [call("a")] },
      { role: "toolResult", toolCallId: "a", toolName: name, content: [], isError: true },
      { role: "user", content: "继续" },
      { role: "assistant", content: [{ type: "text", text: "好的" }] },
    ],
    tools: [{ id: "a", name, args: {}, status: "done" }],
    artifacts: { a: { kind: "candidate", toolCallId: "a", runId } },
  }, true);
  assert.equal(result.totalInlineCount, 0);
  assert.match(result.summaries.get(0)!.text, /部分操作未完成/);
  assert.equal(result.summaries.has(3), false);
  assert.equal(result.currentSummary, 3);
});

test("对话气泡与待发送队列隐藏创作上下文", () => {
  const prompt = "【摘星上下文】设置\n【用户请求】写一篇\n 笔记\n\n请直接产出整篇笔记，并通过工具提交";
  assert.deepEqual(spoken(prompt), { text: "写一篇\n 笔记", contextual: true });
  assert.equal(queueText(prompt), "写一篇 笔记");
  assert.equal(queueText("【摘星上下文】设置"), "等待发送的指令");
});
