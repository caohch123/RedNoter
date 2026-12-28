"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { LayoutGrid, List, Pencil, Plus, RotateCcw, Search, Trash, X } from "lucide-react";
import { Img } from "@/components/Img";
import { DEFAULT_SITE_CONTENT } from "@site/defaults";
import type { SiteContent } from "@site/types";
import { validateSection } from "@site/validate";
import { useAdmin, useDraftGuard } from "./AdminContext";
import { SortableRows } from "./SortableRows";
import { btn, ConfirmDialog, EmptyState, Modal, PageHeader, Panel, SegmentedControl, SkeletonRow, Spinner } from "./ui";

export type ListSection = "wall" | "showcase" | "products" | "topics" | "faqs";
export type ItemOf<S extends ListSection> = SiteContent[S][number];

type Props<S extends ListSection> = {
  section: S;
  title: string;
  description: ReactNode;
  noun: string;
  max: number;
  thumb?: (item: ItemOf<S>) => string;
  thumbShape?: "portrait" | "landscape";
  headers: { primary: string; secondary?: string };
  primary: (item: ItemOf<S>) => ReactNode;
  secondary?: (item: ItemOf<S>) => ReactNode;
  createItem: () => ItemOf<S>;
  renderForm: (draft: ItemOf<S>, update: (patch: Partial<ItemOf<S>>) => void) => ReactNode;
  wideForm?: boolean;
  ratio?: (item: ItemOf<S>) => string;
};

type Editing<T> = { mode: "add" | "edit"; draft: T; original: T } | null;

function searchableText(item: object): string {
  const v = item as Record<string, unknown>;
  return [v.title, v.label, v.question, v.answer, v.author, v.topic, v.category, v.description]
    .filter((s) => typeof s === "string")
    .join(" ")
    .toLowerCase();
}

/**
 * 列表型板块的通用管理页：表格 + 拖动排序 + 卡片网格 + 即时筛选 + 弹窗编辑。
 */
export function CollectionEditor<S extends ListSection>(props: Props<S>) {
  const { section, noun, max } = props;
  const { content, contentError, reloadContent, saveSection } = useAdmin();
  const thumbBox = props.thumbShape === "landscape" ? "h-[36px] w-[52px] sm:h-[52px] sm:w-[84px]" : "h-[52px] w-10 sm:h-[64px] sm:w-[48px]";
  const saved = (content?.[section] ?? null) as ItemOf<S>[] | null;
  const [optimistic, setOptimistic] = useState<ItemOf<S>[] | null>(null);
  const items = optimistic ?? saved;

  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [searchQuery, setSearchQuery] = useState("");
  const [editing, setEditing] = useState<Editing<ItemOf<S>>>(null);
  const [open, setOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [previousOrder, setPreviousOrder] = useState<string[] | null>(null);
  const dirty = open && !!editing && JSON.stringify(editing.draft) !== JSON.stringify(editing.original);
  useDraftGuard(dirty);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<ItemOf<S> | null>(null);
  const [resetting, setResetting] = useState(false);

  const filteredItems = useMemo(() => {
    if (!items) return null;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => searchableText(item).includes(q));
  }, [items, searchQuery]);

  const isFiltering = searchQuery.trim().length > 0;
  const effectiveView = props.thumb ? viewMode : "list";

  const save = (next: ItemOf<S>[], message?: string) =>
    saveSection(section, next as SiteContent[S], message);

  function openEditor(mode: "add" | "edit", draft: ItemOf<S>) {
    setFormError("");
    setEditing({ mode, draft, original: draft });
    setOpen(true);
  }

  function closeEditor() {
    if (busy) return;
    if (dirty) setDiscarding(true);
    else setOpen(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!editing || !items || busy || optimistic) return;
    const check = validateSection(section, [editing.draft]);
    if (!check.ok) {
      setFormError(check.message.replace(/^第 1 条：/, ""));
      return;
    }
    const clean = check.value[0] as ItemOf<S>;
    const next =
      editing.mode === "add" ? [...items, clean] : items.map((x) => (x.id === clean.id ? clean : x));
    setBusy(true);
    const ok = await save(next, editing.mode === "add" ? `已添加${noun}，官网已同步更新` : undefined);
    setBusy(false);
    if (ok) {
      setOpen(false);
      setPreviousOrder(null);
    }
  }

  async function reorder(next: ItemOf<S>[], undo = false) {
    if (!saved || busy || optimistic) return;
    setOptimistic(next);
    const ok = await save(next, undo ? "已撤销上次排序" : "顺序已保存并同步官网");
    if (ok) setPreviousOrder(undo ? null : saved.map((item) => item.id));
    setOptimistic(null);
  }

  function undoOrder() {
    if (!previousOrder || !saved || saved.length !== previousOrder.length) return;
    const byId = new Map(saved.map((item) => [item.id, item]));
    if (previousOrder.some((id) => !byId.has(id))) return;
    void reorder(previousOrder.map((id) => byId.get(id)!), true);
  }

  async function remove() {
    if (!removing || !items) return;
    setBusy(true);
    const ok = await save(
      items.filter((x) => x.id !== removing.id),
      `已删除这条${noun}`,
    );
    setBusy(false);
    if (ok) { setRemoving(null); setPreviousOrder(null); }
  }

  async function reset() {
    setBusy(true);
    const ok = await save(DEFAULT_SITE_CONTENT[section] as ItemOf<S>[], "已恢复默认内容");
    setBusy(false);
    if (ok) { setResetting(false); setPreviousOrder(null); }
  }

  const full = (items?.length ?? 0) >= max;

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <>
            <button className={btn.outline} disabled={!items || !!optimistic} onClick={() => setResetting(true)} type="button">
              <RotateCcw size={14} />
              恢复默认
            </button>
            <button
              className={btn.primary}
              disabled={!items || full || !!optimistic}
              onClick={() => openEditor("add", props.createItem())}
              title={full ? `最多 ${max} 条` : undefined}
              type="button"
            >
              <Plus size={15} />
              新增{noun}
            </button>
          </>
        }
        description={props.description}
        title={props.title}
      />

      <Panel>
        {/* 工具栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-g-divider px-4 py-3">
          <div className="flex min-w-0 basis-full flex-wrap items-center gap-3 sm:flex-1">
            <div className="relative min-w-[150px] max-w-xs flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-g-muted" size={14} />
              <input
                aria-label={`搜索${noun}`}
                className="h-8 w-full rounded-[4px] border border-g-border bg-white pl-8 pr-7 text-[13px] text-g-text outline-none transition placeholder:text-g-muted focus:border-g-primary focus:ring-2 focus:ring-g-primary/15"
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`筛选${noun}…`}
                value={searchQuery}
              />
              {searchQuery && (
                <button
                  aria-label="清空搜索"
                  className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-g-muted hover:bg-g-hover hover:text-g-text cursor-pointer"
                  onClick={() => setSearchQuery("")}
                  type="button"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {items && (
              <span className="font-mono text-xs tabular-nums text-g-secondary">
                共 {items.length} / {max} 条
              </span>
            )}
          </div>

          {props.thumb && (
            <SegmentedControl
              label="显示视图"
              onChange={setViewMode}
              options={[
                { value: "list", label: "列表", icon: <List size={13} /> },
                { value: "grid", label: "网格", icon: <LayoutGrid size={13} /> },
              ]}
              value={viewMode}
            />
          )}
        </div>

        {isFiltering && items && items.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-g-divider bg-g-bg px-4 py-2 text-xs text-g-secondary">
            <span>筛选状态下已暂停拖拽排序，当前匹配 {filteredItems?.length ?? 0} 条</span>
            <button className="font-medium text-g-primary hover:underline cursor-pointer" onClick={() => setSearchQuery("")} type="button">
              清除筛选
            </button>
          </div>
        )}

        {items && items.length > 1 && (previousOrder || (!isFiltering && effectiveView === "list")) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-g-divider bg-g-primary-soft px-4 py-2 text-sm text-g-primary-text">
            <span role="status">{optimistic ? "正在保存顺序…" : previousOrder ? "已保存新顺序" : "拖动排序或按 ↑ ↓ 移动，顺序会自动同步官网。"}</span>
            {previousOrder && <button type="button" disabled={!!optimistic || busy} onClick={undoOrder} className={btn.outline}>撤销上次排序</button>}
          </div>
        )}

        {/* 表头 */}
        {effectiveView === "list" && items && items.length > 0 && (
          <div className="hidden items-center gap-3 border-b border-g-divider bg-g-bg px-4 py-2.5 text-xs font-medium text-g-secondary sm:flex">
            <span className="w-12 text-center">{isFiltering ? "序号" : "排序"}</span>
            {props.thumb && <span className={props.thumbShape === "landscape" ? "w-[84px]" : "w-[48px]"}>预览</span>}
            <span className="min-w-0 flex-1">{props.headers.primary}</span>
            {props.headers.secondary && <span className="hidden w-40 md:block">{props.headers.secondary}</span>}
            <span className="w-[128px] text-right">操作</span>
          </div>
        )}

        {!items ? (
          contentError ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-[13px] text-g-err">
              <p role="alert">{contentError}</p>
              <button className={btn.outline} onClick={reloadContent} type="button">
                重新加载
              </button>
            </div>
          ) : (
            <SkeletonRow count={5} />
          )
        ) : items.length === 0 ? (
          <EmptyState
            action={
              <button className={btn.primary} onClick={() => openEditor("add", props.createItem())} type="button">
                <Plus size={15} />
                新增{noun}
              </button>
            }
            description="官网上这一块暂时不显示，加上内容后会自动出现。"
            title={`还没有${noun}`}
          />
        ) : filteredItems && filteredItems.length === 0 ? (
          <EmptyState
            action={
              <button className={btn.outline} onClick={() => setSearchQuery("")} type="button">
                清空筛选
              </button>
            }
            description={`没有找到包含「${searchQuery}」的${noun}。`}
            title="没有匹配结果"
          />
        ) : effectiveView === "grid" && props.thumb ? (
          <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(filteredItems ?? items).map((item, idx) => (
              <article
                key={item.id}
                className="flex flex-col overflow-hidden rounded-lg border border-g-border bg-white"
              >
                <div
                  style={props.ratio ? { aspectRatio: props.ratio(item) } : undefined}
                  className={`relative w-full overflow-hidden border-b border-g-divider bg-g-bg ${
                    props.thumbShape === "landscape" ? "aspect-[16/10]" : "aspect-[3/4]"
                  }`}
                >
                  <Img src={props.thumb!(item)} />
                  <span className="absolute left-2 top-2 rounded-[4px] bg-black/65 px-1.5 py-0.5 font-mono text-[11px] text-white">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                </div>
                <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
                  <div className="min-w-0 space-y-1.5">
                    <div>{props.primary(item)}</div>
                    {props.secondary && <div>{props.secondary(item)}</div>}
                  </div>
                  <div className="flex items-center justify-end gap-2 border-t border-g-divider pt-2.5">
                    <button
                      aria-label="编辑"
                      className="inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-medium text-g-primary hover:bg-g-primary-soft/60 cursor-pointer"
                      disabled={!!optimistic} onClick={() => openEditor("edit", item)}
                      type="button"
                    >
                      <Pencil size={12} />
                      编辑
                    </button>
                    <button
                      aria-label="删除"
                      className="inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-medium text-g-err hover:bg-g-err-bg cursor-pointer"
                      disabled={!!optimistic} onClick={() => setRemoving(item)}
                      type="button"
                    >
                      <Trash size={12} />
                      删除
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : isFiltering ? (
          <div className="divide-y divide-g-divider">
            {(filteredItems ?? []).map((item, idx) => (
              <div key={item.id} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-g-bg">
                <span className="w-12 shrink-0 text-center font-mono text-xs text-g-muted">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                {props.thumb && (
                  <span style={props.ratio ? { aspectRatio: props.ratio(item) } : undefined} className={`relative shrink-0 overflow-hidden rounded-[4px] border border-g-divider bg-g-bg ${props.ratio ? "w-12" : thumbBox}`}>
                    <Img src={props.thumb(item)} />
                  </span>
                )}
                <div className="min-w-0 flex-1">{props.primary(item)}</div>
                {props.secondary && <div className="hidden w-40 min-w-0 md:block">{props.secondary(item)}</div>}
                <div className="flex shrink-0 items-center gap-1 sm:w-[128px] sm:justify-end">
                  <button
                    aria-label="编辑"
                    className={`${btn.ghost} text-g-primary hover:text-g-primary-hover`}
                    disabled={!!optimistic} onClick={() => openEditor("edit", item)}
                    type="button"
                  >
                    <Pencil className="sm:hidden" size={14} />
                    <span className="max-sm:sr-only">编辑</span>
                  </button>
                  <button
                    aria-label="删除"
                    className={`${btn.ghost} text-g-err hover:bg-g-err-bg hover:text-g-err`}
                    disabled={!!optimistic} onClick={() => setRemoving(item)}
                    type="button"
                  >
                    <Trash className="sm:hidden" size={14} />
                    <span className="max-sm:sr-only">删除</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <SortableRows
            disabled={busy || optimistic !== null}
            items={items}
            onReorder={reorder}
            renderRow={(item, handle) => (
              <div className="flex items-center gap-1.5 px-2 py-2.5 sm:gap-3 sm:px-4">
                {handle}
                {props.thumb && (
                  <span style={props.ratio ? { aspectRatio: props.ratio(item) } : undefined} className={`relative shrink-0 overflow-hidden rounded-[4px] border border-g-divider bg-g-bg ${props.ratio ? "w-12" : thumbBox}`}>
                    <Img src={props.thumb(item)} />
                  </span>
                )}
                <div className="min-w-0 flex-1">{props.primary(item)}</div>
                {props.secondary && <div className="hidden w-40 min-w-0 md:block">{props.secondary(item)}</div>}
                <div className="flex shrink-0 items-center gap-1 sm:w-[128px] sm:justify-end">
                  <button
                    aria-label="编辑"
                    className={`${btn.ghost} text-g-primary hover:text-g-primary-hover`}
                    disabled={!!optimistic} onClick={() => openEditor("edit", item)}
                    type="button"
                  >
                    <Pencil className="sm:hidden" size={14} />
                    <span className="max-sm:sr-only">编辑</span>
                  </button>
                  <button
                    aria-label="删除"
                    className={`${btn.ghost} text-g-err hover:bg-g-err-bg hover:text-g-err`}
                    disabled={!!optimistic} onClick={() => setRemoving(item)}
                    type="button"
                  >
                    <Trash className="sm:hidden" size={14} />
                    <span className="max-sm:sr-only">删除</span>
                  </button>
                </div>
              </div>
            )}
          />
        )}
      </Panel>

      <Modal
        backLabel={section === "showcase" ? "作品展示" : undefined}
        footer={<>
            {section === "showcase" && dirty && <span className="self-center text-xs text-g-secondary">尚未同步</span>}
            <button className={btn.outline} onClick={closeEditor} type="button">
              取消
            </button>
            <button className={btn.primary} disabled={busy} form={`${section}-form`} type="submit">
              {busy && <Spinner />}
              保存并同步官网
            </button>
          </>}
        onClose={closeEditor}
        open={open}
        title={editing?.mode === "add" ? `新增${noun}` : `编辑${noun}`}
        wide={props.wideForm}
      >
        {editing && (
          <form key={`${editing.mode}-${editing.draft.id}`} className="space-y-4" inert={busy} id={`${section}-form`} noValidate onSubmit={submit}>
            {props.renderForm(editing.draft, (patch) => {
              setFormError("");
              setEditing((current) => (current?.original === editing.original ? { ...current, draft: { ...current.draft, ...patch } } : current));
            })}
            {formError && (
              <p className="sticky bottom-0 z-10 rounded-[4px] bg-g-err-bg px-3 py-2 text-[13px] text-g-err" role="alert">
                {formError}
              </p>
            )}
          </form>
        )}
      </Modal>

      <ConfirmDialog
        title="放弃未保存的修改？"
        message="放弃后本次编辑的内容将丢失。取消可继续编辑。"
        open={discarding}
        confirmLabel="放弃修改"
        onClose={() => setDiscarding(false)}
        onConfirm={() => { setDiscarding(false); setOpen(false); }}
      />

      <ConfirmDialog
        busy={busy}
        message={removing ? <>确定删除「{getLabel(removing)}」吗？删除后官网上会立即消失，不能撤销。</> : null}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        open={removing !== null}
        title={`删除${noun}`}
      />

      <ConfirmDialog
        busy={busy}
        confirmLabel="恢复默认"
        message={`会用初始的示例内容替换现在的「${props.title}」，你在后台改过的这一块内容都会丢失。`}
        onClose={() => setResetting(false)}
        onConfirm={reset}
        open={resetting}
        title="恢复默认内容"
      />
    </div>
  );
}

function getLabel(item: object) {
  const v = item as Record<string, unknown>;
  const label = v.title ?? v.label ?? v.question ?? "";
  return typeof label === "string" ? label : "";
}
