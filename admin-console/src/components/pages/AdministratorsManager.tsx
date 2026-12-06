"use client";

import { ShieldCheck } from "lucide-react";
import { btn, EmptyState, PageHeader, Panel } from "../ui";
import Link from "next/link";

/** 管理员管理：没有独立的增删接口，管理员身份来自原项目用户库的 role */
export function AdministratorsManager() {
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Link className={btn.outline} href="/admin/users">
            <ShieldCheck size={15} />
            查看用户角色
          </Link>
        }
        description="管理员就是原项目用户库里 role 为 admin 的账号，由账号体系统一维护。"
        title="管理员管理"
      />

      <Panel>
        <EmptyState
          description="后端只提供注册用户列表（含 role 字段），没有单独的管理员新增、停用、删除接口，所以这一页不做任何写操作。要调整角色，直接在原项目的用户库里改，刷新用户管理页即可看到。"
          hint="GET /api/admin/users"
          icon={<ShieldCheck size={22} />}
          title="管理员名单以用户库为准"
        />
      </Panel>
    </div>
  );
}
