import { Plus } from "lucide-react";
import type { FaqItem } from "@/lib/site/types";

/** 常见问题：用原生 details，不需要客户端脚本。问答在后台「常见问题」里维护 */
export function Faq({ items }: { items: FaqItem[] }) {
  if (!items.length) return null;
  return (
    <section className="grain scroll-mt-16 bg-sand-100" id="faq">
      <div className="mx-auto grid max-w-[1240px] gap-10 px-6 py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:py-32">
        <h2
          className="font-serif text-[32px] font-medium leading-tight tracking-[0.01em] ink-print sm:text-[46px]"
          data-reveal
        >
          常见问题
        </h2>
        <div className="border-b border-ink-900/15" data-reveal>
          {items.map((item, index) => (
            <details
              key={item.id}
              className="group border-t border-ink-900/15"
              open={index === 0}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 font-serif text-xl font-medium text-ink-900 [&::-webkit-details-marker]:hidden">
                {item.question}
                <Plus
                  className="shrink-0 text-ink-500 transition-transform duration-200 group-open:rotate-45"
                  size={20}
                />
              </summary>
              <p className="max-w-2xl whitespace-pre-line pb-6 text-[15px] leading-7 text-ink-500">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
