"use client";

import { ScrollText } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "../ui";

/** 日志系统 */
export function LogsManager() {
  return (
    <div className="space-y-6">
      <PageHeader title="日志系统" />

      <Panel>
        <EmptyState
          description="日志功能开放后，可在此检索运行日志与操作记录。"
          icon={<ScrollText size={22} />}
          title="日志功能即将上线"
        />
      </Panel>
    </div>
  );
}
