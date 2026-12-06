"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { CircleQuestionMark, Pencil, Plus, RotateCcw, Trash } from "lucide-react";
import { Img } from "@/components/Img";
import { DEFAULT_SITE_CONTENT } from "@site/defaults";
import type { SiteContent } from "@site/types";
import { validateSection } from "@site/validate";
import { useAdmin } from "./AdminContext";
import { SortableRows } from "./SortableRows";
import { btn, ConfirmDialog, EmptyState, Modal, PageHeader, Panel, Spinner } from "./ui";

/** 列表型的板块 */
export type ListSection = "wall" | "showcase" | "products" | "topics" | "faqs";
export type ItemOf<S extends ListSection> = SiteContent[S][number];

type Props<S extends ListSection> = {
  section: S;
  title: string;
  description: ReactNode;
  /** 条目的叫法：「照片」「作品」「话题」「问题」 */
  noun: string;
  max: number;
  /** 列表里每条的缩略图地址；没有图的板块不传 */
  thumb?: (item: ItemOf<S>) => string;
  /** 缩略图形状：竖图（照片、笔记封面）或横图（产品截图） */
  thumbShape?: "portrait" | "landscape";
  /** 表头 */
  headers: { primary: string; secondary?: string };
  primary: (item: ItemOf<S>) => ReactNode;
  secondary?: (item: ItemOf<S>) => ReactNode;
  createItem: () => ItemOf<S>;
  renderForm: (draft: ItemOf<S>, update: (patch: Partial<ItemOf<S>>) => void) => ReactNode;
  wideForm?: boolean;
  /** 这一块在官网上的位置 */
  previewHref: string;
};

type Editing<T> = { mode: "add" | "edit"; draft: T } | null;

/**
 * 列表型板块的通用管理页：表格 + 拖动排序 + 新增 / 编辑弹窗 + 删除确认。
 * 每次改动都整块保存这个板块，保存成功后官网立即更新。
 */
export function CollectionEditor<S extends ListSection>(props: Props<S>) {
  const { section, noun, max } = props;
  const { content, contentError, reloadContent, saveSection, siteUrl } = useAdmin();
  const thumbBox = props.thumbShape === "landscape" ? "h-[60px] w-[96px]" : "h-[72px] w-[54px] sm:w-[72px]";
  const saved = (content?.[section] ?? null) as ItemOf<S>[] | null;
  // 排序后先按新顺序显示，保存失败再退回
  const [optimistic, setOptimistic] = useState<ItemOf<S>[] | null>(null);
  const items = optimistic ?? saved;

  const [editing, setEditing] = useState<Editing<ItemOf<S>>>(null);
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<ItemOf<S> | null>(null);
  const [resetting, setResetting] = useState(false);

  const save = (next: ItemOf<S>[], message?: string) =>
    saveSection(section, next as SiteContent[S], message);

  function openEditor(mode: "add" | "edit", draft: ItemOf<S>) {
    setFormError("");
    setEditing({ mode, draft });
    setOpen(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!editing || !items) return;
    // 先单独校验这一条，错误信息更直接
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
    if (ok) setOpen(false);
  }

  async function reorder(next: ItemOf<S>[]) {
    setOptimistic(next);
    await save(next, "顺序已保存");
    setOptimistic(null);
  }

  async function remove() {
    if (!removing || !items) return;
    setBusy(true);
    const ok = await save(
      items.filter((x) => x.id !== removing.id),
      `已删除这条${noun}`,
    );
    setBusy(false);
    if (ok) setRemoving(null);
  }

  async function reset() {
    setBusy(true);
    const ok = await save(DEFAULT_SITE_CONTENT[section] as ItemOf<S>[], "已恢复默认内容");
    setBusy(false);
    if (ok) setResetting(false);
  }

  const full = (items?.length ?? 0) >= max;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <button className={btn.ghost} disabled={!items} onClick={() => setResetting(true)} type="button">
              <RotateCcw size={15} />
              恢复默认
            </button>
            <button
              className={btn.primary}
              disabled={!items || full}
              onClick={() => openEditor("add", props.createItem())}
              title={full ? `最多 ${max} 条` : undefined}
              type="button"
            >
              <Plus size={16} />
              新增{noun}
            </button>
          </>
        }
        description={props.description}
        previewHref={siteUrl + props.previewHref}
        title={props.title}
      />

      <Panel>
        {/* 表头：和参考的后台一样，排序 / 预览 / 标题 / 类别 / 操作 */}
        <div className="hidden items-center gap-3 border-b border-ink-900/10 bg-paper/70 px-5 py-3 text-xs font-medium tracking-wide text-ink-500 sm:flex">
          <span className="w-7 text-center">排序</span>
          {props.thumb && <span className={props.thumbShape === "landscape" ? "w-[96px]" : "w-[72px]"}>预览</span>}
          <span className="min-w-0 flex-1">{props.headers.primary}</span>
          {props.headers.secondary && <span className="hidden w-40 md:block">{props.headers.secondary}</span>}
          <span className="w-[148px] text-right">操作</span>
        </div>

        {!items ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-sm text-ink-500">
            {contentError ? (
              <>
                {contentError}
                <button className={btn.outline} onClick={reloadContent} type="button">
                  重新加载
                </button>
              </>
            ) : (
              <span className="flex items-center gap-2">
                <Spinner /> 正在加载…
              </span>
            )}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            action={
              <button className={btn.primary} onClick={() => openEditor("add", props.createItem())} type="button">
                <Plus size={16} />
                新增{noun}
              </button>
            }
            description="官网上这一块暂时不显示，加上内容后会自动出现。"
            title={`还没有${noun}`}
          />
        ) : (
          <SortableRows
            disabled={busy || optimistic !== null}
            items={items}
            onReorder={reorder}
            renderRow={(item, handle) => (
              <div className="flex items-center gap-3 px-3 py-3 sm:px-5">
                {handle}
                {props.thumb && (
                  <span className={`relative shrink-0 overflow-hidden rounded-lg bg-sand-100 ring-1 ring-ink-900/5 ${thumbBox}`}>
                    <Img src={props.thumb(item)} />
                  </span>
                )}
                <div className="min-w-0 flex-1">{props.primary(item)}</div>
                {props.secondary && <div className="hidden w-40 min-w-0 md:block">{props.secondary(item)}</div>}
                <div className="flex shrink-0 gap-1.5 sm:w-[148px] sm:justify-end">
                  <button
                    aria-label="编辑"
                    className={`${btn.outline} max-sm:px-2.5`}
                    onClick={() => openEditor("edit", item)}
                    type="button"
                  >
                    <Pencil className="sm:hidden" size={15} />
                    <span className="max-sm:sr-only">编辑</span>
                  </button>
                  <button
                    aria-label="删除"
                    className={`${btn.danger} max-sm:px-2.5`}
                    onClick={() => setRemoving(item)}
                    type="button"
                  >
                    <Trash className="sm:hidden" size={15} />
                    <span className="max-sm:sr-only">删除</span>
                  </button>
                </div>
              </div>
            )}
          />
        )}

        {items && items.length > 0 && (
          <p className="flex items-center gap-1.5 border-t border-ink-900/10 px-5 py-3 text-xs text-ink-400">
            <CircleQuestionMark size={14} />
            按住左侧 ⠿ 拖动可调整在官网上的显示顺序 · 共 {items.length} 条，最多 {max} 条
          </p>
        )}
      </Panel>

      <Modal
        footer={
          <>
            <button className={btn.outline} onClick={() => setOpen(false)} type="button">
              取消
            </button>
            <button className={btn.primary} disabled={busy} form={`${section}-form`} type="submit">
              {busy && <Spinner />}
              {editing?.mode === "add" ? `添加${noun}` : "保存修改"}
            </button>
          </>
        }
        onClose={() => setOpen(false)}
        open={open}
        title={editing?.mode === "add" ? `新增${noun}` : `编辑${noun}`}
        wide={props.wideForm}
      >
        {editing && (
          // key：换一条编辑时整个表单重新挂载，标签输入框、上传错误这类组件内部状态不会串到下一条
          <form key={`${editing.mode}-${editing.draft.id}`} className="space-y-5" id={`${section}-form`} noValidate onSubmit={submit}>
            {props.renderForm(editing.draft, (patch) => {
              setFormError("");
              setEditing((current) => (current ? { ...current, draft: { ...current.draft, ...patch } } : current));
            })}
            {formError && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
                {formError}
              </p>
            )}
          </form>
        )}
      </Modal>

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

/** 确认框里展示的名字 */
function getLabel(item: object) {
  const v = item as Record<string, unknown>;
  const label = v.title ?? v.label ?? v.question ?? "";
  return typeof label === "string" ? label : "";
}
