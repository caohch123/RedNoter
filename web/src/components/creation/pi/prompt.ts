import type { PiPrompt, PiRequestStatus } from "@/lib/api/pi";

export type PiActiveRequest = { requestId: string; status: PiRequestStatus; error?: string };

export function preparePrompt(
  input: Omit<PiPrompt, "requestId">,
  original?: PiPrompt,
): PiPrompt {
  if (original) return original;
  return { ...input, requestId: crypto.randomUUID() };
}

export function isSettled(status: PiRequestStatus) {
  return status === "succeeded" || status === "failed" || status === "cancelled"
    || status === "rejected" || status === "done";
}

// A request event may reach the UI before its HTTP acknowledgement.
export function acknowledgePrompt(
  previous: { activeRequest: PiActiveRequest | null; streaming: { text: string; thinking: string } | null },
  prompt: PiPrompt,
  reply: { status?: PiRequestStatus; error?: string; duplicate?: boolean },
) {
  const { activeRequest, streaming } = previous;
  const same = activeRequest?.requestId === prompt.requestId;
  if (same && isSettled(activeRequest.status)) return { activeRequest, streaming };
  if (!same && reply.duplicate && activeRequest && !isSettled(activeRequest.status)) {
    return { activeRequest, streaming };
  }
  const status = reply.status ?? (same ? activeRequest.status : "running");
  return {
    activeRequest: { requestId: prompt.requestId, status, error: reply.error },
    streaming: prompt.mode !== "send" ? streaming
      : isSettled(status) ? null : streaming ?? { text: "", thinking: "" },
  };
}
