import "server-only";

/**
 * 后台管理员名单。
 * 密码由原项目（web）校验，账号体系只有一份；
 * 原项目的用户接口没有角色字段，所以“谁是管理员”由后台这边的配置决定。
 * 多个用户名用英文逗号分隔，例如 ADMIN_USERNAMES=admin,ops
 */
export const adminNames = (process.env.ADMIN_USERNAMES ?? "admin")
  .split(",")
  .map((name) => name.trim().toLowerCase())
  .filter(Boolean);

export function isAdminName(username: unknown) {
  return typeof username === "string" && adminNames.includes(username.trim().toLowerCase());
}
