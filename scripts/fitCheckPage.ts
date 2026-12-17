/**
 * Browser half of scripts/fitCheck.ts.
 *
 * Renders the real editor component (`PageView`) in headless Chrome, measures
 * every text frame that shrink-to-fit reduces, and puts each one beside the
 * same frame cropped from the PNG export. Bun bundles this file for the
 * browser; nothing in the app imports it.
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PageView } from "../src/components/PageView";
import { exportPagePng } from "../src/export/png";
import { importPub } from "../src/format/pub/index";
import { canvasPast, isCut, TOO_TALL_PT, type FrameCheck, type PageCheck } from "../src/format/fitReport";
import { fitText, objectTextMetrics, runFont, runSize } from "../src/format/textRender";
import { exclusionsForText } from "../src/format/textWrap";
import { parseRichText } from "../src/model/html";
import type { Doc, Page, TextObject } from "../src/model/types";

interface SheetResult {
  width: number;
  height: number;
  shrunk: number;
  overflows: number;
  wide: number;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let current: Doc | null = null;

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function twoFrames(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function domLineWidths(el: HTMLElement): number[] {
  const rows = new Map<number, { top: number; left: number; right: number }>();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (!rect.width) continue;
      const key = Math.round(rect.top / 3);
      const row = rows.get(key);
      if (!row) rows.set(key, { top: rect.top, left: rect.left, right: rect.right });
      else {
        row.left = Math.min(row.left, rect.left);
        row.right = Math.max(row.right, rect.right);
      }
    }
  }
  return [...rows.values()]
    .sort((a, b) => a.top - b.top)
    .map((row) => Math.round((row.right - row.left) * 10) / 10);
}

/**
 * The widest DOM line, and how far the rightmost one passes the frame's own
 * text area. The body's own right edge is not enough: a flex item does not
 * shrink below its widest unbreakable piece, one character, so a glyph wider
 * than the column grows the body past the frame and the frame's
 * `overflow: hidden` then cuts the text at its edge.
 */
function domOverflow(el: HTMLElement, contentRight: number): { widest: number; pastRight: number } {
  let widest = 0;
  let past = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (!rect.width) continue;
      widest = Math.max(widest, rect.width);
      past = Math.max(past, rect.right - contentRight);
    }
  }
  return {
    widest: Math.round(widest * 10) / 10,
    pastRight: Math.round(Math.max(0, past) * 10) / 10,
  };
}

/** The inner edge of the box that clips the text: the frame minus its padding. */
function clipRight(frameEl: HTMLElement, bodyEl: HTMLElement): number {
  const clipEl = bodyEl.parentElement ?? frameEl;
  const rect = clipEl.getBoundingClientRect();
  const style = getComputedStyle(clipEl);
  const padding = Number.parseFloat(style.paddingRight) || 0;
  const border = Number.parseFloat(style.borderRightWidth) || 0;
  return rect.right - padding - border;
}

async function showPage(page: Page): Promise<void> {
  if (!current || !root) throw new Error("No document is loaded.");
  root.render(createElement(PageView, { doc: current, page, scale: 1 }));
  await twoFrames();
  await document.fonts.ready.catch(() => undefined);
  await twoFrames();
}

async function measure(input: { pubBase64: string; fileName: string }): Promise<{ pageW: number; pageH: number; pages: PageCheck[] }> {
  const { doc } = importPub(bytesFromBase64(input.pubBase64), input.fileName);
  current = doc;
  document.body.replaceChildren();
  host = document.createElement("div");
  host.id = "fit-host";
  host.style.cssText = "position:absolute;left:0;top:0;background:#fff;";
  document.body.appendChild(host);
  root = createRoot(host);
  await document.fonts.ready.catch(() => undefined);

  const pages: PageCheck[] = [];
  for (let index = 0; index < doc.pages.length; index++) {
    const page = doc.pages[index];
    await showPage(page);
    const frames: FrameCheck[] = [];
    for (const obj of page.objects) {
      if (obj.kind !== "text") continue;
      const frameEl = host.querySelector<HTMLElement>(`[data-obj="${CSS.escape(obj.id)}"]`);
      const bodyEl = frameEl?.querySelector<HTMLElement>(".text-body") ?? null;
      if (!frameEl || !bodyEl) continue;
      frames.push(checkOf(obj, frameEl, bodyEl, page));
    }
    pages.push({ index, frames });
  }
  return { pageW: doc.pageW, pageH: doc.pageH, pages };
}

/** Every fact the report needs about one text frame, at the size it paints. */
function checkOf(obj: TextObject, frameEl: HTMLElement, bodyEl: HTMLElement, page: Page): FrameCheck {
  const { colW, columns, boxH } = objectTextMetrics(obj);
  const paragraphs = parseRichText(obj.html, obj.style.align);
  const fitted = fitText(paragraphs, obj, colW, columns, boxH, undefined, exclusionsForText(page, obj));
  const body = bodyEl.getBoundingClientRect();
  const overflow = domOverflow(bodyEl, clipRight(frameEl, bodyEl));
  return {
    id: obj.id,
    name: obj.name,
    x: obj.x,
    y: obj.y,
    w: obj.w,
    h: obj.h,
    setSize: obj.style.fontSize,
    fitScale: fitted.scale,
    shrunk: fitted.scale !== 1,
    pastRight: overflow.pastRight,
    widestLine: overflow.widest,
    canvasPast: canvasPast(fitted.layout, obj),
    boxH,
    canvasHeight: fitted.layout.maxColumnHeight,
    editorHeight: body.height,
    editorFont: Number.parseFloat(getComputedStyle(bodyEl).fontSize),
    lines: fitted.layout.lines.length,
    colW,
    bodyWidth: body.width,
    lineWidths: fitted.layout.lines.map((entry) => entry.line.width),
    domLineWidths: domLineWidths(bodyEl),
    domFont: fontOf(bodyEl),
    canvasFont: firstCanvasFont(fitted),
  };
}

function fontOf(el: HTMLElement): string {
  const run = el.querySelector("span") ?? el;
  const style = getComputedStyle(run);
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

function firstCanvasFont(fitted: ReturnType<typeof fitText>): string {
  const run = fitted.layout.lines[0]?.line.runs[0];
  return run ? runFont(run.run, runSize(run.run, fitted.obj), fitted.obj) : "";
}

function label(css: string, text: string): HTMLElement {
  const node = document.createElement("div");
  node.style.cssText = css;
  node.textContent = text;
  return node;
}

function crop(png: string, frame: FrameCheck, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(frame.w));
  canvas.height = Math.max(1, Math.round(frame.h));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The browser could not create a canvas.");
  const img = new Image();
  img.src = png;
  ctx.drawImage(
    img,
    frame.x * scale,
    frame.y * scale,
    frame.w * scale,
    frame.h * scale,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas;
}

/**
 * Puts each shrunk or too-wide frame's editor DOM beside the same region of
 * the PNG. A frame is shown when either its height or its width is a fault.
 */
async function buildSheet(): Promise<SheetResult> {
  if (!current || !host) throw new Error("No page has been rendered yet.");
  const doc = current;
  const rows: HTMLElement[] = [];
  let shrunk = 0;
  let overflows = 0;
  let wide = 0;
  const pngScale = 2;

  for (let index = 0; index < doc.pages.length; index++) {
    const page = doc.pages[index];
    await showPage(page);
    const png = await exportPagePng(doc, index, pngScale);
    const image = new Image();
    image.src = png;
    await image.decode().catch(() => undefined);

    for (const obj of page.objects) {
      if (obj.kind !== "text") continue;
      const frameEl = host.querySelector<HTMLElement>(`[data-obj="${CSS.escape(obj.id)}"]`);
      const bodyEl = frameEl?.querySelector<HTMLElement>(".text-body") ?? null;
      if (!frameEl || !bodyEl) continue;
      const frame = checkOf(obj, frameEl, bodyEl, page);
      const cut = isCut(frame);
      if (!frame.shrunk && !cut) continue;
      if (frame.shrunk) shrunk++;
      if (cut) wide++;
      if (frame.editorHeight > frame.boxH + TOO_TALL_PT) overflows++;

      const row = document.createElement("div");
      row.style.cssText = "margin-bottom:22px;display:flex;flex-direction:column;gap:6px;";
      row.appendChild(
        label(
          "font:600 13px -apple-system,'Segoe UI',sans-serif;color:#1e1b16",
          `Page ${index + 1} · ${obj.name} · fit ${Math.round(frame.fitScale * 100)}% of ${obj.style.fontSize} px · ` +
            `canvas ${frame.canvasHeight.toFixed(1)} pt · editor ${frame.editorHeight.toFixed(1)} pt · frame ${frame.boxH.toFixed(1)} pt` +
            (cut ? ` · text past the right edge by ${frame.pastRight.toFixed(1)} pt` : ""),
        ),
      );
      const panes = document.createElement("div");
      panes.style.cssText = "display:flex;gap:14px;align-items:stretch;";

      const left = document.createElement("div");
      left.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      left.appendChild(label("font:11px sans-serif;color:#6b655c", "editor (real PageView)"));
      const clone = frameEl.cloneNode(true) as HTMLElement;
      clone.style.cssText += `;position:relative;left:auto;top:auto;transform:none;outline:1px solid #d9d2c6;`;
      clone.style.width = `${obj.w}px`;
      clone.style.height = `${obj.h}px`;
      left.appendChild(clone);

      const right = document.createElement("div");
      right.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      right.appendChild(label("font:11px sans-serif;color:#6b655c", "PNG export (same frame)"));
      const canvas = crop(png, frame, pngScale);
      canvas.style.cssText = "outline:1px solid #d9d2c6;display:block;";
      right.appendChild(canvas);

      panes.appendChild(left);
      panes.appendChild(right);
      row.appendChild(panes);
      rows.push(row);
    }
  }

  const rootEl = document.createElement("div");
  rootEl.style.cssText =
    "position:absolute;left:0;top:0;padding:20px;background:#fff;color:#1e1b16;font-family:-apple-system,'Segoe UI',sans-serif;";
  rootEl.appendChild(label("font:600 18px sans-serif;margin-bottom:4px", "Shrink-to-fit: editor against PNG export"));
  rootEl.appendChild(
    label(
      "font:12px sans-serif;color:#57534b;margin-bottom:18px",
      `${shrunk} shrunk frame${shrunk === 1 ? "" : "s"}; editor content taller than its frame in ${overflows}; ` +
        `text past the right edge in ${wide}.`,
    ),
  );
  for (const row of rows) rootEl.appendChild(row);
  if (!rows.length) rootEl.appendChild(label("font:13px sans-serif", "No frame shrank in this file."));
  document.body.replaceChildren(rootEl);
  await twoFrames();
  const rect = rootEl.getBoundingClientRect();
  return {
    width: Math.ceil(rect.width),
    height: Math.ceil(rect.height),
    shrunk,
    overflows,
    wide,
  };
}

(globalThis as unknown as { __pressworkFit: unknown }).__pressworkFit = { measure, buildSheet };

export {};
