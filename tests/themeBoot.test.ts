import { describe, expect, test } from "bun:test";
import {
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  isTheme,
  themeBootScript,
} from "../src/lib/themeBoot";

describe("theme boot", () => {
  test("accepts light and dark only", () => {
    expect(isTheme("light")).toBe(true);
    expect(isTheme("dark")).toBe(true);
    expect(isTheme("sepia")).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  test("the pre-paint script carries the shared key and attribute", () => {
    const script = themeBootScript();
    expect(script).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(script).toContain(JSON.stringify(THEME_ATTRIBUTE));
  });
});
