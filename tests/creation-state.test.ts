import test from "node:test";
import assert from "node:assert/strict";
import { emptyDraft } from "../server/domain.js";
import { mergeDraft } from "../web/src/components/creation/draft-merge.js";
import { acknowledgePrompt, preparePrompt } from "../web/src/components/creation/pi/prompt.js";
import type { Draft } from "../web/src/lib/api/creation.js";

const base: Draft = {
  id: "draft", revision: 1, name: "初稿", data: emptyDraft, savedAt: null, updatedAt: "", hasUnsavedChanges: false,
};

test("工作稿按字段合并，保留远端媒体、设置、名称和版本", () => {
  const local = { ...base, data: { ...base.data, title: "本地", settings: { ...base.data.settings, topic: "新主题" } } };
  const remote = { ...base, revision: 2, name: "更名", data: { ...base.data, body: "远端", imageIds: ["a"],
    settings: { ...base.data.settings, tone: "轻松" } } };
  const result = mergeDraft(base, local, remote);
  assert.deepEqual(result, { ...remote, data: { ...remote.data, title: "本地", settings: { ...remote.data.settings, topic: "新主题" } } });
  assert.equal(mergeDraft(base, base, remote), remote);
  assert.equal(mergeDraft(base, remote, remote), remote);
  assert.equal(mergeDraft(undefined, local, remote), null);
});

test("同字段、媒体顺序和参考内容冲突都等待确认，保留本地时仍吸收其他远端修改", () => {
  for (const [mine, theirs] of [
    [{ body: "本地" }, { body: "远端" }],
    [{ imageIds: ["b", "a"] }, { imageIds: ["a", "c"] }],
    [{ settings: { ...base.data.settings, referenceId: "a" } }, { settings: { ...base.data.settings, reference: "B" } }],
  ]) {
    const local = { ...base, data: { ...base.data, ...mine } };
    const remote = { ...base, revision: 2, data: { ...base.data, title: "新标题", ...theirs } };
    assert.equal(mergeDraft(base, local, remote), null);
    assert.deepEqual(mergeDraft(base, local, remote, true)?.data, { ...local.data, title: "新标题" });
  }
});

test("原样重试固定版本、材料和会话，新发送使用新编号", () => {
  const original = preparePrompt({ text: "提问", mode: "send", revision: 1, workspacePaths: ["a"], sessionId: "s" });
  const updated = { text: "新提问", mode: "send" as const, revision: 2, workspacePaths: ["b"], sessionId: "s2" };
  assert.equal(preparePrompt(updated, original), original);
  assert.notEqual(preparePrompt(updated).requestId, original.requestId);
});

test("重复回执和晚到的 HTTP 回执不会把已结束的对话重新置为忙碌", () => {
  const prompt = preparePrompt({ text: "提问", mode: "send", sessionId: "s" });
  const empty = { activeRequest: null, streaming: null };
  for (const status of ["succeeded", "failed", "cancelled", "done"] as const) {
    const settled = acknowledgePrompt(empty, prompt, { duplicate: true, status });
    assert.equal(settled.streaming, null);
    assert.deepEqual(acknowledgePrompt(settled, prompt, { status: "running" }), settled);
  }
  const running = acknowledgePrompt(empty, prompt, {});
  assert.ok(running.streaming);
  assert.deepEqual(acknowledgePrompt(running, { ...prompt, requestId: "older" }, { duplicate: true, status: "succeeded" }), running);
});
