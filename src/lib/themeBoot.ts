export type Theme = "light" | "dark";

/** The saved theme. One name for the app, index.html and other tabs. */
export const THEME_STORAGE_KEY = "presswork.theme.v1";

/** The attribute on <html> that the CSS reads. */
export const THEME_ATTRIBUTE = "theme";

/** The header surface for each theme. Keep it equal to --surface in styles.css;
 *  the browser paints the installed window's caption buttons in this colour. */
export const THEME_COLORS: Record<Theme, string> = {
  light: "#fbf8f2",
  dark: "#1c1a15",
};

export function isTheme(value: unknown): value is Theme {
  return value === "dark" || value === "light";
}

/**
 * The one place that picks the theme: a saved choice first, then the system
 * setting, then light.
 *
 * vite.config.ts copies this function's text into index.html so it can run
 * before the first paint. Keep it self-contained: no imports, no calls to other
 * functions and no module constants. Every value comes in as an argument.
 */
export function bootTheme(storageKey: string): "light" | "dark" {
  var stored: string | null = null;
  try {
    stored = window.localStorage.getItem(storageKey);
  } catch (error) {
    stored = null;
  }
  var systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  return stored === "dark" || stored === "light" ? stored : systemDark ? "dark" : "light";
}

/** The pre-paint script that vite.config.ts puts into index.html. */
export function themeBootScript(): string {
  return [
    "(function () {",
    `  var theme = (${bootTheme.toString()})(${JSON.stringify(THEME_STORAGE_KEY)});`,
    `  document.documentElement.dataset[${JSON.stringify(THEME_ATTRIBUTE)}] = theme;`,
    `  var meta = document.querySelector('meta[name="theme-color"]');`,
    `  if (meta) meta.setAttribute("content", theme === "dark" ? ${JSON.stringify(THEME_COLORS.dark)} : ${JSON.stringify(THEME_COLORS.light)});`,
    "})();",
  ].join("\n");
}
