import { describe, expect, test } from "bun:test";
import { MIN_FIT_SCALE, PAST_EDGE_PT, fitText, layoutRight, layoutText, objectTextMetrics, pastRightEdge } from "../../src/format/textRender";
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

  test("a glyph wider than its column is drawn past the frame edge", () => {
    // The fit check fails on this: the line ends past the frame's right edge,
    // so the frame cuts it. One glyph cannot be broken, so nothing can save it
    // but a wider frame or a smaller size.
    const obj = textObject({ html: "<p></p>", x: 100, w: 20, h: 200, style: { ...STYLE, fontSize: 100 } });
    const metrics = objectTextMetrics(obj);
    const layout = layoutText(plain("W"), obj, metrics.colW, metrics.columns);
    expect(layout.lines.length).toBe(1);
    expect(layout.lines[0].line.width).toBeGreaterThan(metrics.colW);
    expect(layoutRight(layout, obj) - (obj.x + obj.w)).toBeGreaterThan(1);
  });

  test("the canvas breaks a long word that the browser cannot, so only the editor cuts it", () => {
    // This is why the canvas half of the check rarely finds a line past the
    // edge: the layout splits a word to fit. The browser keeps the word whole
    // and grows the text body past the frame, which the frame then clips.
    const obj = textObject({ html: "<p></p>", w: 40, h: 200, style: STYLE });
    const metrics = objectTextMetrics(obj);
    const layout = layoutText(plain("Supercalifragilisticexpialidocious"), obj, metrics.colW, metrics.columns);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(Math.max(...layout.lines.map((entry) => entry.line.width))).toBeLessThanOrEqual(metrics.colW);
  });

  test("a glyph wider than its column shrinks instead of being cut", () => {
    // Publisher shrinks a frame that cannot hold its text, so the fit must read
    // the right edge too. One glyph is the only line that can pass it, because
    // the layout breaks long words.
    const obj = textObject({ html: "<p></p>", x: 100, w: 20, h: 200, style: { ...STYLE, fontSize: 60 } });
    const metrics = objectTextMetrics(obj);
    const fitted = fitText(plain("W"), obj, metrics.colW, metrics.columns, metrics.boxH);
    expect(fitted.scale).toBeLessThan(1);
    expect(fitted.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE);
    expect(fitted.clipped).toBe(false);
    expect(pastRightEdge(fitted.layout, fitted.obj)).toBeLessThanOrEqual(PAST_EDGE_PT);
    // A size 2% larger puts the glyph past the edge again, so the size the fit
    // picked is the largest that keeps the line inside.
    const bigger = fitText(plain("W"), obj, metrics.colW, metrics.columns, metrics.boxH, fitted.scale * 1.02);
    expect(pastRightEdge(bigger.layout, bigger.obj)).toBeGreaterThan(PAST_EDGE_PT);
  });

  test("a glyph still past the edge at the floor comes back clipped", () => {
    // No size down to 50% holds this glyph, so the frame keeps cutting it and
    // the fit check names it instead of the layout hiding the fault.
    const obj = textObject({ html: "<p></p>", x: 100, w: 20, h: 200, style: { ...STYLE, fontSize: 100 } });
    const metrics = objectTextMetrics(obj);
    const fitted = fitText(plain("W"), obj, metrics.colW, metrics.columns, metrics.boxH);
    expect(fitted.scale).toBe(MIN_FIT_SCALE);
    expect(fitted.clipped).toBe(true);
    expect(pastRightEdge(fitted.layout, fitted.obj)).toBeGreaterThan(PAST_EDGE_PT);
  });

  test("a slightly larger size never fits the height, so no shrink comes from the width alone", () => {
    // The old report called a frame "too narrow" when its fitted line reached
    // the column and the box had height to spare. The test it lacked: grow the
    // text a little and ask whether the height still fits. It never does,
    // because fitText picks the largest size that fits, so for text the layout
    // can wrap the width alone never sets the size and that list said nothing a
    // reader could act on. Only a glyph wider than its column does (above).
    const obj = textObject({ html: "<p></p>", w: 200, h: 48, style: STYLE });
    const metrics = objectTextMetrics(obj);
    const paragraphs = paragraph(60);
    const fitted = fitText(paragraphs, obj, metrics.colW, metrics.columns, metrics.boxH);
    expect(fitted.clipped).toBe(false);
    expect(fitted.scale).toBeLessThan(1);
    const bigger = fitText(paragraphs, obj, metrics.colW, metrics.columns, metrics.boxH, fitted.scale * 1.02);
    expect(bigger.scale).toBeCloseTo(fitted.scale * 1.02, 6);
    expect(bigger.layout.maxColumnHeight).toBeGreaterThan(metrics.boxH);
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
