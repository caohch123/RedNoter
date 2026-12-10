"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { FadeImage as Image } from "@/components/marketing/ui/FadeImage";
import type { ProductShot } from "@/lib/site/types";

/**
 * 工作台一览：用真实的产品截图展示工作台长什么样。
 * 截图在后台「产品展示」里上传，一张对应一个模块；多于一张时上方出现切换按钮。没有截图时首页不渲染这一块。
 */
export function Workbench({ shots }: { shots: ProductShot[] }) {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.min(active, shots.length - 1);
  const shot = shots[index];

  // 左右方向键在切换按钮之间移动（标准的 tab 键盘操作）
  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (index + (e.key === "ArrowRight" ? 1 : -1) + shots.length) % shots.length;
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <section className="grain scroll-mt-16 bg-paper" id="workbench">
      <div className="mx-auto max-w-[1240px] px-6 py-24 lg:py-32">
        <div className="mx-auto max-w-2xl text-center" data-reveal>
          <p className="font-hand text-lg text-ink-500">工作台一览</p>
          <h2 className="mt-4 font-serif text-[32px] font-medium leading-tight tracking-[0.01em] ink-print sm:text-[46px]">
            看看工作台长什么样
          </h2>
          <p className="mt-4 text-lg leading-8 text-ink-500">从找选题到发布，都在同一个工作台里完成。</p>
        </div>

        {shots.length > 1 && (
          <div
            aria-label="工作台模块"
            className="no-scrollbar -mx-6 mt-10 flex gap-2 overflow-x-auto px-6 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0"
            data-reveal
            role="tablist"
          >
            {shots.map((s, i) => (
              <button
                key={s.id}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                aria-controls="workbench-panel"
                aria-selected={i === index}
                className={`shrink-0 rounded-full px-4 py-2 text-sm transition ${
                  i === index
                    ? "bg-ink-900 text-paper shadow-card"
                    : "bg-white text-ink-500 ring-1 ring-ink-900/10 hover:text-ink-900 hover:ring-ink-900/20"
                }`}
                id={`workbench-tab-${s.id}`}
                onClick={() => setActive(i)}
                onKeyDown={onKey}
                role="tab"
                tabIndex={i === index ? 0 : -1}
                type="button"
              >
                {s.title}
              </button>
            ))}
          </div>
        )}

        <figure
          aria-labelledby={shots.length > 1 ? `workbench-tab-${shot.id}` : undefined}
          className="mx-auto mt-8 max-w-[1080px]"
          data-reveal
          id="workbench-panel"
          role={shots.length > 1 ? "tabpanel" : undefined}
        >
          {/* 一个浏览器窗口：顶栏三个圆点 + 当前模块名，下面是截图 */}
          <div className="overflow-hidden rounded-2xl bg-white shadow-float ring-1 ring-ink-900/10">
            <div className="flex items-center gap-1.5 border-b border-ink-900/[0.06] bg-sand-100/80 px-4 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
              <span className="ml-3 min-w-0 flex-1 truncate text-center text-xs text-ink-400 sm:ml-0 sm:pr-12">
                摘星 · {shot.title}
              </span>
            </div>
            <div className="relative aspect-[16/10] bg-paper">
              {/*
                所有截图叠在一起，切换时淡入淡出，不会因为加载而跳动。
                截图完整显示不裁切：比例不是 16:10 时，多出来的地方露出米白底色。
              */}
              {shots.map((s, i) => (
                <div
                  key={s.id}
                  aria-hidden={i !== index}
                  className={`absolute inset-0 transition-opacity duration-500 ${i === index ? "opacity-100" : "opacity-0"}`}
                >
                  <Image
                    alt={`摘星工作台：${s.title}`}
                    className="object-contain object-top"
                    fill
                    sizes="(min-width: 1128px) 1080px, 100vw"
                    src={s.image}
                  />
                </div>
              ))}
            </div>
          </div>
          <figcaption className="mx-auto mt-5 max-w-2xl text-center text-[15px] leading-7 text-ink-500">
            {shot.description}
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
