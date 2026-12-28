import { PageHeader } from "../ui";
import { CreditAccounts } from "./CreditAccounts";

export function BillingManager() {
  return (
    <div className="space-y-5">
      <PageHeader title="计费管理" description="查看积分记录，发放或扣回积分前核对账号及调整后的可用余额。" />
      <CreditAccounts />
    </div>
  );
}
