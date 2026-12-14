"use client";

import { FolderPlus, Link2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { changeFilters, Pagination, PAGE_SIZE } from "@/components/workspace/editorial/Pagination";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  EditorialAlert,
  EditorialButton,
  EditorialDropdown,
  EditorialEmptyState,
  EditorialInput,
  EditorialModal,
  EditorialPageHeader,
  EditorialSelect,
  EditorialTextarea,
  EditorialToastViewport,
  NoteDetailModal,
  useEditorialToast,
} from "@/components/workspace/editorial";
import {
  formTags,
  formText,
  LibraryCard,
  libraryDate,
  LibraryDialog,
  libraryError,
  LibraryLayout,
  LibraryLink,
  LibrarySearch,
  libraryStyles as styles,
  useLibraryList,
} from "@/components/workspace/editorial/LibraryWorkspace";
import { ExtensionCapture, ExtensionGuide, ExtensionGuideButton } from "@/components/workspace/editorial/ExtensionCapture";
import { creation } from "@/lib/api/creation";
import { materialsApi, type MaterialFolder } from "@/lib/api/materials";
import { topicsApi, type TopicCategory, type TopicItem, type TopicSort } from "@/lib/api/topics";
import { cleanNoteText, topicSourceLabel } from "@/lib/library-labels";

type Dialog =
  | { type: "category"; category?: TopicCategory }
  | { type: "extension" }
  | { type: "importLink" }
  | { type: "edit"; item: TopicItem }
  | { type: "save"; item: TopicItem }
  | { type: "remove"; title: string; description: string; run: () => Promise<void> };

const sortOptions = [
  { value: "latest", label: "最新收录" },
  { value: "heat", label: "综合热度" },
  { value: "likes", label: "点赞优先" },
];

export default function Page() {
  return <Suspense fallback={<main><EditorialPageHeader title="话题追踪" /></main>}><TopicsPage /></Suspense>;
}

function ImportLinkModal({
  categories,
  defaultCategoryId,
  onClose,
  onImported,
}: {
  categories: TopicCategory[];
  defaultCategoryId: string;
  onClose: () => void;
  onImported: (result: { item: TopicItem; created: boolean; imagesFailed: number }) => void;
}) {
  const [urlText, setUrlText] = useState("");
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const trimmedUrl = urlText.trim();
    if (!trimmedUrl) {
      setError("请粘贴小红书笔记链接或分享文案。");
      return;
    }
    if (creatingCat && !newCategoryName.trim()) {
      setError("请填写新建分类名称，或切回选择已有分类。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await topicsApi.importLink({
        urlText: trimmedUrl,
        categoryId: creatingCat ? null : (categoryId || null),
        newCategoryName: creatingCat ? newCategoryName.trim() : undefined,
      });
      onImported(res);
      onClose();
    } catch (cause) {
      setError(libraryError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorialModal
      open
      title="导入笔记"
      onClose={onClose}
      closeDisabled={busy}
      closeOnBackdrop={false}
      footer={
        <div className={styles.actions}>
          <EditorialButton disabled={busy} onClick={onClose}>取消</EditorialButton>
          <EditorialButton variant="primary" loading={busy} onClick={() => formRef.current?.requestSubmit()}>
            解析并导入
          </EditorialButton>
        </div>
      }
    >
      <form ref={formRef} className={styles.form} onSubmit={submit}>
        <EditorialTextarea
          label="小红书链接或分享文案"
          name="urlText"
          rows={3}
          required
          maxLength={2000}
          value={urlText}
          onChange={(e) => setUrlText(e.target.value)}
          placeholder="例如：https://www.xiaohongshu.com/explore/...?xsec_token=... 或 xhslink.com 短链"
        />

        {creatingCat ? (
          <div className={styles.inlineFieldRow}>
            <div className={styles.inlineFieldGrow}>
              <EditorialInput
                label="新建分类名称"
                name="newCategoryName"
                maxLength={40}
                required
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="输入新分类名称"
              />
            </div>
            <EditorialButton size="sm" variant="ghost" onClick={() => { setCreatingCat(false); setNewCategoryName(""); }}>
              选择已有
            </EditorialButton>
          </div>
        ) : (
          <div className={styles.inlineFieldRow}>
            <div className={styles.inlineFieldGrow}>
              <EditorialSelect
                label="所属分类（可选）"
                name="categoryId"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                options={[{ value: "", label: "不指定分类（全部可见）" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
              />
            </div>
            <EditorialButton size="sm" leftIcon={<Plus size={14} />} onClick={() => setCreatingCat(true)}>
              新建分类
            </EditorialButton>
          </div>
        )}

        {error && <EditorialAlert tone="danger" message={error} />}
      </form>
    </EditorialModal>
  );
}

function TopicsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const itemParam = params.get("item");
  const [categories, setCategories] = useState<TopicCategory[]>([]);
  const [folders, setFolders] = useState<MaterialFolder[]>([]);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const category = params.get("category");
  const categoryId = category && /^[\da-f-]{36}$/i.test(category) ? category : "";
  const query = params.get("q") ?? "";
  const order = params.get("sort");
  const sort: TopicSort = order === "heat" || order === "likes" ? order : "latest";
  const [detail, setDetail] = useState<TopicItem | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(() => params.get("extension") === "1" ? { type: "extension" } : null);
  const [error, setError] = useState("");
  const [boardError, setBoardError] = useState("");
  const [busy, setBusy] = useState(false);
  const boardRequest = useRef(0);
  const lastFocusRefresh = useRef(0);
  const { toasts, pushToast, dismissToast } = useEditorialToast();
  const load = useCallback(
    (page: number) => topicsApi.listItems({ categoryId, q: query, sort, status: "active", page, limit: PAGE_SIZE }),
    [categoryId, query, sort],
  );
  const list = useLibraryList(load);
  const { selected, setSelected } = list;
  const refreshItems = list.refresh;

  const loadBoard = useCallback(async () => {
    const request = ++boardRequest.current;
    try {
      const [cats, folderRes] = await Promise.all([
        topicsApi.listCategories(),
        materialsApi.listFolders().catch(() => null),
      ]);
      if (request !== boardRequest.current) return;
      setCategories(cats.items);
      if (folderRes) setFolders(folderRes.items);
      setBoardError("");
    } catch (cause) {
      if (request === boardRequest.current) setBoardError(libraryError(cause));
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void loadBoard();
    }, 0);
    return () => {
      clearTimeout(initial);
      // Ignore category responses from a previous mount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      boardRequest.current++;
    };
  }, [loadBoard]);

  useEffect(() => {
    if (!itemParam || !/^[\da-f-]{36}$/i.test(itemParam)) return;
    let current = true;
    const matchingLocation = () => current && new URL(location.href).searchParams.get("item") === itemParam;
    void topicsApi.getItem(itemParam).then(({ item }) => {
      if (matchingLocation()) setDetail(item);
    }).catch((cause) => { if (matchingLocation()) setError(libraryError(cause)); });
    return () => { current = false; };
  }, [itemParam]);

  function closeDetail() {
    setDetail(null);
    setError("");
    if (!itemParam) return;
    const url = new URL(location.href);
    url.searchParams.delete("item");
    history.replaceState(null, "", url);
  }

  useEffect(() => {
    function refreshOnFocus() {
      const now = Date.now();
      if (document.visibilityState !== "visible" || now - lastFocusRefresh.current < 1500) return;
      lastFocusRefresh.current = now;
      void loadBoard();
      void refreshItems(undefined, { silent: true });
    }
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, [loadBoard, refreshItems]);

  const currentCategory = categories.find((category) => category.id === categoryId);
  const categoryOptions = [{ value: "", label: "不指定分类" }, ...categories.map((category) => ({ value: category.id, label: category.name }))];

  async function perform(run: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await run(); } catch (cause) {
      const msg = libraryError(cause);
      setError(msg);
      pushToast({ tone: "danger", message: msg });
    } finally {
      setBusy(false);
    }
  }

  function refreshSilent() {
    void loadBoard();
    void refreshItems(undefined, { silent: true });
  }

  function viewCategory(id: string) {
    changeFilters({ category: id });
    setSelected([]);
  }

  function resetFilters() {
    changeFilters({ category: "", q: "", sort: "", page: "" });
    setSelected([]);
  }

  async function startRewriteDraft(item: TopicItem) {
    const { draft } = await creation.createFromSource({
      topicItemId: item.id,
      mode: "rewrite",
      intent: "rewrite_reference",
    });
    router.push(`/workspace/create?draft=${draft.id}&brief=1`);
  }

  function remove(title: string, description: string, run: () => Promise<void>) {
    setDialog({ type: "remove", title, description, run });
  }

  const sidebar = (
    <section className={styles.railGroup} aria-label="分类">
      <div className={styles.railHeading}>
        <h2>分类</h2>
        <EditorialButton size="sm" variant="ghost" iconOnly aria-label="新建分类" onClick={() => setDialog({ type: "category" })}>
          <FolderPlus size={16} />
        </EditorialButton>
      </div>
      <div className={styles.railItem}>
        <button type="button" className={styles.railChoice} aria-pressed={!categoryId} onClick={() => viewCategory("")}>全部话题</button>
      </div>
      {categories.map((category) => (
        <div className={styles.railItem} key={category.id}>
          <button type="button" className={styles.railChoice} aria-pressed={categoryId === category.id} onClick={() => viewCategory(category.id)}>
            <span>{category.name}</span>
            <small>{category.itemCount}</small>
          </button>
          <EditorialButton size="sm" variant="ghost" iconOnly aria-label={`编辑分类 ${category.name}`} onClick={() => setDialog({ type: "category", category })}>
            <Pencil size={13} />
          </EditorialButton>
        </div>
      ))}
    </section>
  );

  return (
    <LibraryLayout
      sidebar={sidebar}
      overlay={<EditorialToastViewport items={toasts} onDismiss={dismissToast} />}
      header={
        <EditorialPageHeader
          title="话题追踪"
          actions={
            <>
              <EditorialButton leftIcon={<Link2 size={15} />} onClick={() => setDialog({ type: "importLink" })}>导入笔记</EditorialButton>
              <ExtensionGuideButton onClick={() => setDialog({ type: "extension" })} />
            </>
          }
        />
      }
    >
      <div className={styles.sectionHeading}>
        <div className={styles.sectionTitle}>
          <h2>{currentCategory?.name ?? "全部话题"}</h2>
          <p className={styles.muted} aria-live="polite">{!list.resolved ? null : `${list.total} 条话题`}</p>
        </div>
      </div>
      {boardError && <EditorialAlert tone="danger" message={boardError} action={<EditorialButton onClick={() => void loadBoard()}>重试</EditorialButton>} />}
      {error && !detail && <EditorialAlert tone="danger" message={error} onDismiss={() => setError("")} />}

      <LibrarySearch
        query={query} label="搜索话题标题、正文或作者" onSearch={(value) => { changeFilters({ q: value }); setSelected([]); }}
        sort={<EditorialDropdown aria-label="排序" size="sm" variant="borderless" align="right" value={sort} onChange={(value) => changeFilters({ sort: value })} options={sortOptions} />}
      />

        {selected.length > 0 && (
          <div className={styles.batchInline}>
            <span className={styles.muted}>已选 {selected.length} 项</span>
            <EditorialDropdown
              aria-label="批量移至分类"
              size="sm"
              variant="borderless"
              value=""
              placeholder="移至分类…"
              disabled={busy}
              options={[{ value: "__unfiled__", label: "移出分类" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
              onChange={(value) => {
                if (!value) return;
                const targetId = value === "__unfiled__" ? null : value;
                const movedIds = [...selected];
                void perform(async () => {
                  const { affected } = await topicsApi.batchItems({ ids: movedIds, action: "set_category", categoryId: targetId });
                  if (categoryId && categoryId !== targetId) {
                    list.mutateItems((prev) => prev.filter((item) => !movedIds.includes(item.id)), -affected);
                  } else {
                    list.mutateItems((prev) => prev.map((item) => movedIds.includes(item.id) ? { ...item, categoryId: targetId } : item));
                  }
                  setSelected([]);
                  pushToast({ tone: "success", message: `已将 ${affected} 条笔记移至目标分类。` });
                  refreshSilent();
                });
              }}
            />
            <EditorialButton
              size="sm"
              disabled={busy}
              onClick={() => void perform(async () => {
                const ids = [...selected];
                const { affected } = await topicsApi.batchItems({ ids, action: "save_material", kind: "post" });
                setSelected([]);
                pushToast({
                  tone: "success",
                  message: `已将 ${affected} 条笔记收藏到素材库。`,
                  action: <LibraryLink href="/workspace/assets">在素材库查看</LibraryLink>,
                });
                refreshSilent();
              })}
            >
              收藏到素材库
            </EditorialButton>
            <EditorialButton
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => remove(`删除 ${selected.length} 条话题`, "删除后将无法恢复；已收藏到素材库的内容会继续保留。", async () => {
                const ids = [...selected];
                const { affected } = await topicsApi.batchItems({ ids, action: "delete" });
                list.mutateItems((prev) => prev.filter((item) => !ids.includes(item.id)), -affected);
                setSelected([]);
                pushToast({ tone: "success", message: `已删除 ${affected} 条话题。` });
                refreshSilent();
              })}
            >
              批量删除
            </EditorialButton>
            <EditorialButton size="sm" variant="ghost" onClick={() => setSelected([])}>清空选择</EditorialButton>
          </div>
        )}

      {list.error && <EditorialAlert tone="danger" message={list.error} action={<EditorialButton onClick={() => void refreshItems()}>重试</EditorialButton>} />}

      {!list.busy && !list.error && !list.items.length && (
        <EditorialEmptyState
          icon={<Sparkles size={22} />}
          title="No topics yet"
        />
      )}

      {!!list.items.length && (
        <div className={styles.cardGrid} aria-busy={list.busy}>
          {list.items.map((item) => (
            <LibraryCard
              key={item.id}
              title={item.title}
              excerpt={item.content}
              media={item.mediaUrls[0]}
              mediaCount={item.mediaCount}
              eyebrow={topicSourceLabel(item.sourceType)}
              badge={item.savedMaterialId ? "已收录" : undefined}
              tags={item.tags}
              selected={selected.includes(item.id)}
              onSelect={() => setSelected((previous) => previous.includes(item.id) ? previous.filter((id) => id !== item.id) : [...previous, item.id].slice(0, 100))}
              onTagClick={(tag) => { changeFilters({ q: tag }); setSelected([]); }}
              meta={
                <>
                  {item.author && <span>{item.author}</span>}
                  <span>{item.likes.toLocaleString()} 赞</span>
                  <span>{libraryDate(item.publishedAt ?? item.createdAt)}</span>
                </>
              }
              onOpen={() => { setError(""); setDetail(item); }}
            />
          ))}
        </div>
      )}

      <Pagination page={list.number} total={list.total} />

      {detail && (
        <NoteDetailModal
          open
          title={detail.title}
          subtitle={`${topicSourceLabel(detail.sourceType)} · ${detail.author || "未知作者"}`}
          content={detail.content}
          tags={detail.tags}
          media={detail.mediaUrls}
          sourceUrl={detail.sourceUrl}
          closeDisabled={busy}
          onClose={closeDetail}
          onTagClick={(tag) => { changeFilters({ q: tag }); closeDetail(); }}
          metaItems={
            <>
              <span>{detail.likes.toLocaleString()} 赞</span>
              {detail.favorites != null && <span>{detail.favorites.toLocaleString()} 收藏</span>}
              {detail.comments != null && <span>{detail.comments.toLocaleString()} 评论</span>}
              <span>{libraryDate(detail.publishedAt ?? detail.createdAt)}</span>
              {detail.categoryId && <span>{categories.find((c) => c.id === detail.categoryId)?.name ?? "已分类"}</span>}
            </>
          }
          headerActions={
            <>
              {detail.savedMaterialId && <LibraryLink href={`/workspace/assets?item=${detail.savedMaterialId}`}>查看素材</LibraryLink>}
              <EditorialButton size="sm" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => setDialog({ type: "edit", item: detail })}>编辑</EditorialButton>
              <EditorialButton
                size="sm"
                variant="ghost"
                leftIcon={<Trash2 size={13} />}
                onClick={() => remove("删除话题", `确定删除「${detail.title}」吗？已收藏到素材库的内容会继续保留。`, async () => {
                  const targetId = detail.id;
                  await topicsApi.deleteItem(targetId);
                  list.mutateItems((prev) => prev.filter((item) => item.id !== targetId), -1);
                  setSelected((prev) => prev.filter((id) => id !== targetId));
                  closeDetail();
                  pushToast({ tone: "success", message: "已删除该话题。" });
                  refreshSilent();
                })}
              >
                删除
              </EditorialButton>
            </>
          }
          banner={error && <EditorialAlert tone="danger" message={error} />}
          footer={
            <>
              <EditorialButton
                disabled={busy}
                onClick={() => {
                  setCreatingFolder(folders.length === 0);
                  setDialog({ type: "save", item: detail });
                  void materialsApi.listFolders().then((res) => setFolders(res.items)).catch(() => undefined);
                }}
              >
                {detail.savedMaterialId ? "归入文件夹" : "收藏到素材库"}
              </EditorialButton>
              <EditorialButton variant="primary" loading={busy} onClick={() => void perform(() => startRewriteDraft(detail))}>
                用于仿写
              </EditorialButton>
            </>
          }
        />
      )}

      {dialog?.type === "importLink" && (
        <ImportLinkModal
          categories={categories}
          defaultCategoryId={categoryId}
          onClose={() => setDialog(null)}
          onImported={(res) => {
            setDetail(res.item);
            pushToast({
              tone: "success",
              message: `${res.created ? "已导入新笔记。" : "已更新已有笔记。"}${res.imagesFailed ? `（${res.imagesFailed} 张图片暂未下载）` : ""}`,
            });
            refreshSilent();
          }}
        />
      )}

      {dialog?.type === "category" && (
        <LibraryDialog
          title={dialog.category ? "编辑分类" : "新建分类"}
          submitLabel={dialog.category ? "保存分类" : "创建分类"}
          onClose={() => setDialog(null)}
          leftFooter={
            dialog.category && (
              <EditorialButton
                size="sm"
                variant="ghost"
                className={styles.dangerTextBtn}
                onClick={() => {
                  const category = dialog.category!;
                  remove("删除分类", "该分类下的笔记仍可在「全部话题」中查看，不会被删除。", async () => {
                    await topicsApi.deleteCategory(category.id);
                    if (categoryId === category.id) viewCategory("");
                    pushToast({ tone: "success", message: "已删除分类。" });
                    refreshSilent();
                  });
                }}
              >
                删除分类
              </EditorialButton>
            )
          }
          onSubmit={async (form) => {
            const input = { name: formText(form, "name") };
            if (dialog.category) await topicsApi.updateCategory(dialog.category.id, input);
            else await topicsApi.createCategory(input);
            pushToast({ tone: "success", message: dialog.category ? "分类已更新。" : "分类已创建。" });
            refreshSilent();
          }}
        >
          <EditorialInput label="分类名称" name="name" maxLength={40} required defaultValue={dialog.category?.name} />
        </LibraryDialog>
      )}

      {dialog?.type === "extension" && <ExtensionGuide onClose={() => setDialog(null)} />}

      <ExtensionCapture
        categories={categoryOptions}
        categoryId={currentCategory?.id ?? ""}
        onImported={(results) => {
          const created = results.filter((result) => result.created).length;
          const failed = results.reduce((count, result) => count + result.imagesFailed, 0);
          resetFilters();
          void loadBoard();
          void refreshItems(undefined, { silent: true });
          if (results.length === 1) setDetail(results[0].item);
          pushToast({
            tone: "success",
            message: `已新增 ${created} 篇，更新 ${results.length - created} 篇。${failed ? `${failed} 张图片未能导入，可稍后重采补图。` : ""}`,
          });
        }}
      />

      {dialog?.type === "edit" && (
        <LibraryDialog
          title="编辑话题"
          submitLabel="保存修改"
          onClose={() => setDialog(null)}
          onSubmit={async (form) => {
            const { item } = await topicsApi.updateItem(dialog.item.id, {
              title: formText(form, "title"),
              content: cleanNoteText(formText(form, "content")),
              tags: formTags(form),
              categoryId: formText(form, "category") || null,
            });
            setDetail(item);
            list.mutateItems((prev) => prev.map((row) => (row.id === item.id ? item : row)));
            pushToast({ tone: "success", message: "话题内容已更新。" });
            refreshSilent();
          }}
        >
          <EditorialInput label="标题" name="title" required maxLength={200} defaultValue={dialog.item.title} />
          <EditorialTextarea label="正文" name="content" rows={6} maxLength={12000} defaultValue={cleanNoteText(dialog.item.content)} />
          <EditorialInput label="标签" name="tags" defaultValue={dialog.item.tags.join("、")} hint="用逗号或顿号分隔多个标签。" />
          <EditorialSelect label="分类" name="category" defaultValue={dialog.item.categoryId ?? ""} options={categoryOptions} />
        </LibraryDialog>
      )}

      {dialog?.type === "save" && (
        <LibraryDialog
          title="收藏到素材库"
          submitLabel="收录素材"
          onClose={() => setDialog(null)}
          onSubmit={async (form) => {
            let folderId: string;
            if (creatingFolder || folders.length === 0) {
              const folderName = formText(form, "newFolderName");
              if (!folderName) throw new Error("请输入文件夹名称。");
              const createdFolder = await materialsApi.createFolder({ name: folderName });
              folderId = createdFolder.id;
            } else {
              folderId = formText(form, "folder");
              if (!folderId) throw new Error("请选择目标文件夹。");
            }
            const topicId = dialog.item.id;
            const { material, created, savedImagesCount = 0 } = await topicsApi.saveToMaterial(topicId, {
              kind: "post",
              folderId,
            });
            list.mutateItems((prev) => prev.map((row) => (row.id === topicId ? { ...row, savedMaterialId: material.id } : row)));
            closeDetail();
            pushToast({
              tone: "success",
              message: created
                ? `已收录文案${savedImagesCount > 0 ? `与 ${savedImagesCount} 张配图` : ""}到素材库。`
                : `已归入目标文件夹${savedImagesCount > 0 ? `（含 ${savedImagesCount} 张配图）` : ""}。`,
              action: <LibraryLink href={`/workspace/assets?item=${material.id}&folder=${folderId}`}>在素材库查看</LibraryLink>,
            });
            refreshSilent();
          }}
        >
          <p className={styles.explanation}>
            将「{dialog.item.title}」的文案存入「素材库 · 文案」{dialog.item.mediaCount > 0 ? `，并自动把 ${dialog.item.mediaCount} 张配图拆存到「素材库 · 图片」` : ""}。
          </p>
          {creatingFolder || folders.length === 0 ? (
            <div className={styles.inlineFieldRow}>
              <div className={styles.inlineFieldGrow}>
                <EditorialInput
                  name="newFolderName"
                  label="新建文件夹"
                  required
                  maxLength={40}
                  placeholder="输入文件夹名称，例如：漫威、选题参考"
                />
              </div>
              {folders.length > 0 && (
                <EditorialButton size="sm" variant="ghost" onClick={() => setCreatingFolder(false)}>选择已有</EditorialButton>
              )}
            </div>
          ) : (
            <div className={styles.inlineFieldRow}>
              <div className={styles.inlineFieldGrow}>
                <EditorialSelect
                  name="folder"
                  label="目标文件夹"
                  defaultValue={folders[0]?.id ?? ""}
                  options={folders.map((folder) => ({ value: folder.id, label: folder.name }))}
                />
              </div>
              <EditorialButton size="sm" leftIcon={<Plus size={14} />} onClick={() => setCreatingFolder(true)}>
                新建文件夹
              </EditorialButton>
            </div>
          )}
        </LibraryDialog>
      )}

      {dialog?.type === "remove" && (
        <LibraryDialog title={dialog.title} submitLabel="确认删除" destructive onClose={() => setDialog(null)} onSubmit={dialog.run}>
          <p className={styles.explanation}>{dialog.description}</p>
        </LibraryDialog>
      )}
    </LibraryLayout>
  );
}
