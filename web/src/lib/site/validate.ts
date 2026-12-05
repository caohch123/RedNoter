import { DEFAULT_SITE_CONTENT } from "./defaults";
import {
  SITE_SECTIONS,
  type FaqItem,
  type LetterContent,
  type ProductShot,
  type ShowcaseNote,
  type SiteContent,
  type SiteSection,
  type TopicItem,
  type WallPost,
} from "./types";

/**
 * 官网内容的校验规则：后台表单、后台接口和首页读取共用一份。
 * 后端实现接口时也按这里的长度和格式限制校验。
 * 官网（web/）和后台（admin/）共用这个文件，这里不要引入任何 npm 包。
 */

export type Check<T> = { ok: true; value: T } | { ok: false; message: string };

/** 图片只能是内置示例图或后台上传的图，避免被填进外部链接或脚本地址 */
const IMAGE_PATH = /^\/(?:showcase\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp)|api\/uploads\/[a-f0-9]{32}\.(?:jpg|png|webp|gif))$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const LIMITS = {
  wall: 60,
  showcase: 60,
  products: 8,
  topics: 40,
  faqs: 20,
  paragraphs: 8,
  tags: 8,
} as const;

class Invalid extends Error {}

type Fields = Record<string, unknown>;

/** 按字符数（不是 UTF-16 长度）计算，一个汉字或一个表情都算一个字 */
export const charCount = (value: string) => [...value].length;

function text(value: unknown, label: string, max: number, { optional = false, multiline = false } = {}) {
  if (typeof value !== "string") throw new Invalid(`${label}格式不正确`);
  const v = multiline
    ? value.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
    : value.replace(/\s+/g, " ").trim();
  if (!v && !optional) throw new Invalid(`请填写${label}`);
  if (charCount(v) > max) throw new Invalid(`${label}最多 ${max} 个字`);
  return v;
}

function image(value: unknown, label: string, optional = false) {
  if (optional && (value === "" || value === undefined)) return "";
  if (typeof value !== "string" || !IMAGE_PATH.test(value)) throw new Invalid(`请上传${label}`);
  return value;
}

function id(value: unknown) {
  if (typeof value !== "string" || !ID.test(value)) throw new Invalid("数据格式不正确，请刷新页面后重试");
  return value;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (typeof value !== "string" || !options.includes(value as T)) throw new Invalid(`请选择${label}`);
  return value as T;
}

function record(value: unknown, label: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Invalid(`${label}格式不正确`);
  return value as Fields;
}

function list<T extends { id: string }>(value: unknown, label: string, max: number, item: (fields: Fields) => T): T[] {
  if (!Array.isArray(value)) throw new Invalid(`${label}格式不正确`);
  if (value.length > max) throw new Invalid(`${label}最多 ${max} 条`);
  const items = value.map((entry, index) => {
    try {
      return item(record(entry, label));
    } catch (error) {
      if (error instanceof Invalid) throw new Invalid(`第 ${index + 1} 条：${error.message}`);
      throw error;
    }
  });
  if (new Set(items.map((x) => x.id)).size !== items.length) throw new Invalid("有重复的条目，请刷新页面后重试");
  return items;
}

const wallPost = (v: Fields): WallPost => ({
  id: id(v.id),
  image: image(v.image, "封面图"),
  title: text(v.title, "标题", 40),
  topic: text(v.topic, "主题词", 12),
  author: text(v.author, "作者昵称", 20),
  // 头像可以不传，官网会用昵称的第一个字代替
  avatar: image(v.avatar, "作者头像", true),
  likes: text(v.likes, "点赞数", 10),
});

function tags(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Invalid("标签格式不正确");
  const cleaned = value.map((t) => text(typeof t === "string" ? t.replace(/^#+/, "") : t, "标签", 12)).filter(Boolean);
  if (cleaned.length > LIMITS.tags) throw new Invalid(`标签最多 ${LIMITS.tags} 个`);
  return [...new Set(cleaned)];
}

const showcaseNote = (v: Fields): ShowcaseNote => ({
  ...wallPost(v),
  category: text(v.category, "类目", 8),
  body: text(v.body, "正文", 1000, { multiline: true }),
  tags: tags(v.tags),
  mode: oneOf(v.mode, ["原创", "仿写"] as const, "创作方式"),
  ratio: oneOf(v.ratio, ["3/4", "4/5", "1/1"] as const, "封面比例"),
  sample: v.sample === true,
});

const product = (v: Fields): ProductShot => ({
  id: id(v.id),
  title: text(v.title, "标题", 12),
  description: text(v.description, "介绍", 120),
  image: image(v.image, "截图"),
});

const topic = (v: Fields): TopicItem => ({ id: id(v.id), label: text(v.label, "话题", 12) });

const faq = (v: Fields): FaqItem => ({
  id: id(v.id),
  question: text(v.question, "问题", 60),
  answer: text(v.answer, "回答", 400, { multiline: true }),
});

function letter(value: unknown): LetterContent {
  const v = record(value, "信");
  if (!Array.isArray(v.paragraphs)) throw new Invalid("正文格式不正确");
  const paragraphs = v.paragraphs.map((p) => text(p, "段落", 200)).filter(Boolean);
  if (!paragraphs.length) throw new Invalid("请填写信的正文");
  if (paragraphs.length > LIMITS.paragraphs) throw new Invalid(`正文最多 ${LIMITS.paragraphs} 段`);
  return {
    paragraphs,
    signature: text(v.signature, "落款", 20),
    dateline: text(v.dateline, "日期", 30, { optional: true }),
  };
}

const VALIDATORS: { [S in SiteSection]: (value: unknown) => SiteContent[S] } = {
  wall: (v) => list(v, "照片墙", LIMITS.wall, wallPost),
  showcase: (v) => list(v, "作品展示", LIMITS.showcase, showcaseNote),
  products: (v) => list(v, "产品展示", LIMITS.products, product),
  topics: (v) => list(v, "热门话题", LIMITS.topics, topic),
  faqs: (v) => list(v, "常见问题", LIMITS.faqs, faq),
  letter,
};

export function isSiteSection(value: string): value is SiteSection {
  return (SITE_SECTIONS as readonly string[]).includes(value);
}

/** 校验一个板块，返回清洗后的值（去掉首尾空格、多余空行等）或第一条错误 */
export function validateSection<S extends SiteSection>(section: S, value: unknown): Check<SiteContent[S]> {
  try {
    return { ok: true, value: VALIDATORS[section](value) };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, message: error.message };
    throw error;
  }
}

/** 读取到的内容逐个板块校验，坏掉或缺失的板块用默认值顶上，保证首页总能渲染 */
export function normalizeSiteContent(raw: unknown): SiteContent {
  const source = typeof raw === "object" && raw !== null ? (raw as Partial<Record<SiteSection, unknown>>) : {};
  const pick = <S extends SiteSection>(section: S): SiteContent[S] => {
    if (source[section] === undefined) return DEFAULT_SITE_CONTENT[section];
    const checked = validateSection(section, source[section]);
    return checked.ok ? checked.value : DEFAULT_SITE_CONTENT[section];
  };
  return {
    wall: pick("wall"),
    showcase: pick("showcase"),
    products: pick("products"),
    topics: pick("topics"),
    faqs: pick("faqs"),
    letter: pick("letter"),
  };
}
