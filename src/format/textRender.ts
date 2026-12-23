import { fontStack, type Align, type TextObject } from "../model/types";
import type { TextParagraph, TextRun } from "../model/html";
import { wrapRuns, type PlacedLine, type PlacedRun } from "./textLayout";
import { freeIntervalsForBand, nextFreeBand, type WrapExclusion } from "./textWrap";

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
  const bold = run.bold ?? obj.style.bold;
  const italic = run.italic ?? obj.style.italic;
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

interface WrapToken {
  text: string;
  run: TextRun;
  kind: "word" | "space" | "hard";
  width: number;
}

function wrapTokensFor(
  paragraph: TextParagraph,
  measure: (text: string, run: TextRun) => number,
): WrapToken[] {
  const tokens: WrapToken[] = [];
  for (const run of paragraph.runs) {
    const parts = run.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) tokens.push({ text: "\n", run, kind: "hard", width: 0 });
      if (!part) return;
      const pieces = part.match(/\s+|[^\s]+/g) ?? [];
      for (const piece of pieces) {
        const kind = /^\s+$/.test(piece) ? ("space" as const) : ("word" as const);
        tokens.push({ text: piece, run, kind, width: measure(piece, run) });
      }
    });
  }
  return tokens;
}

/**
 * Layout for a frame whose text flows around objects. It wraps one line at a
 * time into the free intervals at that line's height. Columns fill top to
 * bottom in order, the way Publisher lays them out. Without exclusions the
 * older layoutText path is used, so existing documents keep their layout.
 */
function layoutWrappedText(
  paragraphs: TextParagraph[],
  obj: TextObject,
  colW: number,
  columns: number,
  boxH: number,
  exclusions: WrapExclusion[],
): TextLayout {
  const ctx = metricsContext();
  const measure = (text: string, run: TextRun) =>
    ctx ? measureRun(ctx, text, run, obj) : text.length * (run.size ?? obj.style.fontSize) * 0.5;
  const lines: LaidLine[] = [];
  const colForLine: number[] = [];
  const columnHeights: number[] = new Array(Math.max(1, columns)).fill(0);
  const gap = obj.style.columnGap || 0;
  const count = Math.max(1, columns);
  let col = 0;
  let colY = 0;
  let pendingSpace = 0;
  let guard = 0;

  const boxTop = obj.y + obj.style.padding;
  const colLeft = (column: number) => obj.x + obj.style.padding + column * (colW + gap);
  const safety = wrapSafety(colW);

  for (const para of paragraphs) {
    const factor = para.lineHeight ?? obj.style.lineHeight ?? 1.35;
    const tokens = wrapTokensFor(para, measure);
    const paraMaxSize = tokens.length
      ? Math.max(obj.style.fontSize, ...tokens.map((t) => t.run.size ?? obj.style.fontSize))
      : obj.style.fontSize;
    const estimatedHeight = para.lineHeightPt && para.lineHeightPt > 0 ? para.lineHeightPt : paraMaxSize * factor;
    const left = Math.max(0, para.leftIndent);
    const right = Math.max(0, para.rightIndent);
    let firstLine = true;
    let index = 0;
    let emptyPlaced = false;

    for (;;) {
      if (guard++ > 20000) break;
      if (firstLine && !tokens.length && emptyPlaced) break;
      // Start the next column when this line would pass the full column height.
      const baseBefore = firstLine ? Math.max(0, para.spaceBefore) : 0;
      if (
        count > 1 &&
        col < count - 1 &&
        colY > 0 &&
        colY + pendingSpace + baseBefore + estimatedHeight > boxH + 0.5
      ) {
        col += 1;
        colY = 0;
        pendingSpace = 0;
      }
      const spaceBefore = baseBefore + pendingSpace;
      const colX = colLeft(col);
      const firstIndent = firstLine ? para.firstLineIndent : 0;
      const boundL = colX + left + firstIndent;
      const boundR = colX + colW - right;
      const yTop = boxTop + colY + spaceBefore;
      const intervals = boundR > boundL + 0.5
        ? freeIntervalsForBand(boundL, boundR, yTop, yTop + estimatedHeight, exclusions)
        : [];
      if (!intervals.length) {
        // No room on this line: skip down to the bottom of the obstacle.
        const nextY = nextFreeBand(boundL, boundR, yTop, yTop + estimatedHeight, exclusions);
        if (nextY != null && nextY > yTop + 0.1) {
          pendingSpace += nextY - yTop;
          continue;
        }
        if (count > 1 && col < count - 1) {
          col += 1;
          colY = 0;
          pendingSpace = 0;
          continue;
        }
        // A tiny frame with an obstacle: fall back to the full bound so text
        // still draws, and the fit check will report it if it clips.
        if (!tokens.length && !emptyPlaced) {
          emptyPlaced = true;
        } else if (index >= tokens.length) {
          break;
        }
        intervals.push({ x0: boundL, x1: boundR });
      }

      let intervalIndex = 0;
      let lineStart = intervals[0].x0;
      let cursor = lineStart;
      let lineLimit = intervals[0].x1 - safety;
      const placed: PlacedRun[] = [];
      const dummyRun: TextRun = para.runs[0] ?? {
        text: "",
        bold: false,
        italic: false,
        underline: false,
        color: null,
        family: null,
        size: obj.style.fontSize,
        letterSpacing: null,
      };
      let hard = false;
      let consumedAny = false;

      const moveToNextInterval = (): boolean => {
        if (intervalIndex + 1 >= intervals.length) return false;
        const next = intervals[intervalIndex + 1];
        const currentEnd = lineStart + placed.reduce((sum, p) => sum + p.width, 0);
        const gapWidth = Math.max(0, next.x0 - currentEnd);
        if (gapWidth > 0.01) {
          placed.push({ text: "", run: dummyRun, width: gapWidth, gap: true });
        }
        intervalIndex += 1;
        cursor = next.x0;
        lineLimit = next.x1 - safety;
        return true;
      };

      const currentLineWidth = () => placed.reduce((sum, p) => sum + p.width, 0);

      if (!tokens.length && !emptyPlaced) {
        emptyPlaced = true;
        hard = true;
      }

      while (index < tokens.length) {
        const token = tokens[index];
        if (token.kind === "hard") {
          index += 1;
          consumedAny = true;
          hard = true;
          break;
        }
        if (token.kind === "space") {
          if (!placed.length) {
            index += 1;
            continue;
          }
          if (cursor + token.width <= lineLimit) {
            placed.push({ text: " ", run: token.run, width: token.width });
            cursor += token.width;
            index += 1;
            consumedAny = true;
            continue;
          }
          if (moveToNextInterval() && cursor + token.width <= lineLimit) {
            placed.push({ text: " ", run: token.run, width: token.width });
            cursor += token.width;
            index += 1;
            consumedAny = true;
            continue;
          }
          // A space at the wrap point sits at the end of the line and is dropped.
          index += 1;
          break;
        }

        // Word token.
        if (cursor + token.width > lineLimit) {
          if (placed.length > 0) {
            if (moveToNextInterval() && cursor + token.width <= lineLimit) {
              placed.push({ text: token.text, run: token.run, width: token.width });
              cursor += token.width;
              index += 1;
              consumedAny = true;
              continue;
            }
            break;
          }
          // Empty line: advance to an interval that can hold the whole word.
          let found = false;
          while (intervalIndex + 1 < intervals.length) {
            intervalIndex += 1;
            cursor = intervals[intervalIndex].x0;
            lineStart = cursor;
            lineLimit = intervals[intervalIndex].x1 - safety;
            if (cursor + token.width <= lineLimit) {
              found = true;
              break;
            }
          }
          if (found) continue;
          if (token.text.length > 1) {
            // Break an over-long word at the largest prefix that fits.
            let prefix = "";
            for (const ch of token.text) {
              if (cursor + measure(prefix + ch, token.run) > lineLimit && prefix) break;
              prefix += ch;
            }
            if (!prefix) prefix = token.text[0];
            const rest = token.text.slice(prefix.length);
            const prefixWidth = measure(prefix, token.run);
            tokens.splice(
              index,
              1,
              { text: prefix, run: token.run, kind: "word", width: prefixWidth },
              ...(rest ? [{ text: rest, run: token.run, kind: "word" as const, width: measure(rest, token.run) }] : []),
            );
            continue;
          }
          // A single glyph wider than the interval draws past it.
        }
        placed.push({ text: token.text, run: token.run, width: token.width });
        cursor += token.width;
        index += 1;
        consumedAny = true;
      }

      // Drop trailing spaces at a soft wrap.
      while (placed.length && placed[placed.length - 1].text === " ") {
        placed.pop();
      }
      const lineWidth = currentLineWidth();
      const lastInPara = index >= tokens.length;
      const realRuns = placed.filter((p) => !p.gap);
      const size = realRuns.length
        ? Math.max(obj.style.fontSize, ...realRuns.map((r) => r.run.size ?? obj.style.fontSize))
        : obj.style.fontSize;
      let ascent = size * 0.8;
      let descent = size * 0.2;
      if (ctx) {
        const main = realRuns.length
          ? realRuns.reduce((best, current) =>
              (runSize(current.run, obj) > runSize(best.run, obj) ? current : best),
            )
          : null;
        ctx.font = main ? runFont(main.run, size, obj) : baseFont(obj, size);
        const metrics = ctx.measureText("Hxg");
        ascent = metrics.fontBoundingBoxAscent || ascent;
        descent = metrics.fontBoundingBoxDescent || descent;
      }
      const lineHeight = para.lineHeightPt && para.lineHeightPt > 0 ? para.lineHeightPt : size * factor;
      const entry: LaidLine = {
        line: {
          runs: placed,
          width: lineWidth,
          hard,
        },
        align: para.align,
        size,
        lineHeight,
        ascent,
        descent,
        spaceBefore,
        spaceAfter: lastInPara ? Math.max(0, para.spaceAfter) : 0,
        xOffset: lineStart - colX,
        width: Math.max(1, intervals[intervalIndex].x1 - intervals[intervalIndex].x0),
        lastInPara,
        justify: para.align === "justify" && !lastInPara && !hard,
        spaces: countSpaces({ runs: placed, width: lineWidth, hard }),
      };
      lines.push(entry);
      colForLine.push(col);
      pendingSpace = 0;
      const advance = entry.spaceBefore + entry.lineHeight + entry.spaceAfter;
      colY += advance;
      columnHeights[col] += advance;
      firstLine = false;

      if (lastInPara) break;
      if (!consumedAny && placed.length === 0) break;
    }
  }

  return {
    lines,
    heights: lines.map((entry) => entry.spaceBefore + entry.lineHeight + entry.spaceAfter),
    columns: count,
    colW,
    colForLine,
    columnHeights,
    maxColumnHeight: Math.max(0, ...columnHeights),
    totalHeight: columnHeights.reduce((a, b) => a + b, 0),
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
  exclusions: WrapExclusion[] = [],
): FittedText {
  const at = (scale: number): FittedText => {
    const scaled = scaledText(paragraphs, obj, scale);
    const layout = exclusions.length
      ? layoutWrappedText(scaled.paragraphs, scaled.obj, colW, columns, boxH, exclusions)
      : layoutText(scaled.paragraphs, scaled.obj, colW, columns);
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
