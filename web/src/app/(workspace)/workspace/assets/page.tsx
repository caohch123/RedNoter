"use client";

import { Archive, Copy, Download, FolderPlus, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { changeFilters, Pagination, PAGE_SIZE } from "@/components/workspace/editorial/Pagination";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  EditorialAlert,
  EditorialButton,
  EditorialDropdown,
  EditorialEmptyState,
  EditorialInput,
  EditorialPageHeader,
  EditorialSelect,
  EditorialTabs,
  EditorialTag,
  EditorialTextarea,
  EditorialToastViewport,
  NoteDetailModal,
  useEditorialToast,
} from "@/components/workspace/editorial";
import editorial from "@/components/workspace/editorial/editorial.module.css";
import {
  formTags,
  formText,
  LibraryCard,
  LibraryDialog,
  libraryError,
  LibraryLayout,
  LibrarySearch,
  libraryStyles as styles,
  useLibraryList,
} from "@/components/workspace/editorial/LibraryWorkspace";
import {
  materialsApi,
  type MaterialFolder,
  type MaterialItem,
  type MaterialSort,
} from "@/lib/api/materials";
import { cleanNoteText, materialLabels } from "@/lib/library-labels";

type MaterialTabKind = "copy" | "image" | "video";

const emptyTitles: Record<MaterialTabKind, string> = {
  copy: "No saved copy yet",
  image: "No images yet",
  video: "No videos yet",
};

type Dialog =
  | { type: "edit"; item?: MaterialItem }
  | { type: "uploadFolder"; file: File }
  | { type: "folder"; folder?: MaterialFolder }
  | { type: "deleteItem"; item: MaterialItem }
  | { type: "deleteBatch"; ids: string[] }
  | { type: "deleteFolder"; folder: MaterialFolder };

const tabs: Array<{ id: MaterialTabKind; label: string }> = [
  { id: "copy", label: "文案" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
];

const sortOptions = [
  { value: "updated", label: "最近更新" },
  { value: "latest", label: "最新收录" },
  { value: "likes", label: "点赞优先" },
];

function tabForItem(item: MaterialItem): MaterialTabKind {
  if (item.kind === "image") return "image";
  if (item.kind === "video") return "video";
  return "copy";
}

export default function Page() {
  return <Suspense fallback={<main><EditorialPageHeader title="素材库" /></main>}><MaterialsPage /></Suspense>;
}

function MediaLightboxModal({
  item,
  busy,
  hasSubDialog,
  onClose,
  onDelete,
}: {
  item: MaterialItem;
  busy: boolean;
  hasSubDialog: boolean;
  onClose: () => void;
  onDelete: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !hasSubDialog) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, hasSubDialog, onClose]);

  const isVideo = item.kind === "video";
  const mediaSrc = isVideo ? (item.videoUrl ?? "") : (item.mediaUrls[0] ?? "");

  return (
    <div
      className={editorial.overlayBackdrop}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
        className={styles.mediaLightbox}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.mediaLightboxStage}>
          {isVideo ? (
            <video
              key={mediaSrc || item.id}
              src={mediaSrc || undefined}
              controls
              playsInline
              preload="metadata"
              className={styles.mediaLightboxVideo}
            />
          ) : mediaSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mediaSrc} alt={item.title} className={styles.mediaLightboxImg} />
          ) : null}
        </div>
        <div className={styles.mediaLightboxBar}>
          {mediaSrc && (
            <a className={styles.link} href={mediaSrc} download>
              <Download size={14} aria-hidden="true" />
              下载
            </a>
          )}
          <EditorialButton size="sm" variant="ghost" leftIcon={<Trash2 size={14} />} disabled={busy} onClick={onDelete}>
            删除
          </EditorialButton>
          <EditorialButton size="sm" variant="ghost" leftIcon={<X size={14} />} aria-label="关闭弹窗" disabled={busy} onClick={onClose}>
            关闭
          </EditorialButton>
        </div>
      </div>
    </div>
  );
}

function MaterialsPage() {
  const params = useSearchParams();
  const itemParam = params.get("item");
  const folderParam = params.get("folder");
  const upload = useRef<HTMLInputElement>(null);
  const foldersRequest = useRef(0);
  const dragDepth = useRef(0);
  const lastFocusRefresh = useRef(0);

  const [folders, setFolders] = useState<MaterialFolder[]>([]);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const folderId = folderParam && /^[\da-f-]{36}$/i.test(folderParam) ? folderParam : "";
  const tab = params.get("kind");
  const kind: MaterialTabKind = tab === "image" || tab === "video" ? tab : "copy";
  const order = params.get("sort");
  const sort: MaterialSort = order === "latest" || order === "likes" ? order : "updated";
  const query = params.get("q") ?? "";
  const tag = params.get("tag") ?? "";
  const setTag = (tag: string) => changeFilters({ tag });
  const setFolderId = (folder: string) => changeFilters({ folder });
  const [detail, setDetail] = useState<MaterialItem | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState("");
  const [folderError, setFolderError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);

  const { toasts, pushToast, dismissToast } = useEditorialToast();

  const load = useCallback(
    (page: number) => materialsApi.list({ folderId, kind, q: query, tag, sort, page, limit: PAGE_SIZE }),
    [folderId, kind, query, tag, sort],
  );
  const list = useLibraryList(load);
  const { selected, setSelected } = list;
  const refreshList = list.refresh;
  const folder = folders.find((item) => item.id === folderId);
  const activeFolder = folder?.id ?? null;

  const loadFolders = useCallback(async () => {
    const request = ++foldersRequest.current;
    try {
      const response = await materialsApi.listFolders();
      if (request !== foldersRequest.current) return;
      setFolders(response.items);
      setFolderError("");
    } catch (cause) {
      if (request === foldersRequest.current) setFolderError(libraryError(cause));
    }
  }, [setFolders, setFolderError]);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void loadFolders();
    }, 0);
    return () => {
      clearTimeout(initial);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      foldersRequest.current++;
    };
  }, [loadFolders]);

  useEffect(() => {
    if (!itemParam || !/^[\da-f-]{36}$/i.test(itemParam)) return;
    let current = true;
    const matchingLocation = () => current && new URL(location.href).searchParams.get("item") === itemParam;
    void materialsApi.get(itemParam).then(({ item }) => {
      if (!matchingLocation()) return;
      changeFilters({ kind: tabForItem(item) }, true);
      setDetail(item);
    }).catch((cause) => { if (matchingLocation()) setError(libraryError(cause)); });
    return () => { current = false; };
  }, [itemParam]);


  useEffect(() => {
    function refreshOnFocus() {
      const now = Date.now();
      if (document.visibilityState !== "visible" || now - lastFocusRefresh.current < 1500) return;
      lastFocusRefresh.current = now;
      void loadFolders();
      void refreshList(undefined, { silent: true });
    }
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, [loadFolders, refreshList]);

  function refreshSilent() {
    void loadFolders();
    void refreshList(undefined, { silent: true });
  }

  function closeDetail() {
    setDetail(null);
    setError("");
    const url = new URL(location.href);
    if (url.searchParams.has("item")) {
      url.searchParams.delete("item");
      history.replaceState(null, "", url);
    }
  }

  function reveal(item: MaterialItem, message: string) {
    setDetail(item);
    pushToast({ tone: "success", message });
    refreshSilent();
  }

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

  function validateMediaFile(file: File): "image" | "video" {
    const isImage = /\.(png|jpe?g|webp|gif)$/i.test(file.name) || file.type.startsWith("image/");
    const isVideo = /\.(mp4|webm|mov)$/i.test(file.name) || file.type.startsWith("video/");
    if (!isImage && !isVideo) {
      throw new Error("请选择 PNG、JPEG、WebP、GIF 图片，或 MP4、WebM、MOV 视频。");
    }
    if (isImage && file.size > 10 * 1024 * 1024) {
      throw new Error("图片大小最多为 10 MB。");
    }
    if (isVideo && file.size > 50 * 1024 * 1024) {
      throw new Error("视频大小最多为 50 MB。");
    }
    return isVideo ? "video" : "image";
  }

  async function uploadMediaToFolder(file: File, targetFolderId: string) {
    const mediaKind = validateMediaFile(file);
    const { item, created } = await materialsApi.upload({ file, kind: mediaKind, folderId: targetFolderId });
    changeFilters({ folder: targetFolderId, kind: mediaKind, q: "", tag: "" });
    setSelected([]);
    reveal(
      item,
      created
        ? (mediaKind === "video" ? "视频已上传到素材库。" : "图片已上传到素材库。")
        : "素材库已有该文件。",
    );
  }

  function handleFilePicked(file: File) {
    try {
      validateMediaFile(file);
    } catch (cause) {
      const msg = libraryError(cause);
      setError(msg);
      pushToast({ tone: "danger", message: msg });
      return;
    }
    const target = activeFolder ?? folders[0]?.id ?? null;
    if (!target) {
      setCreatingFolder(true);
      setDialog({ type: "uploadFolder", file });
      return;
    }
    void perform(() => uploadMediaToFolder(file, target));
  }

  async function copyItemText(item: MaterialItem) {
    const text = cleanNoteText(item.content || item.summary || item.title);
    await navigator.clipboard.writeText(text);
    pushToast({ tone: "success", message: "已复制文案内容。" });
  }

  function selectFolder(nextId: string) {
    setFolderId(nextId);
    setSelected([]);
  }

  function clearFilters() {
    changeFilters({ q: "", tag: "" });
    setSelected([]);
  }

  function openCreateDialog() {
    setCreatingFolder(folders.length === 0);
    setDialog({ type: "edit" });
  }

  function onDragEnter(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDraggingFile(true);
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDraggingFile(false);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDraggingFile(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) handleFilePicked(file);
  }

  const sidebar = (
    <section className={styles.railGroup} aria-label="素材文件夹">
      <div className={styles.railHeading}>
        <h2>文件夹</h2>
        <EditorialButton size="sm" variant="ghost" iconOnly aria-label="新建文件夹" onClick={() => setDialog({ type: "folder" })}>
          <FolderPlus size={16} />
        </EditorialButton>
      </div>
      <div className={styles.railItem}>
        <button type="button" className={styles.railChoice} aria-pressed={!folderId} onClick={() => selectFolder("")}>全部素材</button>
      </div>
      {folders.map((item) => (
        <div className={styles.railItem} key={item.id}>
          <button type="button" className={styles.railChoice} aria-pressed={folderId === item.id} onClick={() => selectFolder(item.id)}>
            <span>{item.name}</span>
            <small>{item.itemCount}</small>
          </button>
          <EditorialButton size="sm" variant="ghost" iconOnly aria-label={`编辑文件夹 ${item.name}`} onClick={() => setDialog({ type: "folder", folder: item })}>
            <Pencil size={13} />
          </EditorialButton>
        </div>
      ))}
    </section>
  );

  return (
    <LibraryLayout
      sidebar={sidebar}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      overlay={
        <>
          {draggingFile && (
            <div className={styles.dropZoneOverlay} aria-hidden="true">
              松开即可上传图片或视频到{folder ? `「${folder.name}」` : "素材库"}
            </div>
          )}
          <EditorialToastViewport items={toasts} onDismiss={dismissToast} />
        </>
      }
      header={
        <EditorialPageHeader
          title="素材库"
          actions={
            <>
              <input
                ref={upload}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                hidden
                aria-label="选择图片或视频文件"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) handleFilePicked(file);
                }}
              />
              <EditorialButton disabled={busy} leftIcon={<Upload size={14} />} onClick={() => upload.current?.click()}>
                上传图片 / 视频
              </EditorialButton>
              <EditorialButton variant="primary" leftIcon={<Plus size={16} />} onClick={openCreateDialog}>
                新建文案
              </EditorialButton>
            </>
          }
        />
      }
    >
      <div className={styles.sectionHeading}>
        <div className={styles.sectionTitle}>
          <h2>{folder?.name ?? "全部素材"}</h2>
          <p className={styles.muted} aria-live="polite">{!list.resolved ? null : `${list.total} 条${tabs.find((t) => t.id === kind)?.label ?? "素材"}`}</p>
        </div>
        <EditorialTabs items={tabs} value={kind} onChange={(next) => { changeFilters({ kind: next }); setSelected([]); }} ariaLabel="素材类型" />
      </div>
      {folder?.description && <p className={styles.explanation}>{folder.description}</p>}
      {folderError && <EditorialAlert tone="danger" message={folderError} action={<EditorialButton onClick={() => void loadFolders()}>重试</EditorialButton>} />}
      {error && !detail && <EditorialAlert tone="danger" message={error} onDismiss={() => setError("")} />}

      <LibrarySearch
        query={query} onSearch={(value) => { changeFilters({ q: value }); setSelected([]); }} label="搜索素材标题、正文或标签"
        sort={<EditorialDropdown aria-label="排序" size="sm" variant="borderless" align="right" value={sort} onChange={(value) => changeFilters({ sort: value })} options={sortOptions} />}
      />

        {selected.length > 0 && (
          <div className={styles.batchInline}>
            <span className={styles.muted}>已选 {selected.length} 项</span>
            {folders.length > 0 && (
              <EditorialDropdown
                aria-label="批量移至文件夹"
                size="sm"
                variant="borderless"
                value=""
                placeholder="移至文件夹…"
                disabled={busy}
                options={folders.map((f) => ({ value: f.id, label: f.name }))}
                onChange={(targetId) => {
                  if (!targetId) return;
                  const movedIds = [...selected];
                  void perform(async () => {
                    const { affected } = await materialsApi.batch({ ids: movedIds, action: "move_folder", folderId: targetId });
                    if (folderId && folderId !== targetId) {
                      list.mutateItems((prev) => prev.filter((item) => !movedIds.includes(item.id)), -affected);
                    } else {
                      list.mutateItems((prev) => prev.map((item) => movedIds.includes(item.id) ? { ...item, folderId: targetId } : item));
                    }
                    setSelected([]);
                    pushToast({ tone: "success", message: `已将 ${affected} 条素材移至目标文件夹。` });
                    refreshSilent();
                  });
                }}
              />
            )}
            <EditorialButton
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => setDialog({ type: "deleteBatch", ids: selected })}
            >
              批量删除
            </EditorialButton>
            <EditorialButton size="sm" variant="ghost" onClick={() => setSelected([])}>清空选择</EditorialButton>
          </div>
        )}

      {tag && (
        <div className={styles.activeFilterRow}>
          <EditorialTag label={`标签：${tag}`} onRemove={() => setTag("")} removeLabel={`清除标签 ${tag}`} />
        </div>
      )}

      {list.error && <EditorialAlert tone="danger" message={list.error} action={<EditorialButton onClick={() => void refreshList()}>重试</EditorialButton>} />}

      {!list.busy && !list.error && !list.items.length && (
        <EditorialEmptyState
          icon={<Archive size={22} />}
          title={emptyTitles[kind]}
        />
      )}

      {!!list.items.length && (
        <div className={styles.cardGrid} aria-busy={list.busy}>
          {list.items.map((item) => {
            const isCopyTab = kind === "copy";
            return (
              <LibraryCard
                key={item.id}
                title={item.title}
                excerpt={isCopyTab ? (item.content || item.summary) : undefined}
                media={isCopyTab ? undefined : item.mediaUrls[0]}
                videoUrl={item.kind === "video" ? item.videoUrl : null}
                mediaCount={isCopyTab ? 0 : item.mediaCount}
                mediaOnly={!isCopyTab}
                eyebrow={isCopyTab ? materialLabels[item.kind] : undefined}
                tags={isCopyTab ? item.tags : undefined}
                selected={selected.includes(item.id)}
                onSelect={() => setSelected((previous) => previous.includes(item.id) ? previous.filter((id) => id !== item.id) : [...previous, item.id].slice(0, 100))}
                onTagClick={isCopyTab ? (value) => { setTag(value); setSelected([]); } : undefined}
                onQuickCopy={isCopyTab ? () => void copyItemText(item).catch((e) => pushToast({ tone: "danger", message: libraryError(e) })) : undefined}
                meta={null}
                onOpen={() => { setError(""); setDetail(item); }}
              />
            );
          })}
        </div>
      )}

      <Pagination page={list.number} total={list.total} />

      {detail && (detail.kind === "image" || detail.kind === "video") && (
        <MediaLightboxModal
          item={detail}
          busy={busy}
          hasSubDialog={Boolean(dialog)}
          onClose={closeDetail}
          onDelete={() => setDialog({ type: "deleteItem", item: detail })}
        />
      )}

      {detail && detail.kind !== "image" && detail.kind !== "video" && (
        <NoteDetailModal
          open
          title={detail.title}
          content={detail.content || detail.summary}
          tags={detail.tags}
          media={[]}
          videoUrl={null}
          sourceUrl={null}
          closeDisabled={busy}
          onClose={closeDetail}
          onTagClick={(value) => { setTag(value); closeDetail(); }}
          headerActions={
            <>
              <EditorialButton
                size="sm"
                variant="ghost"
                leftIcon={<Pencil size={13} />}
                onClick={() => {
                  setCreatingFolder(folders.length === 0 && !detail.folderId);
                  setDialog({ type: "edit", item: detail });
                }}
              >
                编辑
              </EditorialButton>
              <EditorialButton
                size="sm"
                variant="ghost"
                leftIcon={<Copy size={13} />}
                disabled={busy}
                onClick={() => void copyItemText(detail)}
              >
                复制文案
              </EditorialButton>
              <EditorialButton size="sm" variant="ghost" leftIcon={<Trash2 size={13} />} onClick={() => setDialog({ type: "deleteItem", item: detail })}>
                删除
              </EditorialButton>
            </>
          }
          banner={error && <EditorialAlert tone="danger" message={error} />}
        />
      )}

      {dialog?.type === "uploadFolder" && (
        <LibraryDialog
          title="保存到新文件夹"
          submitLabel="创建并上传"
          onClose={() => setDialog(null)}
          onSubmit={async (form) => {
            const name = formText(form, "newFolderName");
            if (!name) throw new Error("请输入文件夹名称。");
            const createdFolder = await materialsApi.createFolder({ name });
            await uploadMediaToFolder(dialog.file, createdFolder.id);
          }}
        >
          <p className={styles.explanation}>当前还没有文件夹，请先创建一个文件夹以保存「{dialog.file.name}」。</p>
          <EditorialInput name="newFolderName" label="文件夹名称" required maxLength={40} placeholder="例如：封面图库、混剪素材" />
        </LibraryDialog>
      )}

      {dialog?.type === "edit" && (
        <LibraryDialog
          title={dialog.item ? `编辑${materialLabels[dialog.item.kind]}` : "新建文案"}
          submitLabel={dialog.item ? "保存修改" : "保存文案"}
          onClose={() => setDialog(null)}
          onSubmit={async (form) => {
            let targetFolderId: string;
            if (creatingFolder || folders.length === 0) {
              const name = formText(form, "newFolderName");
              if (!name) throw new Error("请输入文件夹名称。");
              const createdFolder = await materialsApi.createFolder({ name });
              targetFolderId = createdFolder.id;
            } else {
              targetFolderId = formText(form, "folder");
              if (!targetFolderId) throw new Error("请选择所属文件夹。");
            }
            const title = formText(form, "title");
            const content = cleanNoteText(formText(form, "content"));
            const tags = formTags(form);

            if (dialog.item) {
              const { item } = await materialsApi.update(dialog.item.id, {
                title,
                content,
                tags,
                folderId: targetFolderId,
              });
              list.mutateItems((prev) => prev.map((row) => (row.id === item.id ? item : row)));
              changeFilters({ folder: targetFolderId, kind: tabForItem(item) });
              reveal(item, "素材已更新。");
            } else {
              const { item, created } = await materialsApi.create({
                kind: "body",
                title,
                content,
                tags,
                folderId: targetFolderId,
              });
              changeFilters({ folder: targetFolderId, kind: "copy" });
              clearFilters();
              reveal(item, created ? "文案已存入素材库。" : "已更新原有文案。");
            }
          }}
        >
          <EditorialInput name="title" label="标题" required maxLength={200} defaultValue={dialog.item?.title} />
          <EditorialTextarea
            name="content"
            label={dialog.item?.kind === "image" || dialog.item?.kind === "video" ? "备注说明（可选）" : "正文"}
            rows={6}
            maxLength={12000}
            defaultValue={dialog.item ? cleanNoteText(dialog.item.content) : ""}
          />
          <EditorialInput name="tags" label="标签" hint="以逗号或顿号分隔多个标签。" defaultValue={dialog.item?.tags.join("、")} />
          {creatingFolder || folders.length === 0 ? (
            <div className={styles.inlineFieldRow}>
              <div className={styles.inlineFieldGrow}>
                <EditorialInput
                  name="newFolderName"
                  label="新建文件夹"
                  required
                  maxLength={40}
                  placeholder="输入文件夹名称，例如：漫威、卖点合集"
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
                  label="文件夹"
                  options={folders.map((item) => ({ value: item.id, label: item.name }))}
                  defaultValue={dialog.item?.folderId || activeFolder || folders[0]?.id || ""}
                />
              </div>
              <EditorialButton size="sm" leftIcon={<Plus size={14} />} onClick={() => setCreatingFolder(true)}>
                新建文件夹
              </EditorialButton>
            </div>
          )}
        </LibraryDialog>
      )}

      {dialog?.type === "folder" && (
        <LibraryDialog
          title={dialog.folder ? "编辑文件夹" : "新建文件夹"}
          submitLabel={dialog.folder ? "保存文件夹" : "创建文件夹"}
          onClose={() => setDialog(null)}
          leftFooter={
            dialog.folder && (
              <EditorialButton size="sm" variant="ghost" className={styles.dangerTextBtn} onClick={() => setDialog({ type: "deleteFolder", folder: dialog.folder! })}>
                删除文件夹
              </EditorialButton>
            )
          }
          onSubmit={async (form) => {
            const input = { name: formText(form, "name"), description: formText(form, "description") };
            const result = dialog.folder ? await materialsApi.updateFolder(dialog.folder.id, input) : await materialsApi.createFolder(input);
            selectFolder(result.id);
            pushToast({ tone: "success", message: dialog.folder ? "文件夹已更新。" : "文件夹已创建。" });
            refreshSilent();
          }}
        >
          <EditorialInput name="name" label="文件夹名称" required maxLength={40} defaultValue={dialog.folder?.name} />
          <EditorialTextarea name="description" label="说明" rows={3} maxLength={200} defaultValue={dialog.folder?.description} />
        </LibraryDialog>
      )}

      {dialog?.type === "deleteItem" && (
        <LibraryDialog
          title="删除素材"
          submitLabel="确认删除"
          destructive
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const targetId = dialog.item.id;
            await materialsApi.delete(targetId);
            list.mutateItems((prev) => prev.filter((item) => item.id !== targetId), -1);
            setSelected((prev) => prev.filter((id) => id !== targetId));
            closeDetail();
            pushToast({ tone: "success", message: "已删除该素材。" });
            refreshSilent();
          }}
        >
          <p className={styles.explanation}>将从素材库删除「{dialog.item.title}」。已写入工作稿的内容会保留。</p>
        </LibraryDialog>
      )}

      {dialog?.type === "deleteBatch" && (
        <LibraryDialog
          title={`删除 ${dialog.ids.length} 条素材`}
          submitLabel="确认删除"
          destructive
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const ids = [...dialog.ids];
            const { affected } = await materialsApi.batch({ ids, action: "delete" });
            list.mutateItems((prev) => prev.filter((item) => !ids.includes(item.id)), -affected);
            setSelected([]);
            pushToast({ tone: "success", message: `已删除 ${affected} 条素材。` });
            refreshSilent();
          }}
        >
          <p className={styles.explanation}>删除后无法恢复。已写入工作稿的内容会继续保留。</p>
        </LibraryDialog>
      )}

      {dialog?.type === "deleteFolder" && (
        <LibraryDialog
          title="删除文件夹"
          submitLabel="确认删除"
          destructive
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const deletedId = dialog.folder.id;
            await materialsApi.deleteFolder(deletedId);
            if (folderId === deletedId) setFolderId("");
            pushToast({ tone: "success", message: "已删除文件夹。" });
            refreshSilent();
          }}
        >
          <p className={styles.explanation}>删除后该文件夹内的素材仍可在「全部素材」中查看，不会被删除。</p>
        </LibraryDialog>
      )}
    </LibraryLayout>
  );
}
