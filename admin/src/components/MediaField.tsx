"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash, Upload } from "lucide-react";
import { Img } from "@/components/Img";
import { ApiError, uploadFile } from "@/lib/api";
import { btn, Spinner } from "./ui";

const MAX_EDGE = 1600;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

async function prepareImage(file: File, maxEdge = MAX_EDGE): Promise<{ blob: Blob; name: string }> {
  const keep = { blob: file as Blob, name: file.name };
  if (file.type === "image/gif") return keep;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return keep;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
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
  let blob = await encode("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg");
  if (!blob) return keep;
  const base = file.name.replace(/\.[^.]+$/, "") || "image";
  return { blob, name: `${base}.${blob.type === "image/webp" ? "webp" : "jpg"}` };
}

const message = (error: unknown) => (error instanceof ApiError ? error.message : "上传失败，请稍后再试");

/**
 * 上传图片：支持点击与拖拽上传，上传前浏览器端自动压缩。
 */
export function ImageField({
  id,
  value,
  onChange,
  shape = "cover",
  optional,
  maxEdge,
  ratio,
}: {
  id: string;
  value: string;
  onChange: (url: string) => void;
  shape?: "cover" | "avatar" | "screen";
  optional?: boolean;
  maxEdge?: number;
  ratio?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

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
      const { blob, name } = await prepareImage(file, maxEdge);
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
    shape === "avatar"
      ? "h-14 w-14 rounded-full"
      : shape === "screen"
        ? "aspect-[16/10] w-52 rounded-[4px]"
        : ratio ? "h-24 rounded-md" : "aspect-[3/4] w-24 rounded-[4px]";

  return (
    <div
      className={`rounded-lg border border-dashed p-3 transition-colors ${
        dragging ? "border-g-primary bg-g-primary-soft/40" : "border-g-border bg-g-bg"
      }`}
      onDragLeave={() => setDragging(false)}
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!busy) void pick(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="flex flex-wrap items-center gap-4">
        <div style={ratio ? { aspectRatio: ratio } : undefined} className={`relative shrink-0 overflow-hidden border border-g-border bg-white ${frame}`}>
          {value ? (
            <Img src={value} />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-g-muted">
              <ImagePlus size={shape === "avatar" ? 16 : 20} />
            </span>
          )}
          {busy && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/85 px-2 text-xs font-medium text-g-primary">
              {progress > 0 && progress < 1 ? (
                <>
                  <span>{Math.round(progress * 100)}%</span>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-g-divider">
                    <div className="h-full bg-g-primary" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                </>
              ) : (
                <Spinner />
              )}
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <button className={btn.outline} disabled={busy} onClick={() => input.current?.click()} type="button">
              <Upload size={14} />
              {value ? "更换图片" : "上传图片"}
            </button>
            {optional && value && (
              <button className={btn.ghost} disabled={busy} onClick={() => onChange("")} type="button">
                <Trash size={14} />
                移除
              </button>
            )}
          </div>
          {!ratio && <p className="text-xs text-g-secondary">
            {dragging ? "松手即可上传" : "支持拖拽图片至此或点击上传（JPG / PNG / WebP / GIF）"}
          </p>}
        </div>
      </div>
      <input
        ref={input}
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="sr-only"
        id={id}
        onChange={(e) => void pick(e.target.files?.[0])}
        tabIndex={-1}
        type="file"
      />
      {error && (
        <p className="mt-2 text-xs text-g-err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
