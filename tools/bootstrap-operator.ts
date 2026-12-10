import { db } from "../server/config.js";
import { recordAudit } from "../server/operations.js";

try {
  const [username, ...extra] = process.argv.slice(2);
  if (!username || extra.length) throw new Error("请提供一个已注册的账号名");
  const account = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('operations-admin-membership', 0))`;
    if (await tx.account.count({ where: { role: "admin", status: "active", deletedAt: null } })) {
      throw new Error("已有运营管理员，请通过工作台后台管理角色");
    }
    const user = await tx.account.findUnique({ where: { usernameKey: username.toLowerCase(), status: "active", deletedAt: null } });
    if (!user) throw new Error("请先在官网注册并确认账号可登录");
    await tx.accountSession.deleteMany({ where: { userId: user.id } });
    const updated = await tx.account.update({ where: { id: user.id }, data: { role: "admin" } });
    await recordAudit(tx, { actorId: user.id, action: "users.bootstrap-admin", targetType: "account", targetId: user.id });
    return updated;
  });
  console.log(`已初始化运营管理员 ${account.username}，请重新登录`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "无法初始化运营管理员");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
