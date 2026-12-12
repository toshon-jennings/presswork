import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

const STORAGE_KEY = "presswork.theme.v1";
const listeners = new Set<() => void>();
let theme: Theme | null = null;

function prefersDark(): boolean {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

function setTheme(next: Theme, persist: boolean) {
  theme = next;
  document.documentElement.dataset.theme = next;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // A blocked storage must not stop the toggle from working.
    }
  }
  for (const listener of listeners) listener();
}

/** The theme in use. index.html sets the attribute before the first paint. */
export function currentTheme(): Theme {
  if (!theme) {
    const attribute = document.documentElement.dataset.theme;
    theme = attribute === "dark" || attribute === "light" ? attribute : storedTheme() ?? (prefersDark() ? "dark" : "light");
  }
  return theme;
}

export function toggleTheme() {
  setTheme(currentTheme() === "dark" ? "light" : "dark", true);
}

/** A change in one tab should reach the others, which cache the theme. */
export function watchStoredTheme() {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = event.newValue === "dark" || event.newValue === "light" ? event.newValue : null;
    if (next && next !== currentTheme()) setTheme(next, false);
  });
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => "light" as Theme);
}

/** Follow the operating system until the reader picks a theme of their own. */
export function watchSystemTheme() {
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (!media) return;
  media.addEventListener("change", (event) => {
    if (!storedTheme()) setTheme(event.matches ? "dark" : "light", false);
  });
}
