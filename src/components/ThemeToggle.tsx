import { Icon } from "./Icon";
import { toggleTheme, useTheme } from "../lib/theme";

/** Switches the interface between the light and dark palette. */
export function ThemeToggle({ className }: { className: string }) {
  const dark = useTheme() === "dark";
  const label = `Switch to ${dark ? "light" : "dark"} mode`;
  return (
    <button type="button" className={className} title={label} aria-label={label} aria-pressed={dark} onClick={toggleTheme}>
      <Icon name={dark ? "sun" : "moon"} size={16} />
    </button>
  );
}
