/**
 * Checks a document before PDF export, using the same page range, bleed and
 * crop marks the export dialog will use. The checks are deliberately plain:
 * overflowing text, low-resolution pictures, content near the trim edge,
 * empty pages and fonts that are not shipped.
 */
import { parseRichText } from "../model/html";
import { familyUse, localFamily } from "../model/fonts";
import type { Doc, Page, SceneObject } from "../model/types";
import { objectTextMetrics, fitText } from "./textRender";
import { canvasPast } from "./fitReport";
import { exclusionsForText } from "./textWrap";
import { cellObjects } from "./tableLayout";
import { fieldContext, resolveFields } from "./fields";

export type PreflightKind = "overflow" | "picture" | "margin" | "empty" | "font" | "bleed";

export interface PreflightIssue {
  kind: PreflightKind;
  severity: "warning" | "error";
  page: number | null;
  objectId?: string;
  message: string;
}

export interface PreflightOptions {
  /** 1-based page numbers; all pages when omitted. */
  pages?: number[];
  /** Bleed on every side, in points. */
  bleed?: number;
  cropMarks?: boolean;
}

const SAFE_EDGE_PT = 9; // 0.125 in
const MIN_PPI = 150;
const MIN_MARGIN_PT = 18; // 0.25 in
const MIN_MARK_BLEED_PT = (4 / 25.4) * 72;

/** Reads pixel dimensions from a PNG, JPEG, GIF, BMP or WebP data URL. */
export function imagePixelSize(src: string): { w: number; h: number } | null {
  if (!src.startsWith("data:image/")) return null;
  const comma = src.indexOf(",");
  if (comma < 0 || !/;base64/i.test(src.slice(0, comma))) return null;
  let bytes: Uint8Array;
  try {
    const binary = atob(src.slice(comma + 1, comma + 1 + 512 * 1024));
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  } catch {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    return w && h ? { w, h } : null;
  }
  if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const w = view.getUint16(6, true);
    const h = view.getUint16(8, true);
    return w && h ? { w, h } : null;
  }
  if (bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const w = view.getInt32(18, true);
    const h = Math.abs(view.getInt32(22, true));
    return w > 0 && h > 0 ? { w, h } : null;
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at += 1;
        continue;
      }
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xc3) {
        const h = view.getUint16(at + 5, false);
        const w = view.getUint16(at + 7, false);
        return w && h ? { w, h } : null;
      }
      if (marker === 0xd8 || marker === 0xd9) {
        at += 2;
        continue;
      }
      const length = view.getUint16(at + 2, false);
      if (length < 2) break;
      at += 2 + length;
    }
    return null;
  }
  if (bytes.length >= 30 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF" && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP") {
    const kind = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (kind === "VP8X" && bytes.length >= 30) {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { w, h };
    }
  }
  return null;
}

function fontFamilies(html: string): string[] {
  const out: string[] = [];
  const re = /font-family\s*:\s*([^;"']+)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const name = match[1].split(",")[0].trim().replace(/^["']|["']$/g, "");
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

function objectBounds(obj: SceneObject): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: obj.x, y1: obj.y, x2: obj.x + obj.w, y2: obj.y + obj.h };
}

export function preflightDoc(doc: Doc, opts: PreflightOptions = {}): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const pageNumbers = (opts.pages?.length ? opts.pages : doc.pages.map((_, i) => i + 1)).filter(
    (page) => page >= 1 && page <= doc.pages.length,
  );
  const bleed = Math.max(0, opts.bleed ?? 0);
  const substitutedFonts = new Set<string>();

  const checkFont = (family: string) => {
    if (!family) return;
    const use = familyUse(family);
    if (!use.substituted) return;
    if (localFamily(family)) return;
    if (substitutedFonts.has(family)) return;
    substitutedFonts.add(family);
    issues.push({
      kind: "font",
      severity: "warning",
      page: null,
      message: `Font ${use.family} is not shipped with Presswork; the closest family (${use.used}) is used. Line breaks can differ.`,
    });
  };

  if (opts.cropMarks && bleed < MIN_MARK_BLEED_PT) {
    issues.push({
      kind: "bleed",
      severity: "warning",
      page: null,
      message: "Crop marks need a bleed of 4 mm or more on every side.",
    });
  }
  if (
    doc.margins.top < MIN_MARGIN_PT ||
    doc.margins.bottom < MIN_MARGIN_PT ||
    doc.margins.left < MIN_MARGIN_PT ||
    doc.margins.right < MIN_MARGIN_PT
  ) {
    issues.push({
      kind: "margin",
      severity: "warning",
      page: null,
      message: "Page margins are under 0.25 in; content close to the edge may be cut when trimmed.",
    });
  }

  for (const pageNo of pageNumbers) {
    const page: Page | undefined = doc.pages[pageNo - 1];
    if (!page) continue;
    const ctx = fieldContext(doc, pageNo - 1);
    if (!page.objects.length) {
      issues.push({
        kind: "empty",
        severity: "warning",
        page: pageNo,
        message: `Page ${pageNo} is empty. Remove it or add content before export.`,
      });
      continue;
    }

    for (const obj of page.objects) {
      checkFont(obj.kind === "text" ? obj.style.fontFamily : obj.kind === "table" ? obj.cells[0]?.style.fontFamily ?? "" : "");
      if (obj.kind === "text") {
        for (const family of fontFamilies(obj.html)) checkFont(family);
        const html = resolveFields(obj.html, ctx);
        const metrics = objectTextMetrics(obj);
        const fitted = fitText(
          parseRichText(html, obj.style.align),
          obj,
          metrics.colW,
          metrics.columns,
          metrics.boxH,
          undefined,
          exclusionsForText(page, obj),
        );
        if (fitted.clipped) {
          issues.push({
            kind: "overflow",
            severity: "error",
            page: pageNo,
            objectId: obj.id,
            message: `Text in ${obj.name || "a text box"} is too tall for its frame and is clipped on page ${pageNo}.`,
          });
        } else if (canvasPast(fitted.layout, obj) > 1) {
          issues.push({
            kind: "overflow",
            severity: "warning",
            page: pageNo,
            objectId: obj.id,
            message: `Text in ${obj.name || "a text box"} draws past its right edge on page ${pageNo}.`,
          });
        }
      } else if (obj.kind === "table") {
        let clippedCells = 0;
        let wideCells = 0;
        for (const cell of obj.cells) {
          checkFont(cell.style.fontFamily);
          for (const family of fontFamilies(cell.html)) checkFont(family);
        }
        for (const cellObj of cellObjects(obj)) {
          const metrics = objectTextMetrics(cellObj);
          const fitted = fitText(
            parseRichText(resolveFields(cellObj.html, ctx), cellObj.style.align),
            cellObj,
            metrics.colW,
            metrics.columns,
            metrics.boxH,
          );
          if (fitted.clipped) clippedCells += 1;
          else if (canvasPast(fitted.layout, cellObj) > 1) wideCells += 1;
        }
        if (clippedCells > 0) {
          issues.push({
            kind: "overflow",
            severity: "error",
            page: pageNo,
            objectId: obj.id,
            message: `${clippedCells} table cell${clippedCells === 1 ? "" : "s"} in ${obj.name || "a table"} clip their text on page ${pageNo}.`,
          });
        }
        if (wideCells > 0) {
          issues.push({
            kind: "overflow",
            severity: "warning",
            page: pageNo,
            objectId: obj.id,
            message: `${wideCells} table cell${wideCells === 1 ? "" : "s"} in ${obj.name || "a table"} draw past the right edge on page ${pageNo}.`,
          });
        }
      } else if (obj.kind === "image") {
        const pixels = imagePixelSize(obj.src);
        if (pixels && obj.w > 0 && obj.h > 0) {
          const ppi = Math.min(pixels.w / (obj.w / 72), pixels.h / (obj.h / 72));
          if (ppi < MIN_PPI) {
            issues.push({
              kind: "picture",
              severity: "warning",
              page: pageNo,
              objectId: obj.id,
              message: `Picture ${obj.name || ""} prints at ${Math.round(ppi)} ppi on page ${pageNo} (below ${MIN_PPI} ppi).`.replace(/\s+/g, " "),
            });
          }
        }
      }

      const bounds = objectBounds(obj);
      if (bounds.x1 < -1 || bounds.y1 < -1 || bounds.x2 > doc.pageW + 1 || bounds.y2 > doc.pageH + 1) {
        issues.push({
          kind: "margin",
          severity: "error",
          page: pageNo,
          objectId: obj.id,
          message: `${obj.name || "An object"} extends past the page edge on page ${pageNo}.`,
        });
      } else if (
        bleed <= 0 &&
        (bounds.x1 < SAFE_EDGE_PT ||
          bounds.y1 < SAFE_EDGE_PT ||
          bounds.x2 > doc.pageW - SAFE_EDGE_PT ||
          bounds.y2 > doc.pageH - SAFE_EDGE_PT)
      ) {
        issues.push({
          kind: "margin",
          severity: "warning",
          page: pageNo,
          objectId: obj.id,
          message: `${obj.name || "An object"} is within 0.125 in of the page edge on page ${pageNo}; add a bleed or move it inside the margin.`,
        });
      }
    }
  }

  return issues;
}

export function preflightSummary(issues: PreflightIssue[]): string {
  if (!issues.length) return "No problems found.";
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.length - errors;
  const parts: string[] = [];
  if (errors) parts.push(`${errors} error${errors === 1 ? "" : "s"}`);
  if (warnings) parts.push(`${warnings} warning${warnings === 1 ? "" : "s"}`);
  return parts.join(", ");
}
