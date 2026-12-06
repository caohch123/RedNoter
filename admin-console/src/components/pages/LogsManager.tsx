"use client";

import { ScrollText } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "../ui";

/** 日志系统：没有日志查询接口 */
export function LogsManager() {
  return (
    <div className="space-y-6">
      <PageHeader description="运行日志由服务端自己输出，没有对外的查询接口。" title="日志系统" />

      <Panel>
        <EmptyState
          description="创作服务和原项目都没有暴露日志查询端点，这里不接任何本地日志文件。需要排查时看服务进程的标准输出（npm run dev 的终端）。"
          icon={<ScrollText size={22} />}
          title="后端暂未提供日志查询接口"
        />
      </Panel>
    </div>
  );
}
