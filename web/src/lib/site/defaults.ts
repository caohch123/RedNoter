// 用相对路径而不是 @/：后台项目（admin/）也会引用这个文件
import { HERO_POSTS, SHOWCASE_NOTES } from "../marketing/showcase";
import type { ShowcaseNote, SiteContent, WallPost } from "./types";

/**
 * 官网内容的默认值：后台还没保存过某个板块时，首页就用这里的内容。
 * 后台保存后以保存的内容为准；在后台把某个板块恢复默认，就是把它改回这里的值。
 * 官网（web/）和后台（admin/）共用这个文件，这里不要引入任何 npm 包。
 */

const toWallPost = ({ id, image, title, topic, author, avatar, likes }: ShowcaseNote): WallPost => ({
  id,
  image,
  title,
  topic,
  author,
  avatar,
  likes,
});

const TOPICS = [
  "通勤穿搭", "一人食", "租房改造", "早八妆容", "城市漫游", "读书笔记", "露营装备", "健身打卡",
  "换季护肤", "宠物日常", "手帐拼贴", "咖啡探店", "考研日常", "周末烘焙", "平价好物", "旅行攻略",
  "桌面改造", "带饭便当", "小个子穿搭", "阳台花园",
];

export const DEFAULT_SITE_CONTENT: SiteContent = {
  // 照片墙默认是 16 篇首屏笔记加上作品展示里的 12 篇，正好铺满七列
  wall: [...HERO_POSTS, ...SHOWCASE_NOTES.map(toWallPost)],
  showcase: SHOWCASE_NOTES,
  // 产品截图要在后台上传；还没有截图时官网不显示「工作台一览」
  products: [],
  topics: TOPICS.map((label, i) => ({ id: `t${i + 1}`, label })),
  faqs: [
    {
      id: "q1",
      question: "摘星是什么？",
      answer:
        "摘星是一个面向小红书创作者的 AI 内容创作工作台。它把话题追踪、素材整理、AI 写作和发布进度管理放在同一个地方，帮你把灵感写成一篇能发布的笔记。",
    },
    {
      id: "q2",
      question: "原创模式和仿写模式有什么区别？",
      answer:
        "原创模式由你填写类目、核心卖点、目标人群和语气风格，AI 直接生成初稿；仿写模式会先拆解一篇参考笔记的开头、正文节奏和标签策略，再换成你的主题来写。",
    },
    {
      id: "q3",
      question: "素材库能存哪些内容？",
      answer: "图片、视频、文案、标题和标签五类素材。追踪话题时看中的内容可以单独收藏，并按话题或自定义文件夹分组，写作时一键带入。",
    },
    {
      id: "q4",
      question: "注册需要手机号或验证码吗？",
      answer: "不需要。注册只要一个用户名和密码，完成后直接进入创作工作区。",
    },
    {
      id: "q5",
      question: "生成的笔记可以直接发布吗？",
      answer: "可以先存为草稿，定稿后进入待发布，在发布管理里跟踪状态。发布前请自行核对内容的真实性，并遵守平台规范。",
    },
  ],
  letter: {
    paragraphs: [
      "你好呀，",
      "我们也常常对着空白的编辑框发呆：想写的很多，第一句却怎么也写不出来。",
      "所以做了摘星。找选题、存素材、写初稿这些琐事交给它，你只管说你想说的话。",
      "从今晚这一篇开始吧，我们陪你一起写。",
    ],
    signature: "摘星小组",
    dateline: "写于 2026 年冬",
  },
};
