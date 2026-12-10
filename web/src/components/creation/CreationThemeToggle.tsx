"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

export type CreationThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "zhaixing.creation.theme";
const THEME_EVENT = "zhaixing-creation-theme";

function readStoredTheme(): CreationThemeMode {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function subscribeTheme(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(THEME_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(THEME_EVENT, onChange);
  };
}

export function setCreationTheme(next: CreationThemeMode) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    /* Ignore storage quota/privacy mode errors; DOM dataset still updates. */
  }
  document.documentElement.dataset.creationMode = next;
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function useCreationTheme(): CreationThemeMode {
  const mode = useSyncExternalStore<CreationThemeMode>(subscribeTheme, readStoredTheme, () => "light");
  useEffect(() => {
    document.documentElement.dataset.creationMode = mode;
  }, [mode]);
  return mode;
}

export function CreationThemeToggle({
  className,
  variant = "icon",
}: {
  className?: string;
  variant?: "icon" | "row";
}) {
  const mode = useCreationTheme();
  const isDark = mode === "dark";
  const label = isDark ? "切换到浅色棉纸" : "切换到深色炭墨";

  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      onClick={() => setCreationTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
      {variant === "row" && <span>{isDark ? "深色炭墨" : "浅色棉纸"}</span>}
    </button>
  );
}
