import { redirect } from "next/navigation";

/** 根路径直接进后台；没登录时后台会跳到 /admin/login，和原来的入口行为一致 */
export default function RootPage() {
  redirect("/admin");
}
