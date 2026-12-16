import type { Data, Draft } from "@/lib/api/creation";

export type DraftContent = Pick<Draft, "name" | "data">;
export type WorkingBuffer = DraftContent & { revision: number; base?: DraftContent };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Ordered lists are one edit. Reference identity, metadata and content also move together.
const referenceFields = ["source", "reference", "referenceId", "referenceMeta", "referenceTitle", "referenceTags"] as const;

export function mergeDraft(
  base: DraftContent | undefined,
  local: DraftContent,
  latest: Draft,
  preferLocal = false,
): Draft | null {
  if (!base) return preferLocal ? { ...latest, name: local.name, data: local.data } : null;
  let overlap = false;
  function choose<T>(before: T, mine: T, theirs: T): T {
    if (same(before, mine)) return theirs;
    if (!same(before, theirs) && !same(mine, theirs)) overlap = true;
    return mine;
  }
  function mergeFields<T extends object>(before: T, mine: T, theirs: T, skip: readonly string[]) {
    const merged = { ...theirs };
    for (const key of Object.keys({ ...before, ...mine, ...theirs }) as (keyof T)[]) {
      if (!skip.includes(String(key))) merged[key] = choose(before[key], mine[key], theirs[key]);
    }
    return merged;
  }
  const name = choose(base.name, local.name, latest.name);
  const data = mergeFields(base.data, local.data, latest.data, ["settings"]);
  const settings = mergeFields(base.data.settings, local.data.settings, latest.data.settings, referenceFields);
  const reference = (value: Data) => Object.fromEntries(referenceFields.map(k => [k, value.settings[k]]));
  data.settings = Object.assign(settings, choose(reference(base.data), reference(local.data), reference(latest.data)));
  if (overlap && !preferLocal) return null;
  if (name === latest.name && same(data, latest.data)) return latest;
  return { ...latest, name, data };
}
