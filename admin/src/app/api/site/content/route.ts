import { NextResponse } from "next/server";
import { readSiteContent } from "@/lib/store";

// GET /api/site/content（公开）官网首页的全部内容：官网服务端定时来读，后台编辑时也从这里读
export async function GET() {
  return NextResponse.json(await readSiteContent(), {
    headers: { "Cache-Control": "no-store" },
  });
}
