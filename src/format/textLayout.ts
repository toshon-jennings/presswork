import type { TextRun } from "../model/html";

export interface PlacedRun {
  text: string;
  run: TextRun;
  width: number;
  /** Width only: the space taken by a wrapped object between two runs. */
  gap?: boolean;
}

export interface PlacedLine {
  runs: PlacedRun[];
  width: number;
  /** Hard line break from a <br> or \n rather than natural wrapping. */
  hard: boolean;
}

export type MeasureRun = (text: string, run: TextRun) => number;

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * Wraps styled runs into lines. Whitespace is collapsed for measurement, but a
 * word that cannot fit on its own line is broken character by character.
 */
export function wrapRuns(
  runs: TextRun[],
  maxWidth: number,
  measure: MeasureRun,
  firstWidth: number,
): PlacedLine[] {
  const lines: PlacedLine[] = [];
  let line: PlacedRun[] = [];
  let lineWidth = 0;
  const width = Math.max(1, maxWidth);
  const firstLimit = Math.max(1, firstWidth);
  // A paragraph's first line can be indented — or outdented for a hanging
  // bullet — so it wraps at a different width than the lines below it.
  const limit = () => (lines.length === 0 ? firstLimit : width);

  const pushLine = (hard = false) => {
    lines.push({ runs: line, width: lineWidth, hard });
    line = [];
    lineWidth = 0;
  };

  const pushText = (text: string, run: TextRun) => {
    const w = measure(text, run);
    if (lineWidth + w > limit() && lineWidth > 0) pushLine();
    if (w > limit() && text.length > 1) {
      // Break an over-long word to fit.
      let chunk = "";
      for (const ch of text) {
        const cw = measure(chunk + ch, run);
        if (cw > limit() && chunk) {
          line.push({ text: chunk, run, width: measure(chunk, run) });
          lineWidth += measure(chunk, run);
          pushLine();
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      if (chunk) {
        const cw = measure(chunk, run);
        line.push({ text: chunk, run, width: cw });
        lineWidth += cw;
      }
      return;
    }
    line.push({ text, run, width: w });
    lineWidth += w;
  };

  for (const run of runs) {
    const parts = run.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) pushLine(true);
      if (!part) return;
      for (const token of tokenize(part)) {
        const isSpace = /^\s+$/.test(token);
        if (isSpace) {
          if (lineWidth === 0) continue;
          const w = measure(" ", run);
          if (lineWidth + w > limit()) {
            pushLine();
            continue;
          }
          line.push({ text: " ", run, width: w });
          lineWidth += w;
          continue;
        }
        pushText(token, run);
      }
    });
  }
  if (lineWidth > 0 || lines.length === 0) pushLine();
  // Drop trailing spaces that landed at the end of wrapped lines.
  for (const l of lines) {
    while (l.runs.length && /^\s+$/.test(l.runs[l.runs.length - 1].text)) {
      const removed = l.runs.pop()!;
      l.width -= removed.width;
    }
  }
  return lines;
}

export function totalLineHeight(lineCount: number, fontSize: number, lineHeight: number): number {
  return lineCount * fontSize * lineHeight;
}
