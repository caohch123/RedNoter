import { createHash } from "node:crypto";
import { z } from "zod";

import { imageRatio } from "../image-size.js";

const imageItem = z.object({
  label: z.string().trim().min(1).max(80).describe("在预览卡片中显示的简短标题"),
  prompt: z.string().trim().min(1).max(2000).describe("描述画面主体、光线、构图、质感和色调"),
  ratio: imageRatio.describe("仅填写用户明确指定的图片比例"),
});
export const piImageItemsSchema = z.array(imageItem.partial({ ratio: true })).min(1).max(6);

export const piImageApprovalSchema = z.object({
  sessionId: z.string().min(1).max(200),
  turnRequestId: z.uuid(),
  revision: z.number().int().nonnegative(),
  approvalId: z.uuid(),
  items: z.array(imageItem).min(1).max(6),
});

export type PiImageApproval = z.infer<typeof piImageApprovalSchema>;

function deterministicUuid(parts: (string | number)[]) {
  const bytes = createHash("sha256").update(JSON.stringify(parts)).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function piImageApprovalId(draftId: string, sessionId: string, turnRequestId: string, toolCallId: string) {
  return deterministicUuid(["pi-image-approval", draftId, sessionId, turnRequestId, toolCallId]);
}

export function piImageBatchIdentity(draftId: string, ownerId: string, approval: PiImageApproval) {
  const { sessionId, turnRequestId, revision, approvalId, items } = approval;
  const fingerprint = createHash("sha256").update(JSON.stringify([
    "pi-image-approval", ownerId, draftId, sessionId, turnRequestId, revision, approvalId,
    items.map(({ label, prompt, ratio }) => [label, prompt, ratio]),
  ])).digest("hex");
  const runIds = items.map((_, index) => index === 0 ? approvalId : deterministicUuid(["pi-image-run", approvalId, index]));
  return { fingerprint, runIds };
}

export const piVideoItemSchema = z.object({
  label: z.string().trim().min(1).max(80).default("AI 视频").describe("在预览卡片中显示的简短标题"),
  mode: z.enum(["textToVideo", "imageToVideo"]).default("textToVideo").describe("生成模式：textToVideo 为文生视频；imageToVideo 为图生视频（以当前封面或首张配图作为首帧）"),
  prompt: z.string().trim().min(1).max(2000).describe("描述视频镜头运动、主体动作、光影氛围与节奏"),
  duration: z.union([z.literal(5), z.literal(10)]).default(5).describe("视频时长（秒），可选 5 或 10，默认 5"),
  ratio: z.enum(["9:16", "16:9", "1:1", "3:4"]).default("9:16").describe("画面比例（仅文生视频生效，竖屏小红书默认 9:16）"),
  sourceCoverId: z.uuid().optional().describe("可选首帧图片 ID，图生视频默认使用当前封面或首张配图"),
});

export const piVideoApprovalSchema = z.object({
  sessionId: z.string().min(1).max(200),
  turnRequestId: z.uuid(),
  revision: z.number().int().nonnegative(),
  approvalId: z.uuid(),
  item: piVideoItemSchema,
});

export type PiVideoItem = z.infer<typeof piVideoItemSchema>;
export type PiVideoApproval = z.infer<typeof piVideoApprovalSchema>;

export function piVideoApprovalId(draftId: string, sessionId: string, turnRequestId: string, toolCallId: string) {
  return deterministicUuid(["pi-video-approval", draftId, sessionId, turnRequestId, toolCallId]);
}

export function piVideoIdentity(draftId: string, ownerId: string, approval: PiVideoApproval) {
  const { sessionId, turnRequestId, revision, approvalId, item } = approval;
  const fingerprint = createHash("sha256").update(JSON.stringify([
    "pi-video-approval", ownerId, draftId, sessionId, turnRequestId, revision, approvalId,
    item.mode, item.label, item.prompt, item.duration, item.ratio, item.sourceCoverId ?? null,
  ])).digest("hex");
  return { fingerprint, runId: approvalId };
}
