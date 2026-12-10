import assert from "node:assert/strict";
import { test } from "node:test";
import { EXTENSION_CAPTURE_PREFIX, MAX_EXTENSION_CAPTURE_HASH, extensionCaptureHash, preserveExtensionCapture, workspaceLoginHref } from "../web/src/lib/extension-capture-url.js";

const fragment = EXTENSION_CAPTURE_PREFIX + encodeURIComponent(JSON.stringify({
  posts: [{ id: "0123456789abcdef01234567", title: "一篇待确认的笔记" }],
}));

test("扩展载荷经过重新登录时仍保留在 URL 片段中", () => {
  const next = "/workspace/topics?extension=1";
  const login = workspaceLoginHref("/workspace/topics", "?extension=1", fragment);
  const loginUrl = new URL(login, "http://localhost:3000");
  assert.equal(loginUrl.pathname, "/login");
  assert.equal(loginUrl.searchParams.get("next"), next);
  assert.equal(loginUrl.hash, fragment);
  assert.equal(preserveExtensionCapture(next, loginUrl.hash), next + fragment);
  assert.equal(preserveExtensionCapture("/register" + loginUrl.search, loginUrl.hash), "/register" + loginUrl.search + fragment);
});

test("非采集片段与其他路径不接收待导入内容", () => {
  assert.equal(extensionCaptureHash("#section"), "");
  assert.equal(extensionCaptureHash(EXTENSION_CAPTURE_PREFIX), "");
  assert.equal(extensionCaptureHash(EXTENSION_CAPTURE_PREFIX + "a".repeat(MAX_EXTENSION_CAPTURE_HASH)), "");
  assert.equal(preserveExtensionCapture("/workspace/assets", fragment), "/workspace/assets");
  assert.equal(preserveExtensionCapture("//external.example/login", fragment), "//external.example/login");
  assert.equal(preserveExtensionCapture("/\\external.example/login", fragment), "/\\external.example/login");
  assert.equal(workspaceLoginHref("/workspace/assets", "", fragment), "/login?next=%2Fworkspace%2Fassets");
});
