"use client";

import { ReceiptText } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "../ui";

/** 计费管理 */
export function BillingManager() {
  return (
    <div className="space-y-6">
      <PageHeader title="计费管理" />

      <Panel>
        <EmptyState
          description="计费功能开放后，可在此查看流水、余额与结算记录。"
          icon={<ReceiptText size={22} />}
          title="计费功能即将上线"
        />
      </Panel>
    </div>
  );
}
