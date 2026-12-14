"use client";

import styles from "./library.module.css";

export const PAGE_SIZE = 20;

export function pageNumber(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return Number.isInteger(page) && page > 0 && page <= 1_000_000 ? page : 1;
}

export function changeFilters(values: Record<string, string>, replace = false) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href === location.href) return;
  url.searchParams.delete("page");
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
}

function goToPage(page: number, replace = false) {
  const url = new URL(location.href);
  if (page === 1) url.searchParams.delete("page");
  else url.searchParams.set("page", String(page));
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  window.scrollTo({ top: 0, behavior: "instant" });
}

export function correctPage(page: number, total: number) {
  const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (page <= last) return false;
  goToPage(last, true);
  return true;
}

export function Pagination({page, total}: {page:number; total:number}) {
  const last = Math.ceil(total / PAGE_SIZE);
  if (last < 2) return null;
  const indexes = [1, page - 1, page, page + 1, last]
    .filter((value, i, all) => value >= 1 && value <= last && all.indexOf(value) === i);
  return (
    <nav className={styles.pagination} aria-label="分页">
      <button type="button" disabled={page <= 1} onClick={() => goToPage(page - 1)}>上一页</button>
      {indexes.map((value, i) => (
        <span key={value}>
          {i > 0 && value > indexes[i-1] + 1 && <span aria-hidden="true">…</span>}
          <button type="button" aria-current={value === page ? "page" : undefined}
            onClick={() => goToPage(value)}>{value}</button>
        </span>
      ))}
      <button type="button" disabled={page >= last} onClick={() => goToPage(page + 1)}>下一页</button>
    </nav>
  );
}
