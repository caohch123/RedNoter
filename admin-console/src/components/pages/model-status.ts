import { Eye, Film, Image, MessageSquare, Video } from "lucide-react";
import type { ModelCapability, ModelProfile } from "@/lib/api/types";

export const CAPABILITIES: ModelCapability[] = ["text", "vision", "cover", "textToVideo", "imageToVideo"];
export const CAPABILITY_META = {
  text: { label: "文字对话", icon: MessageSquare },
  vision: { label: "视觉理解", icon: Eye },
  cover: { label: "封面图", icon: Image },
  textToVideo: { label: "文生视频", icon: Video },
  imageToVideo: { label: "图生视频", icon: Film },
};

export const supportsTools = (kind: ModelCapability) => kind === "text" || kind === "vision";

export function modelStatus(kind: ModelCapability, profile?: ModelProfile) {
  if (!profile) return { label: "未配置", tone: "warn", rank: 1 } as const;
  if (!profile.hasCredential) return { label: "缺少密钥", tone: "off", rank: 0 } as const;
  if (supportsTools(kind)) {
    return profile.toolsVerified
      ? { label: "工具已验证", tone: "ok", rank: 3 } as const
      : { label: "可选验证", tone: "info", rank: 2 } as const;
  }
  return { label: "已配置", tone: "ok", rank: 3 } as const;
}
