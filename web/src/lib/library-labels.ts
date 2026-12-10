import type { MaterialKind } from "./api/materials";

export const materialLabels: Record<MaterialKind, string> = {
  post: "文案",
  title: "文案",
  body: "文案",
  selling_point: "文案",
  image: "图片",
  video: "视频",
};

const XHS_EMOJI_MAP: Record<string, string> = {
  "[笑哭R]": "😂", "[笑哭]": "😂", "[捂脸R]": "🤦", "[捂脸]": "🤦",
  "[赞R]": "👍", "[赞]": "👍", "[点赞R]": "👍", "[大赞R]": "👍",
  "[狗头R]": "🐶", "[doge]": "🐶", "[吃瓜R]": "🍉", "[吃瓜]": "🍉",
  "[哭惹R]": "😭", "[大哭R]": "😭", "[流泪R]": "😢", "[破防R]": "😭",
  "[派对R]": "🎉", "[偷笑R]": "🤭", "[捂嘴笑R]": "🤭", "[偷笑]": "🤭",
  "[大笑R]": "😄", "[哈哈R]": "😄", "[微笑R]": "🙂", "[微笑]": "🙂",
  "[开心R]": "😊", "[萌萌哒R]": "🥰", "[爱心R]": "❤️", "[心]": "❤️",
  "[火R]": "🔥", "[生气R]": "😠", "[惊恐R]": "😱", "[斜眼R]": "😒",
  "[汗颜R]": "😅", "[擦汗R]": "😅", "[石化R]": "🗿", "[扶额R]": "🤦",
  "[暗中观察R]": "👀", "[盯R]": "👀", "[害羞R]": "😳", "[害羞]": "😳",
  "[色色R]": "😍", "[飞吻R]": "😘", "[可怜R]": "🥺", "[喝奶茶R]": "🧋",
  "[棒R]": "👏", "[鼓掌R]": "👏", "[打卡R]": "✅", "[失望R]": "😞",
  "[叹气R]": "😮‍💨", "[抠鼻R]": "🤨", "[发呆R]": "😶", "[懵逼R]": "😵‍💫",
  "[嘘R]": "🤫", "[调皮R]": "😜", "[鬼脸R]": "😝", "[裂开R]": "🤯",
  "[得意R]": "😎", "[鄙视R]": "🙄", "[赞同R]": "👌", "[合十R]": "🙏",
  "[玫瑰R]": "🌹", "[烟花R]": "🎆", "[闪耀R]": "✨", "[星星R]": "⭐",
};

const XHS_EMOJI_RE = new RegExp(
  Object.keys(XHS_EMOJI_MAP).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
  "g",
);

export function cleanNoteText(text: string): string {
  return text
    .replace(/#[^#\r\n]+?\[[^\]]+\]#/g, "")
    .replace(XHS_EMOJI_RE, (token) => XHS_EMOJI_MAP[token] ?? token)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function topicSourceLabel(source: string) {
  if (source === "xhs_extension" || source === "xhs_link" || source === "xhs_search") return "小红书";
  if (source === "web_search") return "公开网页";
  if (source === "legacy_local") return "浏览器迁移";
  if (source === "json" || source === "import") return "批量导入";
  return "手动收录";
}
