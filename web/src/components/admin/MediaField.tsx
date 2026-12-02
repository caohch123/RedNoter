"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash, Upload } from "lucide-react";
import { FadeImage as Image } from "@/components/ui/FadeImage";
import { uploadFile } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/client";
import { btn, Spinner } from "./ui";

/** 图片在浏览器里先缩到最长边 1600px 再上传：上传快，官网加载也快 */
const MAX_EDGE = 1600;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

async function prepareImage(file: File): Promise<{ blob: Blob; name: string }> {
  const keep = { blob: file as Blob, name: file.name };
  // GIF 可能是动图，缩放会丢掉动画，原样上传
  if (file.type === "image/gif") return keep;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return keep;
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) {
    bitmap.close();
    return keep;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));
  // Safari 不支持导出 WebP，会退回 PNG，这时改用 JPEG
  let blob = await encode("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg");
  if (!blob) return keep;
  const base = file.name.replace(/\.[^.]+$/, "") || "image";
  return { blob, name: `${base}.${blob.type === "image/webp" ? "webp" : "jpg"}` };
}

const message = (error: unknown) => (error instanceof ApiError ? error.message : "上传失败，请稍后再试");

/**
 * 上传图片：显示当前图片，点「上传图片」换一张。
 * shape 决定预览框的形状（封面用竖图，头像用圆形）。
 */
export function ImageField({
  id,
  value,
  onChange,
  shape = "cover",
  optional,
}: {
  id: string;
  value: string;
  onChange: (url: string) => void;
  shape?: "cover" | "avatar";
  optional?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
      setError("请选择 JPG、PNG、WebP 或 GIF 图片");
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const { blob, name } = await prepareImage(file);
      if (blob.size > MAX_IMAGE_BYTES) throw new ApiError("PAYLOAD_TOO_LARGE", "图片太大了，最大 8MB", 413);
      const result = await uploadFile(blob, name, setProgress);
      onChange(result.url);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const frame =
    shape === "avatar" ? "h-16 w-16 rounded-full" : "aspect-[3/4] w-28 rounded-xl";

  return (
    <div>
      <div className="flex items-end gap-4">
        <div className={`relative shrink-0 overflow-hidden bg-sand-100 ring-1 ring-ink-900/10 ${frame}`}>
          {value ? (
            <Image alt="" className="object-cover" fill sizes="240px" src={value} />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-ink-400">
              <ImagePlus size={shape === "avatar" ? 18 : 22} />
            </span>
          )}
          {busy && (
            <span className="absolute inset-0 grid place-items-center bg-white/70 text-xs font-medium text-ink-700">
              {progress > 0 && progress < 1 ? `${Math.round(progress * 100)}%` : <Spinner />}
            </span>
          )}
        </div>
        <div className="flex flex-col items-start gap-2">
          <button className={btn.outline} disabled={busy} onClick={() => input.current?.click()} type="button">
            <Upload size={15} />
            {value ? "换一张" : "上传图片"}
          </button>
          {optional && value && (
            <button className={btn.ghost} disabled={busy} onClick={() => onChange("")} type="button">
              <Trash size={15} />
              移除
            </button>
          )}
        </div>
      </div>
      <input
        ref={input}
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="sr-only"
        id={id}
        onChange={(e) => pick(e.target.files?.[0])}
        tabIndex={-1}
        type="file"
      />
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </div>
  );
}
