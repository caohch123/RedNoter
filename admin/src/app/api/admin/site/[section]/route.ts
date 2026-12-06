import { NextResponse } from "next/server";
import { isSiteSection, validateSection } from "@site/validate";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { notifySite } from "@/lib/notify-site";
import { writeSiteSection } from "@/lib/store";

// PUT /api/admin/site/:section（管理员）整块保存官网的一个板块，保存后通知官网刷新
export async function PUT(request: Request, ctx: RouteContext<"/api/admin/site/[section]">) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;

  const { section } = await ctx.params;
  if (!isSiteSection(section)) return errorResponse(404, "NOT_FOUND", "没有这个板块");

  const body: unknown = await request.json().catch(() => undefined);
  const checked = validateSection(section, body);
  if (!checked.ok) return errorResponse(400, "VALIDATION_ERROR", checked.message);

  await writeSiteSection(section, checked.value);
  // 官网暂时连不上也算保存成功，官网的缓存最多一分钟后会自己重新读取
  const siteRefreshed = await notifySite();
  return NextResponse.json({ value: checked.value, siteRefreshed });
}
