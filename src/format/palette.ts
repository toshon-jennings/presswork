/**
 * Document palette and contrast checks. The palette lists every colour the
 * document paints with; a pair below 4.5:1 is called out because small text
 * can be hard to read.
 */
import type { Doc, SceneObject } from "../model/types";

export interface PaletteEntry {
  color: string;
  count: number;
}

export interface ContrastWarning {
  foreground: string;
  background: string;
  ratio: number;
  page: number;
  objectId: string;
  detail: string;
}

function parseHex(color: string): [number, number, number] | null {
  const value = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/i.exec(value);
  if (short) {
    return [parseInt(short[1] + short[1], 16), parseInt(short[2] + short[2], 16), parseInt(short[3] + short[3], 16)];
  }
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(value);
  if (long) return [parseInt(long[1], 16), parseInt(long[2], 16), parseInt(long[3], 16)];
  return null;
}

function luminance(rgb: [number, number, number]): number {
  const convert = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * convert(rgb[0]) + 0.7152 * convert(rgb[1]) + 0.0722 * convert(rgb[2]);
}

/** WCAG contrast ratio between two hex colours; 1 when either is invalid. */
export function contrastRatio(a: string, b: string): number {
  const left = parseHex(a);
  const right = parseHex(b);
  if (!left || !right) return 1;
  const l1 = luminance(left);
  const l2 = luminance(right);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function colorOf(value: string | undefined): string | null {
  if (!value) return null;
  const rgb = parseHex(value);
  if (!rgb) return null;
  const normalized = `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  return normalized;
}

function addColor(map: Map<string, number>, value: string | undefined): void {
  const color = colorOf(value);
  if (!color) return;
  map.set(color, (map.get(color) ?? 0) + 1);
}

function pageBackground(doc: Doc, page: Doc["pages"][number]): string {
  return colorOf(page.background) ?? colorOf(doc.pageBackground) ?? "#ffffff";
}

function objectBackground(obj: SceneObject, fallback: string): string {
  if (obj.kind === "text" && obj.fill.type === "solid") return colorOf(obj.fill.color) ?? fallback;
  if (obj.kind === "shape" && obj.fill.type === "solid") return colorOf(obj.fill.color) ?? fallback;
  if (obj.kind === "table" && obj.fill.type === "solid") return colorOf(obj.fill.color) ?? fallback;
  return fallback;
}

function htmlColors(html: string): string[] {
  const out: string[] = [];
  const re = /color\s*:\s*(#[0-9a-f]{3,8})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const normalized = colorOf(match[1]);
    if (normalized && !out.includes(normalized)) out.push(normalized);
  }
  return out;
}

export function documentPalette(doc: Doc): PaletteEntry[] {
  const counts = new Map<string, number>();
  addColor(counts, doc.pageBackground);
  for (const page of doc.pages) {
    addColor(counts, page.background);
    for (const obj of page.objects) {
      addColor(counts, obj.shadow.enabled ? obj.shadow.color : undefined);
      if (obj.kind === "text") {
        addColor(counts, obj.style.color);
        for (const color of htmlColors(obj.html)) addColor(counts, color);
        addColor(counts, obj.fill.type === "solid" ? obj.fill.color : undefined);
      } else if (obj.kind === "shape") {
        addColor(counts, obj.fill.type === "solid" ? obj.fill.color : undefined);
        addColor(counts, obj.fill.type === "gradient" ? obj.fill.color2 : undefined);
      } else if (obj.kind === "table") {
        addColor(counts, obj.fill.type === "solid" ? obj.fill.color : undefined);
        for (const cell of obj.cells) {
          addColor(counts, cell.fill);
          for (const color of htmlColors(cell.html)) addColor(counts, color);
        }
      }
      if (obj.kind !== "image" && obj.stroke.enabled) addColor(counts, obj.stroke.color);
    }
  }
  return [...counts.entries()]
    .map(([color, count]) => ({ color, count }))
    .sort((a, b) => b.count - a.count || a.color.localeCompare(b.color));
}

/** Text colours that sit below 4.5:1 on their own background. */
export function lowContrastPairs(doc: Doc): ContrastWarning[] {
  const out: ContrastWarning[] = [];
  const seen = new Set<string>();
  const check = (
    objectId: string,
    pageNo: number,
    bg: string,
    colors: string[],
    prefix: string,
  ) => {
    for (const fg of new Set(colors)) {
      const ratio = contrastRatio(fg, bg);
      if (ratio >= 4.5) continue;
      const key = `${objectId}:${fg}:${bg}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        foreground: fg,
        background: bg,
        ratio,
        page: pageNo,
        objectId,
        detail: `${prefix} ${fg} on ${bg} is ${ratio.toFixed(1)}:1 (below 4.5:1) on page ${pageNo}.`,
      });
    }
  };
  doc.pages.forEach((page, pageIndex) => {
    const pageBg = pageBackground(doc, page);
    for (const obj of page.objects) {
      if (obj.kind === "text") {
        const bg = objectBackground(obj, pageBg);
        const colors: string[] = [];
        const base = colorOf(obj.style.color);
        if (base) colors.push(base);
        colors.push(...htmlColors(obj.html));
        check(obj.id, pageIndex + 1, bg, colors, "Text");
      } else if (obj.kind === "table") {
        const tableBg = objectBackground(obj, pageBg);
        for (const cell of obj.cells) {
          const bg = colorOf(cell.fill) ?? tableBg;
          const colors: string[] = [];
          const base = colorOf(cell.style.color);
          if (base) colors.push(base);
          colors.push(...htmlColors(cell.html));
          check(obj.id, pageIndex + 1, bg, colors, "Table text");
        }
      }
    }
  });
  return out;
}
