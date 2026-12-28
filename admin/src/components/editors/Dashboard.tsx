"use client";

import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";
import type { SiteContent } from "@site/types";
import { LIMITS } from "@site/validate";
import { Img } from "@/components/Img";
import { useAdmin } from "../AdminContext";
import { CONTENT_NAV } from "../AdminShell";
import { btn, PageHeader, Panel, PanelHead, Pill, SkeletonRow } from "../ui";

function summary(href: string, c: SiteContent): string {
  switch (href) {
    case "/wall":
      return `${c.wall.length} / ${LIMITS.wall}`;
    case "/topics":
      return `${c.topics.length} / ${LIMITS.topics}`;
    case "/products":
      return c.products.length ? `${c.products.length} / ${LIMITS.products}` : `0 / ${LIMITS.products}`;
    case "/showcase":
      return `${c.showcase.length} / ${LIMITS.showcase}`;
    case "/letter":
      return `${c.letter.paragraphs.length} / ${LIMITS.paragraphs}`;
    case "/faq":
      return `${c.faqs.length} / ${LIMITS.faqs}`;
    default:
      return "";
  }
}

function sectionPreview(href: string, c: SiteContent) {
  switch (href) {
    case "/wall":
      return c.wall.length > 0 ? (
        <div className="flex items-center gap-1">
          {c.wall.slice(0, 4).map((w) => (
            <span key={w.id} className="relative h-8 w-6 overflow-hidden rounded-[3px] border border-g-divider bg-g-hover">
              <Img alt={w.title} src={w.image} />
            </span>
          ))}
        </div>
      ) : (
        <span className="text-xs text-g-muted">暂无内容</span>
      );
    case "/topics":
      return (
        <span className="block max-w-[260px] truncate text-xs text-g-secondary">
          {c.topics.slice(0, 4).map((t) => `#${t.label}`).join("  ") || "暂无内容"}
        </span>
      );
    case "/products":
      return c.products.length > 0 ? (
        <div className="flex items-center gap-1">
          {c.products.slice(0, 3).map((p) => (
            <span key={p.id} className="relative h-8 w-12 overflow-hidden rounded-[3px] border border-g-divider bg-g-hover">
              <Img alt={p.title} src={p.image} />
            </span>
          ))}
        </div>
      ) : (
        <span className="text-xs text-g-muted">未上传</span>
      );
    case "/showcase":
      return c.showcase.length > 0 ? (
        <div className="flex items-center gap-1">
          {c.showcase.slice(0, 4).map((s) => (
            <span key={s.id} className="relative h-8 w-6 overflow-hidden rounded-[3px] border border-g-divider bg-g-hover">
              <Img alt={s.title} src={s.image} />
            </span>
          ))}
        </div>
      ) : (
        <span className="text-xs text-g-muted">暂无内容</span>
      );
    case "/letter":
      return (
        <span className="block max-w-[260px] truncate text-xs text-g-secondary">
          {c.letter.paragraphs[0] || "暂未填写正文"}
        </span>
      );
    case "/faq":
      return (
        <span className="block max-w-[260px] truncate text-xs text-g-secondary">
          {c.faqs[0] ? c.faqs[0].question : "暂未配置问答"}
        </span>
      );
    default:
      return null;
  }
}

function suggestions(content: SiteContent) {
  const tasks = [];
  if (content.wall.length < 14) {
    tasks.push({ href: "/wall", name: "首屏照片墙", hint: `当前 ${content.wall.length} 张，建议再补充 ${14 - content.wall.length} 张。`, action: "补充图片" });
  }
  if (content.products.length === 0) {
    tasks.push({ href: "/products", name: "产品展示", hint: "官网已隐藏此板块。如需展示工作台，上传产品截图即可。", action: "上传截图" });
  }
  for (const item of CONTENT_NAV) {
    const list = content[item.badgeKey];
    if (Array.isArray(list) && list.length === 0 && !tasks.some((task) => task.href === item.href)) {
      tasks.push({ href: item.href, name: item.label, hint: "板块暂无内容，可按需补充。", action: "添加内容" });
    }
  }
  return tasks;
}

export function Dashboard() {
  const { content, contentError, reloadContent } = useAdmin();
  const tasks = content ? suggestions(content) : [];

  return (
    <div className="space-y-5">
      <PageHeader
        description="按官网展示顺序管理 6 个板块。保存或调整顺序后，内容将同步至官网。"
        title="内容工作台"
      />
      {!content ? (
        <Panel>
          {contentError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 p-5 text-sm text-g-err">
              {contentError}<button type="button" className={btn.outline} onClick={reloadContent}>重试</button>
            </div>
          ) : <SkeletonRow count={5} />}
        </Panel>
      ) : (
        <>
          <Panel>
            {tasks.length > 0 ? (
              <>
                <h2 className="bg-g-primary-soft px-5 py-4 text-lg font-semibold text-g-primary-text">{tasks.length} 项内容建议</h2>
                <ul className="divide-y divide-g-divider">
                  {tasks.map((task) => (
                    <li key={task.href} className="flex items-center gap-3 px-4 py-4 sm:px-5">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold">{task.name}</h3>
                        <p className="mt-1 text-sm text-g-secondary">{task.hint}</p>
                      </div>
                      <Link className={btn.tonal} href={task.href}>{task.action}</Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="flex items-center gap-2 px-5 py-4 text-sm text-g-ok"><CheckCircle2 size={18} />各板块已有内容，照片墙已达到建议数量。</p>
            )}
          </Panel>
          <Panel>
            <PanelHead title="官网内容板块" subtitle="条目数显示当前数量和板块上限" />
            <ul className="divide-y divide-g-divider">
              {CONTENT_NAV.map(({ href, label, desc, icon: Icon }) => (
                <li key={href}>
                  <Link href={href} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 px-4 py-4 hover:bg-g-bg md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_84px_52px] md:px-5">
                    <div className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <Icon size={17} className="text-g-secondary" />{label}
                        {href === "/products" && content.products.length === 0 && <Pill tone="neutral">已隐藏</Pill>}
                      </span>
                      <p className="mt-1 hidden text-xs text-g-secondary sm:block">{desc}</p>
                    </div>
                    <div className="col-span-3 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">{sectionPreview(href, content)}</div>
                    <span className="text-sm text-g-secondary tabular-nums">{summary(href, content)}</span>
                    <span className="flex items-center justify-end text-sm font-medium text-g-primary-text">管理<ChevronRight size={15} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}
