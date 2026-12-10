import type { FastifyReply } from "fastify";
import { readMedia } from "./media.js";

export class ApiError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message);
  }
}

export const missing = (message = "没有找到该内容") => new ApiError(404, "NOT_FOUND", message);
export const conflict = (message = "草稿已更新，请先处理版本冲突") => new ApiError(409, "REVISION_CONFLICT", message);
export const invalid = (message: string) => new ApiError(400, "VALIDATION_ERROR", message);

const TRUNCATED_STREAM_CODES = new Set(["ECONNRESET", "ERR_STREAM_PREMATURE_CLOSE", "EPIPE", "ECONNABORTED"]);
const MULTIPART_413_CODES = new Set([
  "FST_REQ_FILE_TOO_LARGE",
  "FST_FILES_LIMIT",
  "FST_PARTS_LIMIT",
  "FST_FIELDS_LIMIT",
  "FST_ERR_CTP_BODY_TOO_LARGE",
]);
const MULTIPART_400_CODES = new Set([
  "FST_INVALID_MULTIPART_CONTENT_TYPE",
  "FST_PROTO_VIOLATION",
  "FST_INVALID_JSON_FIELD_ERROR",
]);

export function mapMultipartUploadError(
  error: unknown,
  options: {
    maxBytes: number;
    tooLargeMessage: string;
    contentLengthHeader?: string | string[];
  },
): ApiError | null {
  if (error instanceof ApiError) return error;
  const err = error as { statusCode?: number; code?: string; message?: string } | null;
  if (!err || typeof err !== "object") return null;

  if (err.statusCode === 413 || (err.code && MULTIPART_413_CODES.has(err.code))) {
    return new ApiError(413, "FILE_TOO_LARGE", options.tooLargeMessage);
  }

  const msg = typeof err.message === "string" ? err.message : "";
  const isTruncatedStream =
    (err.code !== undefined && TRUNCATED_STREAM_CODES.has(err.code)) ||
    /(unexpected end of form|unexpected end of multipart|terminated early|boundary not found|malformed part header|premature close|aborted)/i.test(msg);

  if (isTruncatedStream) {
    const rawLen = Array.isArray(options.contentLengthHeader)
      ? options.contentLengthHeader[0]
      : options.contentLengthHeader;
    const contentLength = Number(rawLen ?? 0);
    if (Number.isFinite(contentLength) && contentLength > options.maxBytes) {
      return new ApiError(413, "FILE_TOO_LARGE", options.tooLargeMessage);
    }
    return new ApiError(400, "MULTIPART_TRUNCATED", "上传数据流不完整或已中断，请重试");
  }

  if (err.statusCode === 406 || (err.code && MULTIPART_400_CODES.has(err.code))) {
    return new ApiError(400, "INVALID_MULTIPART", "上传请求格式不正确，请重新选择文件上传");
  }

  return null;
}

export async function sendMedia(reply: FastifyReply, media: { objectKey: string; mime: string }, range?: string) {
  const item = await readMedia(media.objectKey, range);
  reply.header("Cache-Control", "private, no-store").header("X-Content-Type-Options", "nosniff");
  if (item.url) return reply.redirect(item.url);
  reply.header("Accept-Ranges", "bytes");
  if (item.invalid) return reply.code(416).header("Content-Range", `bytes */${item.size}`).send();
  if (item.range) reply.code(206).header("Content-Range", item.range);
  if (item.length !== undefined) reply.header("Content-Length", item.length);
  return reply.type(media.mime).send(item.stream);
}
