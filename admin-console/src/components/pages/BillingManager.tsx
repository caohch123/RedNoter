"use client";

import { ReceiptText } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "../ui";

/** 计费管理：项目里没有计费接口，这里只说明现状 */
export function BillingManager() {
  return (
    <div className="space-y-6">
      <PageHeader
        description="计费流水需要后端提供对应接口，当前项目里还没有，这一页只保留入口。"
        title="计费管理"
      />

      <Panel>
        <EmptyState
          description="创作服务的接口清单（docs/openapi.json）里没有流水、余额、结算相关端点，原项目的 mock 也没有。等后端补上计费接口后再接，这里不会用本地文件伪造数据。"
          icon={<ReceiptText size={22} />}
          title="后端暂未提供计费接口"
        />
      </Panel>
    </div>
  );
}
