/**
 * 官网内容的数据结构（前后端契约）。
 * 后台按「板块」整块保存，官网首页读取全部板块；后端照着这里实现即可，接口说明见 web/README.md。
 * 官网（web/）和后台（admin/）共用这个文件，这里不要引入任何 npm 包。
 */

/** 首屏照片墙（轮播图）里的一篇笔记 */
export type WallPost = {
  id: string;
  /** 封面图地址：/showcase/*.jpg（内置示例）或 /api/uploads/*（后台上传） */
  image: string;
  title: string;
  /** 主题词，用来生成「换个写法」的标题 */
  topic: string;
  author: string;
  /** 作者头像，规则同 image；可以为空字符串，官网会显示昵称的第一个字 */
  avatar: string;
  /** 点赞数，按展示文字保存，如 "1.2w"、"8,406" */
  likes: string;
};

/** 「作品展示」瀑布流里的一篇笔记 */
export type ShowcaseNote = WallPost & {
  /** 类目，官网按它生成筛选按钮 */
  category: string;
  body: string;
  tags: string[];
  mode: "原创" | "仿写";
  /** 封面比例 */
  ratio: "3/4" | "4/5" | "1/1";
  /** true 表示团队编写的示例，页面上会注明「示例作品」 */
  sample: boolean;
};

/** 「工作台一览」里的一张产品截图，展示工作台本身长什么样 */
export type ProductShot = {
  id: string;
  /** 截图对应的模块，也是切换按钮上的字，如「AI 创作」 */
  title: string;
  /** 一两句介绍：这个界面能做什么 */
  description: string;
  /** 截图地址：/api/uploads/*（后台上传）；建议 16:10 的横图 */
  image: string;
};

/** 首屏下方滚动的热门话题 */
export type TopicItem = {
  id: string;
  label: string;
};

/** 常见问题 */
export type FaqItem = {
  id: string;
  question: string;
  answer: string;
};

/** 「写给你的一封信」 */
export type LetterContent = {
  /** 每一段正文 */
  paragraphs: string[];
  /** 落款 */
  signature: string;
  /** 落款下面的一行小字，如「写于 2026 年冬」 */
  dateline: string;
};

/** 官网首页的全部可配置内容 */
export type SiteContent = {
  wall: WallPost[];
  showcase: ShowcaseNote[];
  products: ProductShot[];
  topics: TopicItem[];
  faqs: FaqItem[];
  letter: LetterContent;
};

export type SiteSection = keyof SiteContent;

export const SITE_SECTIONS = ["wall", "showcase", "products", "topics", "faqs", "letter"] as const satisfies readonly SiteSection[];

/** 后台上传图片接口的返回值 */
export type UploadResult = {
  url: string;
  size: number;
};

/** 官网内容的缓存标签：后台保存后按这个标签刷新首页 */
export const SITE_CONTENT_TAG = "site-content";
