"use client";

import {
  readCategories,
  matchesCategory,
  type Category,
} from "@/lib/categories";
import {
  readSavedPosts,
  saveSavedPosts,
  type Post,
} from "@/lib/collections";
import { useEffect, useRef, useState } from "react";
import { PostCard } from "@/components/workspace/PostCard";
import { ManualPostImport } from "@/components/workspace/ManualPostImport";
import { MediaCleanup } from "@/components/workspace/MediaCleanup";
import { PostCollector } from "@/components/workspace/PostCollector";
import { readImportedPosts, removeImportedPosts } from "@/lib/imported-posts";
import { CategoryManager } from "@/components/workspace/CategoryManager";



export default function Page() {
const [importedPosts, setImportedPosts] = useState<Post[]>([]);
const [importsLoaded, setImportsLoaded] = useState(false);
const [autoCollectorOpen, setAutoCollectorOpen] = useState(false);
const [importError, setImportError] = useState("");
useEffect(() => {
  try {
    // 浏览器存储需要在挂载后读取，避免服务端渲染时访问 localStorage。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setImportedPosts(readImportedPosts());
    setImportsLoaded(true);
  } catch {
    setImportError("读取帖子失败，请检查浏览器存储中的帖子数据。");
  }
}, []);
const allPosts = importedPosts;
const [savedPosts, setSavedPosts] = useState<Post[]>([]);
const [collecting, setCollecting] = useState<Post | null>(null);
const [postsToDelete, setPostsToDelete] = useState<Post[]>([]);
const [batchDeleting, setBatchDeleting] = useState(false);
const [selectedPostIds, setSelectedPostIds] = useState<Set<string>>(() => new Set());
const deleteDialog = useRef<HTMLDialogElement>(null);
const [collectParts, setCollectParts] = useState({ title: true, content: true, images: true, tags: true });
const [selectedImages, setSelectedImages] = useState<string[]>([]);

// 从完整帖子中提取 ID，供原来的按钮判断收藏状态。
const savedIds = savedPosts.map((post) => post.id);
const [isLoaded, setIsLoaded] = useState(false);
const [storageError, setStorageError] = useState("");
const [categories, setCategories] = useState<Category[]>([]);
const [selectedCategoryId, setSelectedCategoryId] =
  useState<string | null>(null);

const [categoriesLoaded, setCategoriesLoaded] = useState(false);
const [categoryError, setCategoryError] = useState("");

useEffect(() => {
  try {
    // 浏览器存储需要在挂载后读取，避免服务端渲染时访问 localStorage。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCategories(readCategories());
  } catch {
    setCategoryError("读取分类失败，请检查本地分类数据。");
  } finally {
    setCategoriesLoaded(true);
  }
}, []);

// 页面加载后，读取之前保存的收藏。
useEffect(() => {
  try {
    // 浏览器存储需要在挂载后读取，避免服务端渲染时访问 localStorage。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSavedPosts(readSavedPosts());
    setIsLoaded(true);
  } catch {
    setStorageError("读取收藏失败，请检查本地存储或收藏数据。");
  }
}, []);

function openCollector(post: Post) {
  setCollecting(post);
  setCollectParts({ title: true, content: true, images: (post.images?.length ?? 0) > 0, tags: (post.tags?.length ?? 0) > 0 });
  setSelectedImages(post.images ?? []);
}

function saveSelectedMaterial() {
  if (!collecting || !isLoaded) return;
  const material: Post = { ...collecting,
    id: `${collecting.id}:material:${Date.now()}`,
    title: collectParts.title ? collecting.title : "",
    content: collectParts.content ? collecting.content : "",
    tags: collectParts.tags ? collecting.tags : [],
    images: collectParts.images ? selectedImages : [],
  };
  try {
    saveSavedPosts([...savedPosts, material]);
    setSavedPosts([...savedPosts, material]);
    setCollecting(null);
    setStorageError("");
  } catch { setStorageError("保存素材失败，请重试。"); }
}

function openDeleteDialog(posts: Post[]) {
  if (!posts.length) return;
  setPostsToDelete(posts);
  deleteDialog.current?.showModal();
}

function closeDeleteDialog() {
  deleteDialog.current?.close();
  setPostsToDelete([]);
}

function confirmDelete() {
  if (!postsToDelete.length) return;
  const ids = new Set(postsToDelete.map(post => post.id));
  closeDeleteDialog();
  try {
    const currentSavedPosts = isLoaded ? readSavedPosts() : savedPosts;
    const nextPosts = removeImportedPosts(ids);
    setImportedPosts(nextPosts);
    const nextSavedPosts = currentSavedPosts.filter(post => !ids.has(post.id));
    if (nextSavedPosts.length !== currentSavedPosts.length) saveSavedPosts(nextSavedPosts);
    setSavedPosts(nextSavedPosts);
    setBatchDeleting(false);
    setSelectedPostIds(new Set());
    setStorageError("");
  } catch {
    setStorageError("删除操作未全部完成，请检查帖子和素材库。");
  }
}

function selectCategory(id: string | null) {
  if (id === selectedCategoryId) return;
  setSelectedCategoryId(id);
  setSelectedPostIds(new Set());
}

function toggleBatchDeletion() {
  setBatchDeleting(open => !open);
  setSelectedPostIds(new Set());
}

function selectPost(id: string, checked: boolean) {
  setSelectedPostIds(current => {
    const next = new Set(current);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  });
}
const selectedCategory = categories.find(
  (category) => category.id === selectedCategoryId
);

const visiblePosts = selectedCategoryId === null
  ? allPosts
  : selectedCategory
  ? allPosts.filter((post) => matchesCategory(post, selectedCategory))
  : [];
const selectedPosts = visiblePosts.filter(post => selectedPostIds.has(post.id));
const allVisibleSelected = visiblePosts.length > 0 && selectedPosts.length === visiblePosts.length;

  return (
    <main className="mx-auto w-full max-w-[1240px] px-5 pb-16 pt-10">
      <h1 className="text-3xl font-bold text-slate-900">话题追踪</h1>

      <p className="mt-3 text-slate-500">
        发现感兴趣的帖子，收集创作灵感。
      </p>{categoryError && (
  <p role="alert" className="mt-4 text-red-600">
    {categoryError}
  </p>
)}

{!categoriesLoaded ? (
  <p className="mt-6 text-slate-500">正在读取分类……</p>
) : (
  <div
    role="group"
    aria-label="按分类筛选帖子"
    className="mt-6 flex flex-wrap gap-2"
  >
    <button
      type="button"
      aria-pressed={selectedCategoryId === null}
      onClick={() => selectCategory(null)}
      className={`rounded-xl px-4 py-2 text-sm ${
        selectedCategoryId === null
          ? "bg-brand-600 text-white"
          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
      }`}
    >
      全部
    </button>

    {categories.map((category) => (
      <button
        key={category.id}
        type="button"
        aria-pressed={selectedCategoryId === category.id}
        onClick={() => selectCategory(category.id)}
        className={`rounded-xl px-4 py-2 text-sm ${
          selectedCategoryId === category.id
            ? "bg-brand-600 text-white"
            : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
        }`}
      >
        {category.name}
      </button>
    ))}
  </div>
)}

{importError && <p role="alert" className="mt-4 text-red-600">{importError}</p>}
<ManualPostImport disabled={!importsLoaded} onImported={setImportedPosts} />
<MediaCleanup posts={importsLoaded ? importedPosts : null} />
<CategoryManager
  categories={categories}
  adjacentAction={
    <button type="button" disabled={!importsLoaded || (!batchDeleting && visiblePosts.length === 0)}
      aria-expanded={batchDeleting} aria-controls="batch-delete-controls" onClick={toggleBatchDeletion}
      className="rounded-xl border border-red-200 bg-white px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50 sm:px-4">
      {batchDeleting ? "退出批量删除" : "批量删除"}
    </button>
  }
  toolbarAction={
    <button type="button" aria-expanded={autoCollectorOpen} aria-controls="auto-collector"
      onClick={() => setAutoCollectorOpen(open => !open)}
      className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">
      {autoCollectorOpen ? "收起自动采集" : "自动采集"}
    </button>
  }
  disabled={!categoriesLoaded || Boolean(categoryError)}
  onChange={(nextCategories, selectedId) => {
    setCategories(nextCategories);
    if (selectedId !== undefined) {
      selectCategory(selectedId);
    } else if (selectedCategoryId !== null && !nextCategories.some(category => category.id === selectedCategoryId)) {
      selectCategory(null);
    }
  }}
/>
<div id="auto-collector" hidden={!autoCollectorOpen}>
  <PostCollector disabled={!importsLoaded} onImported={setImportedPosts} />
</div>
<p className="mt-4 text-sm text-slate-500">
  当前分类：{selectedCategoryId === null ? "全部" : selectedCategory?.name ?? "分类不可用"} · 显示 {visiblePosts.length} / {allPosts.length} 篇帖子
</p>

{selectedCategory && (
  <p className="mt-2 text-sm text-slate-500">
    匹配关键词：{selectedCategory.keywords.join("、")}（任意命中；检查标题、正文和原帖话题标签，图片不参与匹配）
  </p>
)}

{visiblePosts.length === 0 && (
  <p className="mt-8 text-slate-500">
    {selectedCategoryId === null
      ? "暂无帖子，请使用插件获取帖子"
      : "暂无符合该分类关键词的帖子，可以切换到“全部”。"}
  </p>
)}

      {storageError && (
       <p role="alert" className="mt-4 text-red-600">
       {storageError}
       </p>
)}

      <div id="batch-delete-controls" hidden={!batchDeleting}>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3">
          <p role="status" className="text-sm text-slate-700">已选 {selectedPosts.length} 篇帖子</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={visiblePosts.length === 0}
              onClick={() => setSelectedPostIds(new Set(allVisibleSelected ? [] : visiblePosts.map(post => post.id)))}
              className="rounded-xl border border-brand-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-brand-100 disabled:opacity-50">
              {allVisibleSelected ? "取消全选" : "全选当前分类"}
            </button>
            <button type="button" disabled={selectedPosts.length === 0} onClick={() => openDeleteDialog(selectedPosts)}
              className="rounded-xl bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
              删除选中
            </button>
          </div>
        </div>
      </div>
      <div className="mt-8 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:grid-cols-3">
  {visiblePosts.map((post) => (
    <PostCard key={post.id} post={post}
      badge="帖子数据"
      selection={batchDeleting ? {
        checked: selectedPostIds.has(post.id),
        onChange: checked => selectPost(post.id, checked),
      } : undefined}
      actions={batchDeleting ? null : <div className="flex flex-col gap-2">
        <button type="button" disabled={!isLoaded} onClick={() => openCollector(post)}
          aria-pressed={savedIds.includes(post.id)}
          className="rounded-xl bg-brand-600 px-3 py-2 text-sm text-white hover:bg-brand-700 disabled:opacity-50">
          收藏到素材库
        </button>
        <button type="button" onClick={() => openDeleteDialog([post])}
          className="rounded-xl border border-red-200 px-3 py-2 text-sm text-red-600 hover:bg-red-50">
          删除帖子
        </button>
      </div>}
    />
  ))}
</div>
      <dialog
        ref={deleteDialog}
        role="alertdialog"
        aria-labelledby="delete-post-title"
        aria-describedby="delete-post-description"
        onCancel={(event) => {
          event.preventDefault();
          closeDeleteDialog();
        }}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl backdrop:bg-slate-900/50"
      >
        <h2 id="delete-post-title" className="text-xl font-bold">删除帖子？</h2>
        <p id="delete-post-description" className="mt-3 break-words text-sm leading-6 text-slate-600">
          {postsToDelete.length === 1
            ? `确定删除《${postsToDelete[0].title}》吗？`
            : `确定删除选中的 ${postsToDelete.length} 篇帖子吗？`}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={closeDeleteDialog}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={confirmDelete}
            className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            确认删除
          </button>
        </div>
      </dialog>
{collecting && <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/50 p-5">
  <div role="dialog" aria-modal="true" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
    <h2 className="text-xl font-bold">选择要收藏的素材</h2>
    <div className="mt-5 grid gap-3 text-sm">
      {([['title','标题'],['content','正文'],['tags','标签']] as const).map(([key,label]) => <label key={key} className="flex gap-2"><input type="checkbox" checked={collectParts[key]} onChange={e => setCollectParts({...collectParts, [key]: e.target.checked})}/>{label}</label>)}
      <label className="flex gap-2"><input type="checkbox" checked={collectParts.images} onChange={e => setCollectParts({...collectParts, images: e.target.checked})}/>图片</label>
    </div>
    {collectParts.images && <div className="mt-4 grid grid-cols-3 gap-2">{(collecting.images ?? []).map(src => <label key={src} className="relative"><img src={src} alt="" className="aspect-square w-full rounded object-cover"/><input type="checkbox" className="absolute left-1 top-1" checked={selectedImages.includes(src)} onChange={e => setSelectedImages(e.target.checked ? [...selectedImages,src] : selectedImages.filter(x=>x!==src))}/></label>)}</div>}
    <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setCollecting(null)} className="rounded-xl border px-4 py-2">取消</button><button type="button" onClick={saveSelectedMaterial} className="rounded-xl bg-brand-600 px-4 py-2 text-white">保存</button></div>
  </div>
</div>}
    </main>
  );
}
