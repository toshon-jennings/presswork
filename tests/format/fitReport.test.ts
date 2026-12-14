import { describe, expect, test } from "bun:test";
import { PAST_EDGE_PT, canvasPast, fitReport, isCut, type FrameCheck } from "../../src/format/fitReport";
import { fitText, layoutText, objectTextMetrics } from "../../src/format/textRender";
import { textObject } from "../../src/model/doc";
import type { TextParagraph } from "../../src/model/html";
import { DEFAULT_TEXT_STYLE } from "../../src/model/types";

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

/** One measured frame, with every number the report reads. */
function frameOf(overrides: Partial<FrameCheck> = {}): FrameCheck {
  return {
    id: "obj-1",
    name: "Headline",
    x: 100,
    y: 50,
    w: 20,
    h: 200,
    setSize: 100,
    fitScale: 1,
    shrunk: false,
    pastRight: 0,
    widestLine: 20,
    canvasPast: 0,
    boxH: 200,
    canvasHeight: 80,
    editorHeight: 80,
    editorFont: 100,
    lines: 1,
    colW: 20,
    bodyWidth: 20,
    lineWidths: [20],
    domLineWidths: [20],
    domFont: "400 100px Inter",
    canvasFont: "100px Inter",
    ...overrides,
  };
}

/**
 * A frame 20 pt wide at font size 100, holding one "W". The canvas measures the
 * glyph wider than the column and draws it past the frame edge, and no side can
 * break a glyph, so this is the frame the check must call a wide line.
 */
function glyphFrame(): FrameCheck {
  const obj = textObject({
    html: "<p></p>",
    x: 100,
    y: 50,
    w: 20,
    h: 200,
    style: { ...STYLE, fontSize: 100 },
  });
  const metrics = objectTextMetrics(obj);
  const layout = layoutText(plain("W"), obj, metrics.colW, metrics.columns);
  return frameOf({
    x: obj.x,
    y: obj.y,
    w: obj.w,
    h: obj.h,
    setSize: obj.style.fontSize,
    colW: metrics.colW,
    boxH: metrics.boxH,
    canvasPast: canvasPast(layout, obj),
    widestLine: Math.round(layout.lines[0].line.width * 10) / 10,
    lines: layout.lines.length,
    lineWidths: layout.lines.map((entry) => entry.line.width),
    domLineWidths: layout.lines.map((entry) => entry.line.width),
  });
}

describe("fit check report", () => {
  test("a glyph wider than its column makes the check report a wide line and exit 1", () => {
    const frame = glyphFrame();
    expect(frame.canvasPast).toBeGreaterThan(PAST_EDGE_PT);
    expect(isCut(frame)).toBe(true);

    const report = fitReport({ name: "Test.pub", pageW: 600, pageH: 800, pages: [{ index: 0, frames: [frame] }] });
    expect(report.wide).toBe(1);
    expect(report.exitCode).toBe(1);
    expect(report.text).toContain("Wide lines: 1 frame(s) draw text past the right edge of the text body");
    expect(report.text).toContain("Headline");
    expect(report.text).toContain("the canvas paints");
    expect(report.text).not.toContain("No line is drawn past its frame");
    expect(report.problems).toEqual(["1 frame(s) cut text at the right edge."]);
  });

  test("the editor side alone is enough: a DOM line past the edge also fails the check", () => {
    // This is the usual shape in a real file: the browser keeps a long word
    // whole and grows the body past the frame, while the canvas breaks it.
    const frame = frameOf({ canvasPast: 0, pastRight: 3.2, widestLine: 23.2 });
    expect(isCut(frame)).toBe(true);
    const report = fitReport({ name: "Test.pub", pageW: 600, pageH: 800, pages: [{ index: 0, frames: [frame] }] });
    expect(report.wide).toBe(1);
    expect(report.exitCode).toBe(1);
    expect(report.text).toContain("+3.2 pt");
    expect(report.text).toContain("canvas wraps 1 line(s) at 20.0 pt");
  });

  test("the fit shrinks a wide glyph, so the check stays quiet about that frame", () => {
    // The same frame as above, one size smaller: the fit now reads the right
    // edge, so it shrinks the glyph inside the frame and the check passes.
    const obj = textObject({
      html: "<p></p>",
      x: 100,
      y: 50,
      w: 20,
      h: 200,
      style: { ...STYLE, fontSize: 60 },
    });
    const metrics = objectTextMetrics(obj);
    const fitted = fitText(plain("W"), obj, metrics.colW, metrics.columns, metrics.boxH);
    expect(fitted.scale).toBeLessThan(1);
    expect(fitted.clipped).toBe(false);
    // The fit allows the check's own 1 pt margin, so the line may end that far
    // past the edge without the check calling it cut.
    expect(canvasPast(fitted.layout, fitted.obj)).toBeLessThanOrEqual(PAST_EDGE_PT);
    expect(canvasPast(fitted.layout, fitted.obj)).toBeLessThan(glyphFrame().canvasPast);
    const frame = frameOf({
      setSize: obj.style.fontSize,
      fitScale: fitted.scale,
      shrunk: true,
      canvasPast: canvasPast(fitted.layout, fitted.obj),
      widestLine: Math.round(fitted.layout.lines[0].line.width * 10) / 10,
      lineWidths: fitted.layout.lines.map((entry) => entry.line.width),
      domLineWidths: fitted.layout.lines.map((entry) => entry.line.width),
    });
    expect(isCut(frame)).toBe(false);
    const report = fitReport({ name: "Test.pub", pageW: 600, pageH: 800, pages: [{ index: 0, frames: [frame] }] });
    expect(report.wide).toBe(0);
    expect(report.exitCode).toBe(0);
  });

  test("a line inside the frame's edge leaves the check at exit 0", () => {
    // The margin is PAST_EDGE_PT: a line that ends a fraction past the edge is
    // rounding, not a cut, and the check must stay quiet.
    const frame = frameOf({ pastRight: PAST_EDGE_PT - 0.2, canvasPast: 0 });
    expect(isCut(frame)).toBe(false);
    const report = fitReport({ name: "Test.pub", pageW: 600, pageH: 800, pages: [{ index: 0, frames: [frame] }] });
    expect(report.wide).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.problems).toEqual([]);
    expect(report.text).toContain("No line is drawn past its frame: the widest of 1 text frame(s) stays inside.");
  });
});
