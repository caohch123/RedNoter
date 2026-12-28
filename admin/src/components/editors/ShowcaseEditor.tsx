"use client";

import { useId, useState } from "react";
import type { ShowcaseNote } from "@site/types";
import { Img } from "../Img";
import { ImageField } from "../MediaField";
import { Eye, Heart, Check } from "lucide-react";
import { LIMITS } from "@site/validate";
import { useAdmin } from "../AdminContext";
import { CollectionEditor } from "../CollectionEditor";
import { newId, Pill, SelectField, TextField } from "../ui";
import { TagsField } from "./PostFields";

const MODES = [
  { value: "原创", label: "原创模式" },
  { value: "仿写", label: "仿写模式" },
] as const;

const RATIOS = [
  { value: "3/4", label: "竖图 3:4" },
  { value: "4/5", label: "竖图 4:5" },
  { value: "1/1", label: "方图 1:1" },
] as const;

/** 作品展示（瀑布流） */
export function ShowcaseEditor() {
  const { content } = useAdmin();
  const categories = [...new Set((content?.showcase ?? []).map((n) => n.category))];

  return (
    <>
      <datalist id="showcase-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <CollectionEditor
        createItem={() => ({
          id: newId("s"),
          image: "",
          title: "",
          topic: "",
          author: "",
          avatar: "",
          likes: "0",
          category: categories[0] ?? "",
          body: "",
          tags: [],
          mode: "原创",
          ratio: "3/4",
          sample: false,
        })}
        description="「用摘星写出来的笔记」瀑布流。官网按类目自动生成筛选按钮，点开能看到正文、标签和创作方式。"
        headers={{ primary: "标题", secondary: "类目" }}
        max={LIMITS.showcase}
        noun="作品"
        primary={(n) => (
          <>
            <p className="truncate text-[13px] font-medium text-g-text">{n.title}</p>
            <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-g-secondary">
              {n.author}
              <Heart className="ml-1.5 shrink-0 text-g-muted" size={11} />
              <span className="font-mono tabular-nums">{n.likes}</span>
              <span className="ml-1">· {n.mode}</span>
            </p>
          </>
        )}
        ratio={(note) => note.ratio}
        renderForm={(draft, update) => <ShowcaseForm draft={draft} update={update} />}
        secondary={(n) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <Pill tone="neutral">{n.category}</Pill>
            {n.sample && <Pill tone="info">示例</Pill>}
          </span>
        )}
        section="showcase"
        thumb={(n) => n.image}
        title="作品展示"
      />
    </>
  );
}

function ShowcaseForm({ draft, update }: { draft: ShowcaseNote; update: (patch: Partial<ShowcaseNote>) => void }) {
  const [author, setAuthor] = useState(false);
  const [detail, setDetail] = useState(false);
  const coverId = useId();
  const avatarId = useId();
  const { content } = useAdmin();
  const others = (content?.showcase ?? []).filter(n => n.id !== draft.id).slice(0, 2);
  const byline = (
    <div className="flex items-center gap-1.5 text-xs text-[#706e68]">
      <span className="relative grid size-5 shrink-0 place-items-center overflow-hidden rounded-full bg-[#eeeae3]">
        {draft.avatar ? <Img key={draft.avatar} src={draft.avatar} /> : draft.author.slice(0,1)}
      </span>
      <span className="truncate">{draft.author || "作者昵称"}</span>
      <Heart className="ml-auto shrink-0" size={13} />{draft.likes || "0"}
    </div>
  );
  return (
    <div className="grid min-h-[calc(100dvh-72px)] min-[960px]:grid-cols-2">
      <div className="min-w-0 space-y-5 px-5 pb-6 sm:px-9">
        <div className="flex gap-7 border-b border-g-divider">
          {["封面与内容","作者与展示信息"].map((label, i) => (
            <button type="button" key={label} aria-pressed={author === !!i} onClick={() => setAuthor(!!i)}
              className="cursor-pointer border-b-2 border-transparent py-5 text-sm font-medium text-g-secondary aria-pressed:border-g-primary aria-pressed:text-g-primary">{label}</button>
          ))}
        </div>
        <div hidden={author} className="space-y-4">
          <label className="text-sm font-medium" htmlFor={coverId}>封面图</label>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            <div className="w-full max-w-[268px]"><ImageField id={coverId} value={draft.image} ratio={draft.ratio} onChange={(image) => update({ image })}/></div>
            <div className="min-w-[210px] flex-1">
              <p className="mb-2 text-sm">官网卡片比例</p>
              <div className="flex gap-1.5">
                {RATIOS.map(r => <button key={r.value} type="button" aria-label={r.label} aria-pressed={draft.ratio === r.value}
                  onClick={() => { update({ ratio:r.value }); setDetail(false); }}
                  className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border border-g-border text-sm aria-pressed:border-g-primary aria-pressed:bg-g-primary-soft aria-pressed:text-g-primary">
                  <span className="h-4 rounded-[2px] border" style={{aspectRatio:r.value}}/>{r.value.replace("/",":")}
                  {draft.ratio === r.value && <Check size={13}/>}
                </button>)}
              </div>
              <p className="mt-2 text-xs text-g-secondary">只改变列表裁切范围，保留原图。</p>
            </div>
          </div>
          <TextField label="标题" max={40} value={draft.title} onChange={title => update({title})}/>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label="主题词" max={12} value={draft.topic} onChange={topic => update({topic})}/>
            <TextField label="类目" list="showcase-categories" max={8} value={draft.category} onChange={category => update({category})}/>
            <SelectField label="创作方式" value={draft.mode} options={MODES} onChange={mode => update({mode})}/>
          </div>
          <TextField label="正文" rows={5} max={1000} value={draft.body} onChange={body => update({body})}/>
          <TagsField value={draft.tags} onChange={tags => update({tags})}/>
        </div>
        <div hidden={!author} className="space-y-5">
          <TextField label="作者昵称" max={20} value={draft.author} onChange={author => update({author})}/>
          <TextField label="点赞数" max={10} value={draft.likes} onChange={likes => update({likes})}/>
          <label className="flex cursor-pointer gap-2 rounded-lg border border-g-border bg-g-bg p-3 text-sm">
            <input type="checkbox" className="accent-g-primary" checked={draft.sample} onChange={event => update({sample:event.target.checked})}/>
            <span>这是团队编写的示例作品
              <span className="block text-xs text-g-secondary">勾选后官网会注明「示例作品」。展示真实作品前请先获得作者授权。</span>
            </span>
          </label>
          <label className="block text-sm" htmlFor={avatarId}>作者头像（可选）</label>
          <ImageField id={avatarId} value={draft.avatar} optional shape="avatar" onChange={avatar => update({avatar})}/>
        </div>
      </div>
      <div className="min-w-0 border-l border-g-divider bg-g-bg p-5 sm:p-7">
        <div className="sticky top-5">
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <Eye size={18}/><b>官网预览</b>
            <div className="ml-auto flex rounded-lg bg-g-divider p-1">
              {["列表卡片","点开详情"].map((v,i) => <button key={v} type="button" className="cursor-pointer rounded-md px-3 py-1.5 text-[13px] aria-pressed:bg-white aria-pressed:text-g-primary" aria-pressed={detail===!!i} onClick={()=>setDetail(!!i)}>{v}</button>)}
            </div>
          </div>
          <div className="flex min-h-[min(62dvh,600px)] items-center justify-center gap-5 overflow-hidden rounded-xl border border-g-divider bg-[#faf9f5] py-7 text-[#141413]">
            {detail ? <div className="mx-3 grid max-h-[65dvh] w-full overflow-auto rounded-xl bg-white shadow-lg sm:grid-cols-[1.1fr_1fr]">
              <div className="relative min-h-56 bg-[#edece8] sm:min-h-96">{draft.image && <Img key={draft.image} src={draft.image}/>}</div>
              <div className="min-w-0 space-y-4 p-5 text-sm [overflow-wrap:anywhere]">{byline}<h3 className="text-base font-semibold">{draft.title}</h3>
                <p className="whitespace-pre-line leading-6">{draft.body}</p>
                <p className="text-blue-800">{draft.tags.map(t => "#" + t).join(" ")}</p>
                <p className="text-xs text-g-secondary">{draft.mode}模式 {draft.sample && " · 示例作品"}</p>
              </div>
            </div> : [others[0],draft,others[1]].map((note,i) => i === 1 ?
              <div key="preview" className="w-[min(284px,88%)] shrink-0">
                <div className="relative grid place-items-center overflow-hidden rounded-xl bg-[#f0eee6] text-sm text-g-muted" style={{aspectRatio:draft.ratio}}>
                  {draft.image ? <Img key={draft.image} src={draft.image}/> : "请上传封面图"}
                </div>
                <p className="mt-2.5 mb-2 line-clamp-2 text-sm leading-snug font-medium [overflow-wrap:anywhere]">{draft.title || "作品标题"}</p>{byline}
              </div> : <div key={i} className="relative w-[284px] shrink-0 overflow-hidden rounded-xl opacity-30" style={{aspectRatio:note?.ratio ?? "4/5", maskImage:i===0?"linear-gradient(to left,black,transparent 55%)":"linear-gradient(to right,black,transparent 55%)"}}>
                {note && <Img src={note.image}/>}
              </div>)}
          </div>
          <p className="mt-4 text-center text-[13px] text-g-secondary">{detail ? "详情图片随窗口大小居中裁切" : RATIOS.find(r=>r.value===draft.ratio)?.label + " · 标题最多显示两行"}</p>
        </div>
      </div>
    </div>
  );
}
