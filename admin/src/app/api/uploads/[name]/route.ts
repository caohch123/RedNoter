import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { findUpload } from "@/lib/store";

/**
 * GET /api/uploads/:name（公开）后台上传的图片。官网的 /api/uploads/* 会转发到这里。
 * 文件名是随机的，内容不会变，可以长期缓存；顺带支持 Range 请求（断点续传）。
 */
export async function GET(request: Request, ctx: RouteContext<"/api/uploads/[name]">) {
  const { name } = await ctx.params;
  const file = await findUpload(name);
  if (!file) return new Response("Not found", { status: 404 });

  const headers = new Headers({
    "Content-Type": file.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    // bytes=start-end、bytes=start-、bytes=-suffix 三种写法
    let start = range[1] ? Number(range[1]) : Math.max(0, file.size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : file.size - 1;
    end = Math.min(end, file.size - 1);
    if (start > end || start >= file.size) {
      headers.set("Content-Range", `bytes */${file.size}`);
      return new Response(null, { status: 416, headers });
    }
    start = Math.max(0, start);
    headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
    headers.set("Content-Length", String(end - start + 1));
    const stream = Readable.toWeb(createReadStream(file.filePath, { start, end })) as ReadableStream;
    return new Response(stream, { status: 206, headers });
  }

  headers.set("Content-Length", String(file.size));
  const stream = Readable.toWeb(createReadStream(file.filePath)) as ReadableStream;
  return new Response(stream, { status: 200, headers });
}
