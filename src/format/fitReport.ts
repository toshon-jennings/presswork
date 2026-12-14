/**
 * What the shrink-to-fit check decides, and the report it writes.
 *
 * `scripts/fitCheck.ts` measures the editor in headless Chrome through
 * `scripts/fitCheckPage.ts` and hands the numbers here; this module decides
 * which frames fail and builds the text. It has no DOM and no Chrome, so
 * `bun test` runs the same decision and the same report on made-up frames.
 */
import type { TextObject } from "../model/types";
import { PAST_EDGE_PT, pastRightEdge, type TextLayout } from "./textRender";

// The fit and the report must agree on the edge margin, so the constant lives
// with the fit that shrinks the text; re-exported here for the callers.
export { PAST_EDGE_PT };

/** A shrunk frame is a fault when the editor is this much taller than the box. */
export const TOO_TALL_PT = 1.1;

export interface FrameCheck {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  setSize: number;
  fitScale: number;
  /** True when the height, not just the width, made the text shrink. */
  shrunk: boolean;
  /** How far the rightmost DOM text line passes the body's right edge, in pt. */
  pastRight: number;
  /** The widest DOM text line, in pt. */
  widestLine: number;
  /** How far the canvas layout draws past the frame's right edge, in pt. */
  canvasPast: number;
  boxH: number;
  /** Height the canvas lays the fitted text out at: what the PNG paints. */
  canvasHeight: number;
  /** Height the editor DOM actually gives the fitted text. */
  editorHeight: number;
  editorFont: number;
  lines: number;
  /** Width the canvas wrapped the text at. */
  colW: number;
  /** Width the editor DOM gave the text body. */
  bodyWidth: number;
  /** Canvas line widths, for a wrapping mismatch. */
  lineWidths: number[];
  /** Line widths the browser actually laid out. */
  domLineWidths: number[];
  /** Font the DOM paints the first run with, and the font the canvas asks for. */
  domFont: string;
  canvasFont: string;
}

export interface PageCheck {
  index: number;
  frames: FrameCheck[];
}

export interface FitReport {
  text: string;
  /** Frames that draw text past the frame's right edge. */
  wide: number;
  /** Shrunk frames the editor does not fit, though the PNG does. */
  mismatches: number;
  /** One sentence per fault, for the error stream. */
  problems: string[];
  /** 1 when the file has a fault, 0 when it is clean. */
  exitCode: 0 | 1;
}

/**
 * Points the canvas layout paints past the frame's right edge, 0 when it stays
 * inside. The canvas breaks long words, so only a glyph wider than the column
 * reaches this; the DOM half catches a word the browser keeps whole.
 */
export function canvasPast(layout: TextLayout, obj: TextObject): number {
  return Math.round(pastRightEdge(layout, obj) * 10) / 10;
}

/** True when either side of the check draws a line past the frame's right edge. */
export function isCut(frame: FrameCheck): boolean {
  return frame.pastRight > PAST_EDGE_PT || frame.canvasPast > PAST_EDGE_PT;
}

/** Every text frame the check calls cut, with the page it sits on. */
export function wideFrames(pages: PageCheck[]): { page: number; frame: FrameCheck }[] {
  return pages.flatMap((entry) => entry.frames.map((frame) => ({ page: entry.index + 1, frame }))).filter((entry) => isCut(entry.frame));
}

export function fitReport(input: { name: string; pageW: number; pageH: number; pages: PageCheck[] }): FitReport {
  const all = input.pages.flatMap((entry) => entry.frames.map((frame) => ({ page: entry.index + 1, frame })));
  const shrunk = all.filter((entry) => entry.frame.shrunk);
  // A line wider than the body is cut at the frame edge, exactly like a frame
  // too short for its text. Shrink-to-fit reads the width too, so this list
  // holds only a frame that still passes its edge at the 50% floor.
  const wide = wideFrames(input.pages);
  const lines: string[] = [
    `Shrink-to-fit check — ${input.name}`,
    `Original size: ${Math.round(input.pageW)} × ${Math.round(input.pageH)} pt`,
    `Shrunk frames: ${shrunk.length}`,
    "",
    "Page  Frame                    Fit    Canvas    Editor    Frame   Editor fits",
  ];
  let mismatches = 0;
  let roundingClips = 0;
  for (const { page, frame } of shrunk) {
    // The bug is an extra line: the browser broke a line the canvas kept.
    // A line box can also render a fraction taller, which is a 1 pt shave at
    // most; count that separately instead of hiding it.
    const extraLine = frame.domLineWidths.length > frame.lines;
    const tooTall = frame.editorHeight > frame.boxH + TOO_TALL_PT;
    const fits = !extraLine && !tooTall;
    if (!fits) mismatches++;
    else if (frame.editorHeight > frame.boxH + 0.05) roundingClips++;
    lines.push(
      `${String(page).padStart(4)}  ${frame.name.slice(0, 22).padEnd(22)}  ${(Math.round(frame.fitScale * 100) + "%").padStart(4)}  ` +
        `${(frame.canvasHeight.toFixed(1) + " pt").padStart(8)}  ${(frame.editorHeight.toFixed(1) + " pt").padStart(8)}  ` +
        `${(frame.boxH.toFixed(1) + " pt").padStart(7)}  ${fits ? (frame.editorHeight > frame.boxH + 0.05 ? `+${(frame.editorHeight - frame.boxH).toFixed(1)}` : "yes") : "NO"}`,
    );
    if (!fits) {
      lines.push(
        `      canvas wraps ${frame.lines} line(s) at ${frame.colW.toFixed(1)} pt: ${frame.lineWidths
          .map((width) => width.toFixed(1))
          .join(", ")}`,
      );
      lines.push(
        `      editor body ${frame.bodyWidth.toFixed(1)} pt wide, base font ${frame.editorFont.toFixed(1)} px ` +
          `(set ${frame.setSize} × ${frame.fitScale.toFixed(3)} = ${(frame.setSize * frame.fitScale).toFixed(1)})`,
      );
      lines.push(`      DOM lines: ${frame.domLineWidths.join(", ")}`);
      lines.push(`      DOM font: ${frame.domFont}`);
      lines.push(`      canvas font: ${frame.canvasFont}`);
    }
  }
  const worst = shrunk.reduce(
    (best, { frame }) => {
      const delta = Math.abs(frame.editorHeight - frame.canvasHeight);
      return delta > best.delta ? { delta, frame } : best;
    },
    { delta: 0, frame: null as FrameCheck | null },
  );
  lines.push("");
  lines.push(
    worst.frame
      ? `Largest editor/PNG height gap: ${worst.delta.toFixed(1)} pt (${worst.frame.name}, ${worst.frame.lines} lines).`
      : "No frame shrank in this file.",
  );
  lines.push(
    mismatches
      ? `Editor clips ${mismatches} shrunk frame(s): the DOM wraps more lines than the PNG or is more than 1 pt too tall.`
      : "Every shrunk frame keeps the PNG's line count and fits its box within 1 pt in the editor.",
  );
  if (roundingClips) {
    lines.push(
      `${roundingClips} frame(s) sit 1 pt taller than the box from line-box rounding, with the same lines as the PNG.`,
    );
  }
  if (wide.length) {
    lines.push("");
    lines.push(`Wide lines: ${wide.length} frame(s) draw text past the right edge of the text body, so the edge cuts it.`);
    lines.push("");
    lines.push("Page  Frame                    Fit  Column   Widest  Past edge  Canvas");
    for (const { page, frame } of wide) {
      lines.push(
        `${String(page).padStart(4)}  ${frame.name.slice(0, 22).padEnd(22)}  ${(Math.round(frame.fitScale * 100) + "%").padStart(4)}  ` +
          `${(frame.bodyWidth.toFixed(1) + " pt").padStart(7)}  ${(frame.widestLine.toFixed(1) + " pt").padStart(7)}  ` +
          `${("+" + frame.pastRight.toFixed(1) + " pt").padStart(9)}  ${frame.canvasPast ? "+" + frame.canvasPast.toFixed(1) : "-"}`,
      );
      lines.push(
        `      canvas wraps ${frame.lines} line(s) at ${frame.colW.toFixed(1)} pt: ${frame.lineWidths
          .map((width) => width.toFixed(1))
          .join(", ")}` + (frame.canvasPast ? `; the canvas paints ${frame.canvasPast.toFixed(1)} pt past the frame` : ""),
      );
      lines.push(`      DOM lines: ${frame.domLineWidths.join(", ")}`);
    }
  } else {
    lines.push("");
    lines.push(`No line is drawn past its frame: the widest of ${all.length} text frame(s) stays inside.`);
  }

  const problems: string[] = [];
  if (mismatches) problems.push(`${mismatches} shrunk frame(s) do not fit in the editor, though the PNG does.`);
  if (wide.length) problems.push(`${wide.length} frame(s) cut text at the right edge.`);
  return {
    text: `${lines.join("\n")}\n`,
    wide: wide.length,
    mismatches,
    problems,
    exitCode: problems.length ? 1 : 0,
  };
}
