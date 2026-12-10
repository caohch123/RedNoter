import "@fontsource-variable/newsreader/opsz.css";
import "lxgw-wenkai-lite-webfont/lxgwwenkailite-regular.css";
import { Faq } from "@/components/marketing/Faq";
import { Hero } from "@/components/marketing/Hero";
import { Letter } from "@/components/marketing/Letter";
import { NoteJourney } from "@/components/marketing/NoteJourney";
import { SiteFooter } from "@/components/marketing/SiteFooter";
import { Showcase } from "@/components/marketing/Showcase";
import { SiteHeader } from "@/components/marketing/SiteHeader";
import { TitleLab } from "@/components/marketing/TitleLab";
import { TopicMarquee } from "@/components/marketing/TopicMarquee";
import { TryDemo } from "@/components/marketing/TryDemo";
import { Workbench } from "@/components/marketing/Workbench";
import { ScrollReveal } from "@/components/marketing/ui/ScrollReveal";
import { getSiteContent } from "@/lib/site/content";
import { SiteVisit } from "@/components/marketing/SiteVisit";

/**
 * 官网首页：只负责介绍产品和引导登录，核心功能都在 /workspace 里。
 * 照片墙、话题、产品截图、作品、信和问答来自后台（admin/ 项目，独立端口），保存后立即刷新。
 */
export default async function HomePage() {
  const content = await getSiteContent();
  return (
    <div className="officialSite grain flex min-h-screen flex-col bg-paper">
      <SiteVisit />
      <SiteHeader />
      <main className="flex-1">
        <Hero posts={content.wall} />
        <TopicMarquee topics={content.topics} />
        <NoteJourney />
        {content.products.length > 0 && <Workbench shots={content.products} />}
        <TryDemo />
        {content.showcase.length > 0 && <Showcase notes={content.showcase} />}
        <Letter letter={content.letter} />
        <Faq items={content.faqs} />
        <TitleLab />
      </main>
      <SiteFooter />
      <ScrollReveal />
    </div>
  );
}
