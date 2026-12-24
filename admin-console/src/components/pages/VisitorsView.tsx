"use client";

import { Users } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "../ui";

/** 官网访客统计 */
export function VisitorsView() {
  return (
    <div className="space-y-6">
      <PageHeader title="官网访客统计" />

      <Panel>
        <EmptyState
          description="访客统计开放后，可在此查看访问量、访客来源与在线人数。"
          icon={<Users size={22} />}
          title="访客统计即将上线"
        />
      </Panel>
    </div>
  );
}
