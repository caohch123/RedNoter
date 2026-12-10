import { settleRunCredits } from "./credits.js";
import type { Prisma, Run } from "@prisma/client";
import { db } from "./config.js";

export function isPiCandidate(run: Pick<Run, "input">) {
  return (run.input as { piStage?: boolean } | null)?.piStage === true;
}

export async function failRun(run: Pick<Run, "id">, error: string, failureDetail?: Prisma.InputJsonValue) {
  await db.$transaction(async (tx) => {
    const failed = await tx.run.updateMany({
      where: { id: run.id, status: { in: ["queued", "running", "submitting"] } },
      data: { status: "failed", error, failureDetail },
    });
    if (failed.count) await settleRunCredits(tx, run.id, false);
  });
}
