"use client";

import { Users } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "../ui";

/** 官网访客统计：没有访客采集接口 */
export function VisitorsView() {
  return (
    <div className="space-y-6">
      <PageHeader description="访客数据需要专门的采集与查询接口，当前项目里没有。" title="官网访客统计" />

      <Panel>
        <EmptyState
          description="接口清单里没有访客、访问量、在线人数相关端点，这一页不再读取本地 JSON，等后端提供采集接口后再接。"
          icon={<Users size={22} />}
          title="后端暂未提供访客统计接口"
        />
      </Panel>
    </div>
  );
}
