import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { saveUpload } from "@/lib/store";

// POST /api/admin/uploads（管理员）multipart 字段 file，支持 jpg/png/webp/gif 图片，最大 8MB
export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return errorResponse(400, "VALIDATION_ERROR", "请选择要上传的图片");
  }

  const saved = await saveUpload(file);
  if (!saved.ok) {
    return saved.reason === "too_large"
      ? errorResponse(413, "PAYLOAD_TOO_LARGE", "图片太大了，最大 8MB")
      : errorResponse(415, "UNSUPPORTED_MEDIA", "只支持 JPG、PNG、WebP、GIF 图片");
  }
  return NextResponse.json(saved.upload, { status: 201 });
}
