import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { errorResponse, requireAdmin } from "@/lib/mock/http";
import { writeSiteSection } from "@/lib/mock/site-store";
import { SITE_CONTENT_TAG } from "@/lib/site/types";
import { isSiteSection, validateSection } from "@/lib/site/validate";

// MOCK：PUT /api/admin/site/:section（管理员）整块保存官网的一个板块
export async function PUT(request: Request, ctx: RouteContext<"/api/admin/site/[section]">) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;

  const { section } = await ctx.params;
  if (!isSiteSection(section)) return errorResponse(404, "NOT_FOUND", "没有这个板块");

  const body: unknown = await request.json().catch(() => undefined);
  const checked = validateSection(section, body);
  if (!checked.ok) return errorResponse(400, "VALIDATION_ERROR", checked.message);

  await writeSiteSection(section, checked.value);
  // 立刻让首页的缓存过期，下一次访问就是新内容
  revalidateTag(SITE_CONTENT_TAG, { expire: 0 });
  return NextResponse.json({ [section]: checked.value });
}
