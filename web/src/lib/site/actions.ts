"use server";

import { updateTag } from "next/cache";
import { getServerUser } from "@/lib/auth/server";
import { SITE_CONTENT_TAG } from "./types";

/**
 * 后台保存成功后调用：让首页缓存立即过期，下一次打开官网就是新内容。
 * 内容保存在后端时，Next.js 不知道数据变了，所以由后台页面在保存后主动通知一次。
 */
export async function refreshSiteContent(): Promise<void> {
  const user = await getServerUser();
  if (user?.role !== "admin") return;
  updateTag(SITE_CONTENT_TAG);
}
