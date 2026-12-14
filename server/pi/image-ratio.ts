import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { imageRatio, type ImageRatio } from "../image-size.js";
import type { PiTurnContext } from "./turn.js";

type Item = { ratio?: ImageRatio; label?: string; badge?: string };
const labels = { "3:4": "竖图", "1:1": "方图", "16:9": "横图" };
const cover = /封面|首图|首张|头图|cover/i;
const inside = /内页|其余|其他|剩下|配图|正文|插图/;

function statedRatios(text: string) {
  const values: ImageRatio[] = [];
  const roles: { cover?: ImageRatio; inside?: ImageRatio } = {};
  let offset = 0;
  text = text.normalize("NFKC");
  for (const match of text.matchAll(/(?<!\d)(?<!\d[:：])(3\s*[:：∶比x×]\s*4|1\s*[:：∶比x×]\s*1|16\s*[:：∶比x×]\s*9|正方形|方图)(?![\d:：])/gi)) {
    const before = text.slice(offset, match.index);
    offset = match.index + match[0].length;
    if (/(?:不要|别用|不用|取消|避免)\s*$/.test(before)) continue;
    const ratio = imageRatio.parse(match[0].replace(/正方形|方图/, "1:1").replace(/\s/g, "").replace(/[：∶比x×]/i, ":"));
    values.push(ratio);
    const clause = before.split(/[，,。；;\n]/).at(-1) ?? "";
    const role = clause.match(/封面|首图|首张|头图|cover|内页|其余|其他|剩下|配图|正文|插图/gi)?.at(-1)
      ?? text.slice(offset).match(/^\s*(?:的)?(封面|首图|首张|头图|cover|内页|配图|插图)/i)?.[1];
    if (role) roles[cover.test(role) ? "cover" : "inside"] = ratio;
  }
  return { values, roles };
}

// One instance per Pi session. Concurrent tools share the same question, including cancellation.
export function imageRatioResolver(current: () => PiTurnContext | undefined) {
  let pending: { key: string; choice: Promise<ImageRatio | undefined> } | undefined;
  let previous: { session: string; ratios: ImageRatio[] } | undefined;

  return async function resolve<T extends Item>(items: T[], ui?: Pick<ExtensionUIContext, "select">, signal?: AbortSignal) {
    const turn = current();
    if (!turn?.sessionId || !turn.requestId || signal?.aborted) return;
    const { sessionId, requestId, userText } = turn;
    const key = sessionId + "/" + requestId;
    const { values, roles } = statedRatios(userText);
    const same = /同款|同样的?比例|沿用|照上次|再来一张|再做一张/.test(userText) && !/\d\s*[:：∶比x×]\s*\d/i.test(userText);
    if (!values.length && same && previous?.session === sessionId) values.push(...previous.ratios);
    if (!values.length) {
      if (pending?.key !== key) {
        if (!ui?.select) return;
        const recommended = /横版|宽屏|横图|全景|横幅|幻灯片|PPT/i.test(userText) ? "16:9"
          : /头像|图标|商品主图|logo/i.test(userText) ? "1:1" : "3:4";
        const options = imageRatio.options.map(r => `${r} ${labels[r]}${r === recommended ? "（推荐）" : ""}`);
        const choice = ui.select("这批图片用哪种比例？", options, { signal, timeout: 120_000 })
          .then(answer => answer ? imageRatio.options[options.indexOf(answer)] : undefined);
        pending = { key, choice };
      }
      const ratio = await pending.choice;
      if (!ratio) return;
      values.push(ratio);
    }
    const active = current();
    if (signal?.aborted || active?.requestId !== requestId || active.sessionId !== sessionId) return;

    const resolved = items.map((item, index) => {
      const label = item.label || item.badge || "";
      const roleRatio = cover.test(label) ? roles.cover : inside.test(label) ? roles.inside : undefined;
      const specified = item.ratio && values.includes(item.ratio) ? item.ratio : undefined;
      const fallback = roles.cover && roles.inside ? (index === 0 ? roles.cover : roles.inside)
        : values[Math.min(index, values.length - 1)];
      return { ...item, ratio: roleRatio ?? specified ?? fallback };
    });
    return {
      items: resolved,
      remember() { previous = { session: sessionId, ratios: resolved.map(item => item.ratio) }; },
    };
  };
}
