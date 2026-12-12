import { describe, expect, test } from "bun:test";
import { MIN_FIT_SCALE, fitText, layoutText, objectTextMetrics } from "../../src/format/textRender";
import { textObject } from "../../src/model/doc";
import { DEFAULT_TEXT_STYLE } from "../../src/model/types";
import type { TextParagraph } from "../../src/model/html";

const STYLE = { ...DEFAULT_TEXT_STYLE, fontSize: 12, padding: 0 };

/** One left-aligned paragraph of plain text, the shape the parser produces. */
function plain(text: string): TextParagraph[] {
  return [
    {
      align: "left",
      runs: [
        {
          text,
          bold: false,
          italic: false,
          underline: false,
          color: null,
          family: null,
          size: null,
          letterSpacing: null,
        },
      ],
      lineHeight: null,
      lineHeightPt: null,
      spaceBefore: 0,
      spaceAfter: 0,
      firstLineIndent: 0,
      leftIndent: 0,
      rightIndent: 0,
    },
  ];
}

function paragraph(words: number): TextParagraph[] {
  return plain(Array.from({ length: words }, () => "word").join(" "));
}

function measure(words: number, h: number) {
  const obj = textObject({ html: "<p></p>", w: 200, h, style: STYLE });
  const metrics = objectTextMetrics(obj);
  const paragraphs = paragraph(words);
  const fitted = fitText(paragraphs, obj, metrics.colW, metrics.columns, metrics.boxH);
  return { obj, metrics, paragraphs, fitted };
}

describe("shrink to fit", () => {
  test("a frame with room to spare keeps its set size", () => {
    const { fitted, obj, paragraphs } = measure(2, 100);
    expect(fitted.scale).toBe(1);
    expect(fitted.obj.style.fontSize).toBe(12);
    expect(fitted.paragraphs).toBe(paragraphs);
    expect(obj.style.fontSize).toBe(12);
  });

  test("text that overflows is shrunk until it fits", () => {
    const { fitted, metrics } = measure(60, 48);
    expect(fitted.scale).toBeLessThan(1);
    expect(fitted.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE);
    expect(fitted.clipped).toBe(false);
    expect(fitted.layout.maxColumnHeight).toBeLessThanOrEqual(metrics.boxH);
    expect(fitted.obj.style.fontSize).toBeCloseTo(12 * fitted.scale, 6);
  });

  test("the chosen size is the largest that fits, not a lazy guess", () => {
    // With a proportional measure the height scales with the text, so the best
    // scale uses almost the whole frame. A fixed fallback would miss by a lot.
    const { fitted, metrics } = measure(60, 48);
    expect(fitted.layout.maxColumnHeight / metrics.boxH).toBeGreaterThan(0.9);
    const slightlyBigger = measure(60, 48);
    const bigger = fitText(slightlyBigger.paragraphs, slightlyBigger.obj, slightlyBigger.metrics.colW, 1, slightlyBigger.metrics.boxH, fitted.scale + 0.02);
    expect(bigger.layout.maxColumnHeight).toBeGreaterThan(metrics.boxH);
  });

  test("the original object and runs are left alone", () => {
    const { obj, paragraphs, fitted } = measure(60, 48);
    expect(fitted.scale).toBeLessThan(1);
    expect(obj.style.fontSize).toBe(12);
    expect(paragraphs[0].runs[0].size).toBeNull();
  });

  test("a frame that cannot fit even at the floor reports the smallest size", () => {
    const { fitted, metrics } = measure(600, 20);
    expect(fitted.scale).toBe(MIN_FIT_SCALE);
    expect(fitted.clipped).toBe(true);
    expect(fitted.layout.maxColumnHeight).toBeGreaterThan(metrics.boxH);
  });

  test("a line that exactly fills the column wraps early, so the editor cannot break it", () => {
    // The canvas measures "AAAA AAAAA" as 60 pt at 12 px; the browser rounds
    // glyph advances and would need slightly more, so the layout must break
    // inside the column instead of painting one line the editor clips.
    const obj = textObject({ html: "<p></p>", w: 60, h: 100, style: STYLE });
    const metrics = objectTextMetrics(obj);
    expect(metrics.colW).toBe(60);
    const layout = layoutText(plain("AAAA AAAAA"), obj, metrics.colW, 1);
    expect(layout.lines.length).toBe(2);
  });

  test("shrinking keeps the paragraph spacing in proportion", () => {
    const obj = textObject({ html: "<p></p>", w: 200, h: 48, style: STYLE });
    const metrics = objectTextMetrics(obj);
    const paragraphs = paragraph(60);
    paragraphs[0].spaceAfter = 12;
    const fitted = fitText(paragraphs, obj, metrics.colW, metrics.columns, metrics.boxH);
    expect(fitted.scale).toBeLessThan(1);
    expect(fitted.paragraphs[0].spaceAfter).toBeCloseTo(12 * fitted.scale, 6);
    expect(paragraphs[0].spaceAfter).toBe(12);
  });
});
