import type { ReactNode } from "react";
import type { ParsedXhsNote, Run } from "@/lib/api/creation";
import type { usePiSession } from "./use-pi-session";

export type PiPanelHandle = {
  prefill: (prompt: string, generate?: boolean) => void;
  generate: () => void;
  send: (text: string) => void;
  focus: () => void;
  refreshFiles: () => void;
  refreshSession: () => Promise<void>;
};

export type Props = {
  draftId: string;
  revision: number;
  dirty?: boolean;
  currentNote?: { title: string; body: string; tags: string[] };
  currentCoverId?: string | null;
  currentImageIds?: string[];
  currentVideoId?: string | null;
  name: string | null;
  enabled: boolean;
  leftToggle?: ReactNode;
  headerActions?: ReactNode;
  onRename: () => void;
  onFillBrief: () => void;
  onOpenBrief?: () => void;
  briefMode?: "original" | "rewrite";
  briefOpen?: boolean;
  briefPinned?: boolean;
  onToggleBrief?: () => void;
  runs: Run[];
  onApply: (run: Run) => Promise<boolean> | void;
  onUndo?: (run: Run) => void;
  onInspectCandidate?: (runId: string) => void;
  onAdoptMedia?: (input: { imageIds?: string[]; coverId?: string; videoId?: string }) => Promise<boolean>;
  onResumeMedia?: (runId: string) => Promise<boolean>;
  onRefreshRuns: () => void;
  onSyncXhsReference?: (note: ParsedXhsNote) => void;
  syncedXhsNoteId?: string | null;
  onWorkspaceMutated?: () => void;
  onStatusChange?: (status: { busy: boolean; pendingUi: boolean; ready: boolean; reason?: string }) => void;
  /** 发送前把右栏正在编辑的内容同步到服务端，返回最新草稿版本。 */
  onSync?: () => Promise<number | null>;
  generateImagePrompt?: string;
  generateVideoPrompt?: string;
  handleRef?: React.RefObject<PiPanelHandle | null>;
};

export type SessionPanelProps = Props & { session: ReturnType<typeof usePiSession>; storageKey: string };
