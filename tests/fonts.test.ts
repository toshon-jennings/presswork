/**
 * Which family stands in for a requested font, in the editor and in the PDF.
 *
 * The mapping itself is a rule of thumb read from the name. These tests hold
 * the rule and the promise that a substitution is always visible.
 */
import { describe, expect, test } from "bun:test";
import { SHIPPED_FAMILIES, closestFamily, familyUse, shippedFamily } from "../src/model/fonts";
import { FONT_CHOICES, fontStack } from "../src/model/types";

describe("closest family", () => {
  test("a shipped family stays itself, whatever the case or quotes", () => {
    for (const name of SHIPPED_FAMILIES) {
      expect(shippedFamily(name)).toBe(name);
      expect(closestFamily(name)).toBe(name);
    }
    expect(closestFamily("  source serif 4 ")).toBe("Source Serif 4");
    expect(closestFamily('"Space Mono"')).toBe("Space Mono");
  });

  test("an unknown sans is drawn in Inter", () => {
    expect(closestFamily("Arial")).toBe("Inter");
    expect(closestFamily("Gill Sans MT")).toBe("Inter");
    expect(closestFamily("Helvetica Neue")).toBe("Inter");
    expect(closestFamily("Calibri")).toBe("Inter");
    expect(closestFamily("Century Gothic")).toBe("Inter");
    expect(closestFamily("Franklin Gothic Book")).toBe("Inter");
  });

  test("an unknown serif is drawn in Source Serif 4", () => {
    expect(closestFamily("Times New Roman")).toBe("Source Serif 4");
    expect(closestFamily("Georgia")).toBe("Source Serif 4");
    expect(closestFamily("Garamond")).toBe("Source Serif 4");
    expect(closestFamily("Rockwell")).toBe("Source Serif 4");
    expect(closestFamily("Book Antiqua")).toBe("Source Serif 4");
  });

  test("a mono, a heavy and a display face keep their shape", () => {
    expect(closestFamily("Courier New")).toBe("Space Mono");
    expect(closestFamily("Consolas")).toBe("Space Mono");
    expect(closestFamily("Lucida Console")).toBe("Space Mono");
    expect(closestFamily("Impact")).toBe("Archivo Black");
    expect(closestFamily("Arial Black")).toBe("Archivo Black");
    expect(closestFamily("Bodoni MT")).toBe("Playfair Display");
    expect(closestFamily("Copperplate Gothic Bold")).toBe("Playfair Display");
  });

  test("a name that says nothing still gets a family", () => {
    expect(closestFamily("")).toBe("Inter");
    expect(closestFamily("Untitled Font")).toBe("Inter");
  });

  test("a substitution is always reported", () => {
    expect(familyUse("Inter")).toEqual({ family: "Inter", used: "Inter", substituted: false });
    expect(familyUse("Gill Sans MT")).toEqual({ family: "Gill Sans MT", used: "Inter", substituted: true });
  });
});

describe("font stacks", () => {
  test("a family the app ships keeps its own stack", () => {
    for (const choice of FONT_CHOICES.filter((f) => SHIPPED_FAMILIES.includes(f.name))) {
      expect(fontStack(choice.name)).toBe(choice.stack);
    }
  });

  test("an unknown family falls back to the closest shipped one, not to a generic", () => {
    // The real family still comes first, so an installed copy is used as it is.
    expect(fontStack("Gill Sans MT")).toBe("'Gill Sans MT', Inter, -apple-system, Segoe UI, sans-serif");
    expect(fontStack("Bodoni MT")).toContain("'Playfair Display'");
    expect(fontStack("Consolas")).toContain("'Space Mono'");
    expect(fontStack("Untitled Font")).toContain("Inter");
  });
});
