import type { CSSProperties } from "react";
import { StarMark } from "@/components/marketing/ui/Logo";
import type { TopicItem } from "@/lib/site/types";

/** 话题太少时一行铺不满，重复几遍再滚动 */
function fill(items: string[], min = 8) {
  if (!items.length) return items;
  const out = [...items];
  while (out.length < min) out.push(...items);
  return out;
}

function Row({
  items,
  reverse,
  duration,
  className,
}: {
  items: string[];
  reverse?: boolean;
  duration: string;
  className: string;
}) {
  // 内容重复两遍，平移 -50% 后无缝衔接
  const doubled = [...items, ...items];
  return (
    <div className="flex overflow-hidden">
      <ul
        className={`marquee flex shrink-0 items-center ${reverse ? "marquee-reverse" : ""}`}
        style={{ "--marquee-duration": duration } as CSSProperties}
      >
        {doubled.map((topic, i) => (
          <li
            key={`${topic}-${i}`}
            aria-hidden={i >= items.length ? true : undefined}
            className={`flex shrink-0 items-center gap-7 pr-7 ${className}`}
          >
            {topic}
            <StarMark className="text-brand-400/70" size={9} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 首屏下方的话题带：像杂志版面上的一行字，一行衬线、一行手写，反向缓慢流动。
 * 鼠标悬停时暂停。话题在后台「热门话题」里维护：前一半在第一行，后一半在第二行。
 */
export function TopicMarquee({ topics }: { topics: TopicItem[] }) {
  if (!topics.length) return null;
  const labels = topics.map((t) => t.label);
  const half = Math.ceil(labels.length / 2);
  const rowA = fill(labels.slice(0, half));
  const rowB = fill(labels.slice(half));
  return (
    <section aria-label="热门话题" className="marquee-host border-y border-ink-900/10 py-10">
      <div className="space-y-4 [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]">
        <Row className="font-serif text-[26px] text-ink-700" duration="70s" items={rowA} />
        {rowB.length > 0 && <Row className="font-hand text-xl text-ink-400" duration="80s" items={rowB} reverse />}
      </div>
      <p className="mt-6 text-center text-xs tracking-[0.2em] text-ink-400">这些话题，摘星都能帮你写</p>
    </section>
  );
}
