import { fontStack, type Align, type TextObject } from "../model/types";
import type { TextParagraph, TextRun } from "../model/html";
import { wrapRuns, type PlacedLine } from "./textLayout";

let cachedCtx: CanvasRenderingContext2D | null | undefined;

/** A canvas used only for measuring the same fonts the editor paints with. */
export function metricsContext(): CanvasRenderingContext2D | null {
  if (cachedCtx !== undefined) return cachedCtx;
  if (typeof document !== "undefined") {
    cachedCtx = document.createElement("canvas").getContext("2d");
    return cachedCtx;
  }
  // An import worker has no document but can still measure with a canvas, so
  // the text it flows across linked frames matches the page.
  if (typeof OffscreenCanvas !== "undefined") {
    cachedCtx = new OffscreenCanvas(1, 1).getContext("2d") as unknown as CanvasRenderingContext2D | null;
    return cachedCtx;
  }
  cachedCtx = null;
  return null;
}

export function runSize(run: TextRun, obj: TextObject): number {
  return run.size ?? obj.style.fontSize;
}

export function runFont(run: TextRun, size: number, obj: TextObject): string {
  const bold = run.bold || obj.style.bold;
  const italic = run.italic || obj.style.italic;
  return `${italic ? "italic " : ""}${bold ? "700 " : ""}${size}px ${fontStack(run.family ?? obj.style.fontFamily)}`;
}

export function baseFont(obj: TextObject, size = obj.style.fontSize): string {
  return `${obj.style.italic ? "italic " : ""}${obj.style.bold ? "700 " : ""}${size}px ${fontStack(obj.style.fontFamily)}`;
}

export function runLetterSpacing(run: TextRun, obj: TextObject): number {
  return run.letterSpacing ?? obj.style.letterSpacing ?? 0;
}

export function measureRun(ctx: CanvasRenderingContext2D, text: string, run: TextRun, obj: TextObject): number {
  const size = runSize(run, obj);
  ctx.font = runFont(run, size, obj);
  setCanvasLetterSpacing(ctx, runLetterSpacing(run, obj));
  return ctx.measureText(text).width;
}

export function setCanvasLetterSpacing(ctx: CanvasRenderingContext2D, spacing: number): void {
  try {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing || 0}px`;
  } catch {
    // Older browsers ignore tracking rather than failing the whole export.
  }
}

/**
 * Places the alphabetic baseline inside a CSS line box the way the browser
 * does: half the leading above the font's ascent. The old fixed 0.78em
 * estimate made exported text sit high and drift over long paragraphs.
 */
export function baselineOffset(ctx: CanvasRenderingContext2D, font: string, size: number, lineHeight: number): number {
  ctx.font = font;
  const metrics = ctx.measureText("Hxg");
  const ascent = metrics.fontBoundingBoxAscent || size * 0.8;
  const descent = metrics.fontBoundingBoxDescent || size * 0.2;
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

export interface LaidLine {
  line: PlacedLine;
  align: Align;
  size: number;
  /** Height of the line box in document units. */
  lineHeight: number;
  ascent: number;
  descent: number;
  /** Space above this line; only the first line of a paragraph has any. */
  spaceBefore: number;
  spaceAfter: number;
  /** Horizontal offset from the column's left edge, after paragraph indents. */
  xOffset: number;
  /** Width available to this line after paragraph indents. */
  width: number;
  lastInPara: boolean;
  justify: boolean;
  spaces: number;
}

export interface TextLayout {
  lines: LaidLine[];
  heights: number[];
  columns: number;
  colW: number;
  colForLine: number[];
  columnHeights: number[];
  maxColumnHeight: number;
  totalHeight: number;
}

function countSpaces(line: PlacedLine): number {
  let spaces = 0;
  for (const placed of line.runs) {
    const matches = placed.text.match(/ /g);
    if (matches) spaces += matches.length;
  }
  return spaces;
}

/**
 * A browser rounds each glyph advance to 1/64 px when it lays out HTML, so a
 * line can be up to about half a point wider on screen than the canvas
 * measures it. Wrap this much inside the column, or the editor breaks a line
 * the export keeps whole and the frame clips one line the PNG does not.
 */
function wrapSafety(colW: number): number {
  return 0.5 + colW * 0.001;
}

/**
 * Wraps each paragraph at the column width, records per-paragraph line-height
 * and space-after, then distributes the lines across balanced columns.
 */
export function layoutText(
  paragraphs: TextParagraph[],
  obj: TextObject,
  colW: number,
  columns: number,
): TextLayout {
  const ctx = metricsContext();
  const lines: LaidLine[] = [];
  const measure = (text: string, run: TextRun) =>
    ctx ? measureRun(ctx, text, run, obj) : text.length * (run.size ?? obj.style.fontSize) * 0.5;

  for (const para of paragraphs) {
    const left = Math.max(0, para.leftIndent);
    const right = Math.max(0, para.rightIndent);
    const available = Math.max(20, colW - left - right);
    // Break lines a little early, but keep the full width for alignment.
    const wrapWidth = Math.max(20, available - wrapSafety(colW));
    const firstIndent = para.firstLineIndent;
    const firstWidth = Math.max(20, wrapWidth - firstIndent);
    const wrapped: PlacedLine[] = para.runs.length
      ? wrapRuns(para.runs, wrapWidth, measure, firstWidth)
      : [{ runs: [], width: 0, hard: true }];
    // A missing multiplier would make every height NaN and break both the
    // overflow report and the fit search, so fall back to the editor's default.
    const factor = para.lineHeight ?? obj.style.lineHeight ?? 1.35;
    wrapped.forEach((line, index) => {
      const size = line.runs.length
        ? Math.max(obj.style.fontSize, ...line.runs.map((r) => r.run.size ?? obj.style.fontSize))
        : obj.style.fontSize;
      const last = index === wrapped.length - 1;
      const first = index === 0;
      let ascent = size * 0.8;
      let descent = size * 0.2;
      if (ctx) {
        const main = line.runs.length
          ? line.runs.reduce((best, current) => (runSize(current.run, obj) > runSize(best.run, obj) ? current : best))
          : null;
        ctx.font = main ? runFont(main.run, size, obj) : baseFont(obj, size);
        const metrics = ctx.measureText("Hxg");
        ascent = metrics.fontBoundingBoxAscent || ascent;
        descent = metrics.fontBoundingBoxDescent || descent;
      }
      // CSS advances by the specified line-height even when the font's ink box
      // is taller; the glyphs simply overflow the line box. "Exactly" spacing
      // from Publisher is an absolute length, not a multiple.
      const lineHeight =
        para.lineHeightPt && para.lineHeightPt > 0 ? para.lineHeightPt : size * factor;
      lines.push({
        line,
        align: para.align,
        size,
        lineHeight,
        ascent,
        descent,
        spaceBefore: first ? Math.max(0, para.spaceBefore) : 0,
        spaceAfter: last ? Math.max(0, para.spaceAfter) : 0,
        xOffset: left + (first ? firstIndent : 0),
        width: Math.max(1, available - (first ? firstIndent : 0)),
        lastInPara: last,
        justify: para.align === "justify" && !last && !line.hard,
        spaces: countSpaces(line),
      });
    });
  }

  const heights = lines.map((entry) => entry.spaceBefore + entry.lineHeight + entry.spaceAfter);
  const totalHeight = heights.reduce((a, b) => a + b, 0);
  const count = Math.max(1, columns);
  const colForLine: number[] = [];
  const columnHeights = new Array(count).fill(0);
  if (count === 1) {
    for (let i = 0; i < lines.length; i++) {
      colForLine.push(0);
      columnHeights[0] += heights[i];
    }
  } else {
    const perColumn = totalHeight / count;
    let column = 0;
    let used = 0;
    for (let i = 0; i < lines.length; i++) {
      if (column < count - 1 && used > 0 && used + heights[i] / 2 > perColumn) {
        column += 1;
        used = 0;
      }
      colForLine.push(column);
      used += heights[i];
      columnHeights[column] += heights[i];
    }
  }

  return {
    lines,
    heights,
    columns: count,
    colW,
    colForLine,
    columnHeights,
    maxColumnHeight: Math.max(0, ...columnHeights),
    totalHeight,
  };
}

export function lineBaseline(entry: LaidLine): number {
  return entry.spaceBefore + (entry.lineHeight - (entry.ascent + entry.descent)) / 2 + entry.ascent;
}

export function lineStartX(entry: LaidLine, colX: number): number {
  const x = colX + entry.xOffset;
  const width = Math.max(0, entry.width);
  if (entry.align === "center") return x + (width - entry.line.width) / 2;
  if (entry.align === "right") return x + (width - entry.line.width);
  return x;
}

export function justifyExtra(entry: LaidLine): number {
  if (!entry.justify || entry.spaces <= 0) return 0;
  return Math.max(0, (entry.width - entry.line.width) / entry.spaces);
}

/**
 * The right edge the laid-out lines paint to, in page units. The fit check
 * compares it with the frame's right edge to find a line the frame cuts.
 */
export function layoutRight(layout: TextLayout, obj: TextObject): number {
  const gap = obj.style.columnGap || 0;
  let right = 0;
  layout.lines.forEach((entry, index) => {
    const column = layout.colForLine[index] ?? 0;
    const colX = obj.x + obj.style.padding + column * (layout.colW + gap);
    right = Math.max(right, lineStartX(entry, colX) + entry.line.width);
  });
  return right;
}

/**
 * Points the layout paints past the frame's right edge, 0 when it stays inside.
 * The layout breaks long words, so only a glyph wider than its column reaches
 * this, and no smaller size can save it except a smaller font.
 */
export function pastRightEdge(layout: TextLayout, obj: TextObject): number {
  return Math.max(0, layoutRight(layout, obj) - (obj.x + obj.w));
}

/**
 * How far a line may pass a frame edge and still count as inside it, in pt.
 * A frame clips text only once the line is this far past the edge.
 */
export const PAST_EDGE_PT = 1;

/**
 * Smallest share of the set size that shrink-to-fit will use. Below this the
 * text is unreadable, so the frame keeps clipping and the report says so.
 */
export const MIN_FIT_SCALE = 0.5;

export interface FittedText {
  /** 1 when the text already fits; smaller when it was shrunk to fit. */
  scale: number;
  /** The same object with its base font size scaled, ready to paint. */
  obj: TextObject;
  paragraphs: TextParagraph[];
  layout: TextLayout;
  /** True when even `MIN_FIT_SCALE` still cuts the text: too tall, or too wide. */
  clipped: boolean;
}

/** Scales every length that decides the line boxes, but never the frame. */
function scaledText(
  paragraphs: TextParagraph[],
  obj: TextObject,
  scale: number,
): { obj: TextObject; paragraphs: TextParagraph[] } {
  if (scale === 1) return { obj, paragraphs };
  const scaledObj: TextObject = { ...obj, style: { ...obj.style, fontSize: obj.style.fontSize * scale } };
  const scaled = paragraphs.map((para) => ({
    ...para,
    runs: para.runs.map((run) => ({
      ...run,
      size: (run.size ?? obj.style.fontSize) * scale,
      letterSpacing: run.letterSpacing == null ? run.letterSpacing : run.letterSpacing * scale,
    })),
    lineHeightPt: para.lineHeightPt ? para.lineHeightPt * scale : para.lineHeightPt,
    spaceBefore: para.spaceBefore * scale,
    spaceAfter: para.spaceAfter * scale,
    firstLineIndent: para.firstLineIndent * scale,
    leftIndent: para.leftIndent * scale,
    rightIndent: para.rightIndent * scale,
  }));
  return { obj: scaledObj, paragraphs: scaled };
}

/**
 * Shrinks the text until it fits the frame, the way Publisher's autofit does,
 * and lays it out at that size. A frame fits when every line box and its
 * descender is inside the box and no line ends past the frame's right edge, so
 * a glyph wider than its column shrinks instead of being cut. It never grows
 * text: a frame with room to spare keeps its set size. A frame that still
 * overflows at `MIN_FIT_SCALE` comes back at that scale so the caller can
 * report the clipped lines.
 */
export function fitText(
  paragraphs: TextParagraph[],
  obj: TextObject,
  colW: number,
  columns: number,
  boxH: number,
  minScale = MIN_FIT_SCALE,
): FittedText {
  const at = (scale: number): FittedText => {
    const scaled = scaledText(paragraphs, obj, scale);
    const layout = layoutText(scaled.paragraphs, scaled.obj, colW, columns);
    // No height tolerance: a fitted frame holds every line box and its
    // descender. The width allows the same 1 pt of rounding as the fit check,
    // so a line that ends on the edge still counts as inside.
    const clipped = layout.maxColumnHeight > boxH || pastRightEdge(layout, scaled.obj) > PAST_EDGE_PT;
    return { scale, obj: scaled.obj, paragraphs: scaled.paragraphs, layout, clipped };
  };

  const fits = (fitted: FittedText) => !fitted.clipped;
  const whole = at(1);
  if (fits(whole)) return whole;
  const floor = at(minScale);
  if (!fits(floor)) return floor;

  // Twelve steps of bisection land within 0.02% of the largest fitting size.
  let low = minScale;
  let high = 1;
  let best = floor;
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2;
    const candidate = at(middle);
    if (fits(candidate)) {
      best = candidate;
      low = middle;
    } else {
      high = middle;
    }
  }
  return best;
}

export function objectTextMetrics(obj: TextObject): {
  boxW: number;
  boxH: number;
  columns: number;
  gap: number;
  colW: number;
} {
  const padding = obj.style.padding;
  const boxW = Math.max(8, obj.w - padding * 2);
  const boxH = Math.max(8, obj.h - padding * 2);
  const columns = Math.max(1, Math.min(6, obj.style.columns || 1));
  const gap = obj.style.columnGap || 0;
  const colW = columns > 1 ? Math.max(20, (boxW - gap * (columns - 1)) / columns) : boxW;
  return { boxW, boxH, columns, gap, colW };
}
