import { useSyncExternalStore } from "react";
import { bootTheme, isTheme, THEME_ATTRIBUTE, THEME_COLORS, THEME_STORAGE_KEY, type Theme } from "./themeBoot";

export type { Theme };

const listeners = new Set<() => void>();
let theme: Theme | null = null;

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

/** Keeps theme-color in step with the header. The browser paints the
 *  installed window's caption buttons in this colour. */
function syncThemeColor(next: Theme) {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLORS[next]);
}

function setTheme(next: Theme, persist: boolean) {
  theme = next;
  document.documentElement.dataset[THEME_ATTRIBUTE] = next;
  syncThemeColor(next);
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // A blocked storage must not stop the toggle from working.
    }
  }
  for (const listener of listeners) listener();
}

/** The theme in use. index.html sets the attribute before the first paint. */
export function currentTheme(): Theme {
  if (!theme) {
    const attribute = document.documentElement.dataset[THEME_ATTRIBUTE];
    theme = isTheme(attribute) ? attribute : bootTheme(THEME_STORAGE_KEY);
  }
  return theme;
}

if (typeof document !== "undefined") syncThemeColor(currentTheme());

export function toggleTheme() {
  setTheme(currentTheme() === "dark" ? "light" : "dark", true);
}

/** A change in one tab should reach the others, which cache the theme. */
export function watchStoredTheme() {
  window.addEventListener("storage", (event) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    const next = isTheme(event.newValue) ? event.newValue : null;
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
