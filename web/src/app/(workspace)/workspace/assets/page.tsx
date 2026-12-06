"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PostDetail, PostImage } from "@/components/workspace/PostCard";
import { readSavedPosts, rewriteSourceKey, saveSavedPosts, type Post } from "@/lib/collections";

type MaterialSection = "titles" | "content" | "images" | "tags";
const sections: { id: MaterialSection; label: string }[] = [
  { id: "titles", label: "标题" },
  { id: "content", label: "正文" },
  { id: "images", label: "图片" },
  { id: "tags", label: "标签" },
];
const secondaryButton = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-400";

export default function Page() {
  const router = useRouter();
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [storageError, setStorageError] = useState("");
  const [section, setSection] = useState<MaterialSection>("titles");
  const [preview, setPreview] = useState<{ post: Post; imageIndex: number } | null>(null);

  useEffect(() => {
    try {
      // 浏览器存储需要在挂载后读取，避免服务端渲染时访问 localStorage。
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSavedPosts(readSavedPosts());
    } catch {
      setStorageError("读取收藏失败，请检查本地存储或收藏数据。");
    } finally {
      setIsLoaded(true);
    }
  }, []);

  // 从每条收藏中分别取出仍保留的素材。
  const titlePosts = savedPosts.filter(post => post.title.trim());
  const contentPosts = savedPosts.filter(post => post.content.trim());
  const images = savedPosts.flatMap(post =>
    (post.images ?? []).map((src, imageIndex) => ({ post, src, imageIndex }))
  );
  const tagPosts = savedPosts.filter(post => (post.tags ?? []).length > 0);
  const counts: Record<MaterialSection, number> = {
    titles: titlePosts.length,
    content: contentPosts.length,
    images: images.length,
    tags: tagPosts.length,
  };
  const emptyMessages: Record<MaterialSection, string> = {
    titles: "收藏的帖子中暂无标题素材。",
    content: "收藏的帖子中暂无正文素材，只有话题标签的帖子不会出现在这里。",
    images: "收藏的帖子中暂无图片素材。",
    tags: "暂无标签素材。",
  };

  function handleRewrite(content: string) {
    if (!content.trim()) return;
    try {
      sessionStorage.setItem(rewriteSourceKey, content);
    } catch {
      setStorageError("无法传递文案，请检查浏览器是否允许本地存储。");
      return;
    }
    router.push("/workspace/create?source=library");
  }

  function removeMaterial(post: Post, changes: Partial<Pick<Post, "title" | "content" | "images" | "tags">>) {
    const updatedPost = { ...post, ...changes };
    const hasMaterials = updatedPost.title.trim() || updatedPost.content.trim()
      || updatedPost.images?.length || updatedPost.tags?.length;
    const nextPosts = savedPosts.flatMap(item => {
      if (item !== post) return [item];
      return hasMaterials ? [updatedPost] : [];
    });

    try {
      saveSavedPosts(nextPosts);
      setSavedPosts(nextPosts);
      setStorageError("");
    } catch {
      setStorageError("删除素材失败，请重试。");
    }
  }

  function deleteButton(onDelete: () => void) {
    return <button type="button" className={secondaryButton}
      onClick={onDelete}>删除素材</button>;
  }

  return (
    <main className="mx-auto w-full max-w-[1240px] px-5 pb-16 pt-10">
      <h1 className="text-3xl font-bold text-slate-900">素材库</h1>
      <p className="mt-3 text-slate-500">
        标题、正文、图片和标签都是独立素材，可以单独删除。
      </p>

      <div role="group" aria-label="素材分区" className="mt-8 flex flex-wrap gap-2">
        {sections.map(item => (
          <button key={item.id} type="button" aria-pressed={section === item.id}
            onClick={() => setSection(item.id)}
            className={"rounded-xl px-5 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand-400 " +
              (section === item.id ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}>
            {item.label}{isLoaded ? "（" + counts[item.id] + "）" : ""}
          </button>
        ))}
      </div>

      {storageError && <p role="alert" className="mt-4 text-red-600">{storageError}</p>}

      {!isLoaded ? <p className="mt-8 text-slate-500">正在读取收藏……</p> : (
        <section aria-label={sections.find(item => item.id === section)!.label + "素材"}>
          <p aria-live="polite" className="mt-6 text-sm text-slate-500">
            {section === "titles" && "共 " + counts.titles + " 条标题素材"}
            {section === "content" && "共 " + counts.content + " 条正文素材，可带入 AI 创作进行仿写"}
            {section === "images" && "共 " + counts.images + " 张图片，点击图片可放大并浏览同一原帖的其他图片"}
          </p>
          {counts[section] === 0 ? (
            <p className="mt-8 text-slate-500">{emptyMessages[section]}</p>
          ) : (
            <div className="mt-6 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">

              {section === "titles" && titlePosts.map(post => (
                <article key={post.id} className="min-w-0 rounded-2xl border border-brand-200 bg-brand-50 p-5 shadow-sm">
                  <h2 className="whitespace-pre-wrap break-words text-lg font-semibold text-slate-900 [overflow-wrap:anywhere]">{post.title}</h2>
                  <p className="mt-4 truncate text-sm text-slate-500">作者：{post.author}</p>
                  <div className="mt-4">{deleteButton(() => removeMaterial(post, { title: "" }))}</div>
                </article>
              ))}

              {section === "content" && contentPosts.map(post => (
                <article key={post.id} className="min-w-0 rounded-2xl border border-brand-200 bg-brand-50 p-5 shadow-sm">
                  <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words leading-7 text-slate-700 [overflow-wrap:anywhere]">{post.content}</p>
                  <p className="mt-4 truncate text-sm text-slate-500">作者：{post.author}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" onClick={() => handleRewrite(post.content)}
                      className="rounded-xl bg-brand-600 px-3 py-2 text-sm text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-brand-400">用于仿写</button>
                    {deleteButton(() => removeMaterial(post, { content: "" }))}
                  </div>
                </article>
              ))}

              {section === "images" && images.map(({ post, src, imageIndex }) => (
                <article key={post.id + ":" + imageIndex} className="min-w-0 overflow-hidden rounded-2xl border border-brand-200 bg-brand-50 shadow-sm">
                  <button type="button" onClick={() => setPreview({ post, imageIndex })}
                    aria-label={"放大图片：" + post.title + "，第 " + (imageIndex + 1) + " 张"}
                    className="block aspect-[3/4] w-full overflow-hidden bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-400">
                    <PostImage src={src} alt={post.title + " · 图片 " + (imageIndex + 1)} cover />
                  </button>
                  <div className="p-4">
                    <h2 className="line-clamp-2 break-words text-sm text-slate-700">{post.title}</h2>
                    <p className="mt-2 text-sm text-slate-500">原帖图片 {imageIndex + 1} / {post.images!.length}</p>
                    <div className="mt-3">{deleteButton(() => removeMaterial(post, {
                      images: post.images?.filter((_, index) => index !== imageIndex),
                    }))}</div>
                  </div>
                </article>
              ))}
              {section === "tags" && tagPosts.map(post => (
                <article key={post.id} className="rounded-2xl border border-brand-200 bg-brand-50 p-5 shadow-sm">
                  <div className="flex flex-wrap gap-2">{(post.tags ?? []).map(tag => <span key={tag} className="rounded-full bg-brand-100 px-3 py-1 text-sm text-brand-700">#{tag.replace(/^#+/, "")}</span>)}</div>
                  <div className="mt-4">{deleteButton(() => removeMaterial(post, { tags: [] }))}</div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {preview && <PostDetail key={preview.post.id + ":" + preview.imageIndex} post={preview.post}
        initialImageIndex={preview.imageIndex} actions={null} onClose={() => setPreview(null)} />}
    </main>
  );
}
