"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Film, FolderHeart, ImagePlus, Plus, Upload, X, ZoomIn } from "lucide-react";
import { EditorialAlert, EditorialButton, EditorialModal } from "@/components/workspace/editorial";
import { LibrarySearch, useLibraryQuery } from "@/components/workspace/editorial/LibraryWorkspace";
import { creation, type Data } from "@/lib/api/creation";
import { materialsApi, type MaterialItem } from "@/lib/api/materials";
import styles from "./workspace.module.css";

export type MediaSelection = { type: "cover" } | { type: "image" | "video"; id: string };

export function MediaCarousel({ data, selection, select, edit, upload, uploadImages, onImportLibraryImages, canCover, coverHint, quickCover, children }: {
  data: Data; selection: MediaSelection; select: (selection: MediaSelection) => void;
  edit: (data: Partial<Data>) => void; upload: (file: File) => void; uploadImages: (files: File[]) => void;
  onImportLibraryImages?: (materialIds: string[]) => Promise<void>;
  canCover: boolean; coverHint?: string; quickCover: () => void; children?: ReactNode;
}) {
  const coverInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{ top: number; right: number } | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState("");
  const debouncedQuery = useLibraryQuery(libraryQuery);
  const [libraryItems, setLibraryItems] = useState<MaterialItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [importingLibrary, setImportingLibrary] = useState(false);
  const items: MediaSelection[] = [
    { type: "cover" }, ...data.imageIds.map((id) => ({ type: "image" as const, id })),
    ...(data.videoId ? [{ type: "video" as const, id: data.videoId }] : []),
  ];
  const index = Math.max(0, selection.type === "cover" ? 0 : items.findIndex((item) => item.type === selection.type && item.id === selection.id));
  const item = items[index];
  const id = item.type === "cover" ? data.coverId : item.id;
  const name = item.type === "cover" ? "封面" : item.type === "image" ? `配图 ${index}` : "视频";
  const isCurrentCover = item.type === "image" && data.coverId === item.id;
  const labelText = isCurrentCover ? `${name} · 封面` : name;
  const canGenerate = Boolean(data.title.trim() || data.body.trim() || data.settings.topic.trim());

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setZoomed(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomed]);

  useEffect(() => {
    if (!addMenuPos) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (addMenuRef.current?.contains(target) || addBtnRef.current?.contains(target)) return;
      setAddMenuPos(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAddMenuPos(null);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [addMenuPos]);

  useEffect(() => {
    if (!libraryOpen) return;
    let active = true;
    setLibraryLoading(true);
    setLibraryError("");
    void materialsApi
      .list({ kind: "image", q: debouncedQuery || undefined, sort: "latest", limit: 48 })
      .then((res) => {
        if (active) setLibraryItems(res.items);
      })
      .catch((cause) => {
        if (active) setLibraryError(cause instanceof Error ? cause.message : "读取素材库图片失败");
      })
      .finally(() => {
        if (active) setLibraryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [libraryOpen, debouncedQuery]);

  const remainingSlots = Math.max(0, 9 - data.imageIds.length);

  function openAddAction() {
    if (!onImportLibraryImages) {
      imageInput.current?.click();
      return;
    }
    if (addMenuPos) {
      setAddMenuPos(null);
      return;
    }
    const rect = addBtnRef.current?.getBoundingClientRect();
    if (!rect) {
      imageInput.current?.click();
      return;
    }
    setAddMenuPos({
      top: Math.max(12, Math.min(window.innerHeight - 96, rect.top)),
      right: Math.max(12, window.innerWidth - rect.left + 8),
    });
  }

  async function confirmLibraryPick() {
    if (!onImportLibraryImages || !pickedIds.length || importingLibrary) return;
    setImportingLibrary(true);
    setLibraryError("");
    try {
      await onImportLibraryImages(pickedIds);
      setPickedIds([]);
      setLibraryOpen(false);
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : "导入素材库图片失败");
    } finally {
      setImportingLibrary(false);
    }
  }

  function reorder(offset: number) {
    const next = [...data.imageIds];
    const from = index - 1;
    [next[from], next[from + offset]] = [next[from + offset], next[from]];
    edit({ imageIds: next });
  }

  function remove() {
    if (item.type === "cover") { edit({ coverId: null }); return; }
    select(items[index + 1] ?? items[index - 1]);
    if (item.type === "video") edit({ videoId: null });
    else edit({ imageIds: data.imageIds.filter((value) => value !== item.id) });
  }

  return (
    <section className={styles.attachment} aria-label="笔记素材">
      <div className={styles.carousel}>
        <div className={styles.carouselStageRow}>
          <div className={styles.carouselStage}>
            <div className={id ? styles.carouselFrame : `${styles.carouselFrame} ${styles.emptyCoverFrame}`}>
              {item.type === "video" && id ? (
                <video key={id} aria-label="已选用的视频" src={creation.media(id)} controls playsInline preload="metadata" />
              ) : id ? (
                <button
                  type="button"
                  className={styles.carouselPictureBtn}
                  title="点击查看大图"
                  aria-label={`查看大图：${labelText}`}
                  onClick={() => setZoomed(true)}
                >
                  <div role="img" aria-label={name} className={styles.carouselPicture} style={{ backgroundImage: `url("${creation.media(id)}")` }} />
                  <span className={styles.carouselZoomBadge}><ZoomIn size={13} aria-hidden="true" /></span>
                </button>
              ) : (
                <span className={styles.emptyCover}><ImagePlus size={22} aria-hidden="true" />3:4 封面预览</span>
              )}
              {item.type === "cover" && (
                <button
                  type="button"
                  className={styles.coverAI}
                  title={coverHint || (canGenerate ? "根据笔记生成封面" : "先填写标题、正文或主题")}
                  aria-label="AI 生成封面"
                  disabled={!canCover || !canGenerate}
                  onClick={quickCover}
                >
                  <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
                    <ellipse cx="12" cy="12" rx="10.2" ry="4.1" transform="rotate(-20 12 12)" fill="none" stroke="currentColor" strokeWidth="1.45" />
                    <path d="M12 3.1c.75 6.37 1.55 7.17 7.15 8.9-5.6 1.73-6.4 2.53-7.15 8.9-.75-6.37-1.55-7.17-7.15-8.9 5.6-1.73 6.4-2.53 7.15-8.9Z" fill="var(--cover-glyph-fill)" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
                  </svg>
                </button>
              )}
            </div>
          </div>

          <div className={styles.carouselThumbRail}>
            <div className={styles.carouselThumbStrip} role="group" aria-label="素材缩略图快速切换">
              <button
                ref={addBtnRef}
                type="button"
                className={styles.carouselThumbAdd}
                disabled={data.imageIds.length >= 9}
                aria-haspopup={onImportLibraryImages ? "menu" : undefined}
                aria-expanded={onImportLibraryImages ? Boolean(addMenuPos) : undefined}
                title={data.imageIds.length >= 9 ? "配图已达上限（9 张）" : "上传配图（本地上传或从素材库选择）"}
                aria-label="上传配图"
                onClick={openAddAction}
              >
                <Plus size={15} aria-hidden="true" />
              </button>
              {items.map((entry, idx) => {
                const thumbId = entry.type === "cover" ? data.coverId : entry.id;
                const selected = idx === index;
                const entryTitle = entry.type === "cover" ? "封面" : entry.type === "image" ? `配图 ${idx}` : "视频";
                const badge = entry.type === "cover" ? "封面" : entry.type === "image" && data.coverId === entry.id ? "封" : null;
                return (
                  <button
                    key={`${entry.type}-${thumbId ?? "empty"}-${idx}`}
                    type="button"
                    className={styles.carouselThumb}
                    data-selected={selected}
                    aria-label={`切换到 ${entryTitle}`}
                    title={entryTitle}
                    onClick={() => select(entry)}
                  >
                    {entry.type === "video" ? (
                      <Film size={15} aria-hidden="true" />
                    ) : thumbId ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={creation.media(thumbId)} alt={entryTitle} />
                      </>
                    ) : (
                      <ImagePlus size={14} aria-hidden="true" />
                    )}
                    {badge && <span className={styles.carouselThumbBadge}>{badge}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <input
          type="file"
          ref={coverInput}
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const image = event.target.files?.[0];
            if (image) upload(image);
            event.target.value = "";
          }}
        />
        <input
          type="file"
          ref={imageInput}
          multiple
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const selected = Array.from(event.target.files ?? []);
            if (selected.length) uploadImages(selected);
            event.target.value = "";
          }}
        />

        <div className={styles.carouselActions}>
          {item.type === "cover" && (
            <button type="button" title="JPG、PNG、WebP，最大 5 MB" onClick={() => coverInput.current?.click()}>
              {id ? "更换封面" : "上传封面"}
            </button>
          )}
          {item.type === "image" && (
            <>
              <button type="button" className={styles.quiet} disabled={isCurrentCover} onClick={() => edit({ coverId: item.id })}>
                {isCurrentCover ? "当前封面" : "设为封面"}
              </button>
              <button type="button" className={styles.quiet} disabled={index === 1} onClick={() => reorder(-1)}>前移</button>
              <button type="button" className={styles.quiet} disabled={index === data.imageIds.length} onClick={() => reorder(1)}>后移</button>
            </>
          )}
          {id && (
            <button type="button" className={styles.quiet} onClick={remove}>
              移除{item.type === "image" ? "配图" : name}
            </button>
          )}
          {children && <div className={styles.generateActions}>{children}</div>}
        </div>
      </div>

      {zoomed && id && item.type !== "video" && (
        <div
          className={styles.mediaLightboxBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`${labelText}大图预览`}
          onClick={() => setZoomed(false)}
        >
          <div className={styles.mediaLightboxPanel} onClick={(event) => event.stopPropagation()}>
            <header className={styles.mediaLightboxHead}>
              <strong>{labelText}</strong>
              <button type="button" aria-label="关闭大图预览" onClick={() => setZoomed(false)}><X size={18} /></button>
            </header>
            <div className={styles.mediaLightboxBody}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={creation.media(id)} alt={labelText} />
            </div>
          </div>
        </div>
      )}

      {addMenuPos && (
        <div
          ref={addMenuRef}
          role="menu"
          aria-label="选择配图来源"
          className={styles.carouselAddMenu}
          style={{ top: addMenuPos.top, right: addMenuPos.right }}
        >
          <button
            type="button"
            role="menuitem"
            className={styles.carouselAddMenuItem}
            onClick={() => {
              setAddMenuPos(null);
              imageInput.current?.click();
            }}
          >
            <Upload size={14} aria-hidden="true" />
            <span>从本地上传</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.carouselAddMenuItem}
            onClick={() => {
              setAddMenuPos(null);
              setPickedIds([]);
              setLibraryQuery("");
              setLibraryOpen(true);
            }}
          >
            <FolderHeart size={14} aria-hidden="true" />
            <span>从素材库选择</span>
          </button>
        </div>
      )}

      {libraryOpen && (
        <EditorialModal
          open
          title="从素材库选择配图"
          size="lg"
          onClose={() => {
            if (!importingLibrary) setLibraryOpen(false);
          }}
          closeDisabled={importingLibrary}
          footer={
            <>
              <EditorialButton disabled={importingLibrary} onClick={() => setLibraryOpen(false)}>取消</EditorialButton>
              <EditorialButton
                variant="primary"
                loading={importingLibrary}
                disabled={pickedIds.length === 0 || remainingSlots === 0}
                onClick={() => void confirmLibraryPick()}
              >
                加入配图{pickedIds.length > 0 ? ` (${pickedIds.length})` : ""}
              </EditorialButton>
            </>
          }
        >
          <div className={styles.libraryImageBody}>
            <div className={styles.libraryImageToolbar}>
              <LibrarySearch query={libraryQuery} onSearch={setLibraryQuery} label="搜索图片素材" />
              <span className={styles.muted}>还可添加 {remainingSlots} 张</span>
            </div>
            {libraryError && <EditorialAlert tone="danger" message={libraryError} />}
            {!libraryLoading && !libraryItems.length && !libraryError && (
              <div className={styles.libraryImageEmpty}>素材库暂无匹配的图片素材。</div>
            )}
            {!!libraryItems.length && (
              <div className={styles.libraryImageGrid} role="listbox" aria-label="图片素材" aria-multiselectable="true">
                {libraryItems.map((entry) => {
                  const thumb = entry.mediaUrls?.[0] ?? entry.fileUrl;
                  if (!thumb) return null;
                  const checked = pickedIds.includes(entry.id);
                  const maxReached = !checked && pickedIds.length >= remainingSlots;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="option"
                      aria-selected={checked}
                      aria-label={entry.title || "图片素材"}
                      disabled={maxReached}
                      className={checked ? `${styles.libraryImageCard} ${styles.libraryImageCardSelected}` : styles.libraryImageCard}
                      onClick={() => {
                        setPickedIds((prev) =>
                          prev.includes(entry.id)
                            ? prev.filter((item) => item !== entry.id)
                            : prev.length < remainingSlots
                              ? [...prev, entry.id]
                              : prev,
                        );
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumb} alt={entry.title || "图片素材"} loading="lazy" />
                      <span className={styles.libraryImageCheck} aria-hidden="true">
                        {checked && <Check size={12} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </EditorialModal>
      )}
    </section>
  );
}
