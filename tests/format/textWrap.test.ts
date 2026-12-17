import { describe, expect, test } from "bun:test";
import { importPub } from "../../src/format/pub/index";
import { normalizeDoc, parseProject, serializeProject } from "../../src/format/project";
import { fitText } from "../../src/format/textRender";
import { exclusionsForText, freeIntervalsForBand, objectBounds, type WrapExclusion } from "../../src/format/textWrap";
import { createDoc, createPage, imageObject, shapeObject, textObject } from "../../src/model/doc";
import type { TextParagraph } from "../../src/model/html";
import { DEFAULT_TEXT_STYLE, NO_WRAP, type Page } from "../../src/model/types";

function ex(x0: number, y0: number, x1: number, y1: number, sides: WrapExclusion["sides"] = "both", mode: WrapExclusion["mode"] = "square"): WrapExclusion {
  return { x0, y0, x1, y1, sides, mode };
}

describe("text wrap geometry", () => {
  test("both sides returns the free intervals around one obstacle", () => {
    expect(freeIntervalsForBand(0, 100, 0, 10, [ex(30, 0, 60, 20)])).toEqual([
      { x0: 0, x1: 30 },
      { x0: 60, x1: 100 },
    ]);
  });

  test("two obstacles subtract both and keep the gaps in order", () => {
    expect(
      freeIntervalsForBand(0, 100, 0, 10, [ex(20, 0, 30, 20), ex(50, 0, 70, 20)]),
    ).toEqual([
      { x0: 0, x1: 20 },
      { x0: 30, x1: 50 },
      { x0: 70, x1: 100 },
    ]);
  });

  test("left keeps only the left interval, right only the right one", () => {
    expect(freeIntervalsForBand(0, 100, 0, 10, [ex(40, 0, 60, 20, "left")])).toEqual([{ x0: 0, x1: 40 }]);
    expect(freeIntervalsForBand(0, 100, 0, 10, [ex(40, 0, 60, 20, "right")])).toEqual([{ x0: 60, x1: 100 }]);
  });

  test("largest picks the wider side and the left side on a tie", () => {
    expect(freeIntervalsForBand(0, 100, 0, 10, [ex(30, 0, 60, 20, "largest")])).toEqual([{ x0: 60, x1: 100 }]);
    expect(freeIntervalsForBand(0, 100, 0, 10, [ex(50, 0, 50, 20, "largest")])).toEqual([{ x0: 0, x1: 50 }]);
    expect(freeIntervalsForBand(0, 100, 0, 10, [ex(50, 0, 50, 20, "largest")])).toEqual([{ x0: 0, x1: 50 }]);
  });

  test("top and bottom leaves no room while the line overlaps the object", () => {
    expect(freeIntervalsForBand(0, 100, 5, 15, [ex(20, 0, 60, 20, "both", "topBottom")])).toEqual([]);
    expect(freeIntervalsForBand(0, 100, 25, 35, [ex(20, 0, 60, 20, "both", "topBottom")])).toEqual([
      { x0: 0, x1: 100 },
    ]);
  });

  test("a band outside the obstacle is not affected", () => {
    expect(freeIntervalsForBand(0, 100, 30, 40, [ex(20, 0, 60, 20)])).toEqual([{ x0: 0, x1: 100 }]);
  });

  test("exclusions use wrap references, distances and the rotation box", () => {
    const page = createPage("Page 1") as Page;
    const text = textObject({ x: 0, y: 0, w: 300, h: 200, html: "<p>Hello</p>" });
    text.wrapIds = [];
    const pic = imageObject({ src: "data:image/png;base64,AAAA", x: 100, y: 50, w: 40, h: 20, rotation: 90 });
    pic.wrap = { mode: "square", sides: "left", left: 4, top: 2, right: 6, bottom: 8 };
    page.objects.push(text, pic);
    text.wrapIds = [pic.id];
    expect(exclusionsForText(page, text)).toHaveLength(1);
    const e = exclusionsForText(page, text)[0];
    // A 40 × 20 box turned 90° around its centre occupies a 20 × 40 box.
    expect(e.x0).toBeCloseTo(106);
    expect(e.x1).toBeCloseTo(136);
    expect(e.y0).toBeCloseTo(38);
    expect(e.y1).toBeCloseTo(88);
    expect(e.sides).toBe("left");
    // Turning the frame's switch off removes every obstacle.
    text.wrapAround = false;
    expect(exclusionsForText(page, text)).toEqual([]);
    expect(objectBounds(pic).x1 - objectBounds(pic).x0).toBeCloseTo(20);
  });

  test("authored frames wrap only around objects in front of them", () => {
    const page = createPage("Page 1") as Page;
    const behind = shapeObject({ x: 50, y: 0, w: 20, h: 20 });
    behind.wrap.mode = "square";
    const text = textObject({ x: 0, y: 0, w: 200, h: 100, html: "<p>Text</p>" });
    const front = shapeObject({ x: 100, y: 0, w: 20, h: 20 });
    front.wrap = { mode: "square", sides: "right", top: 0, right: 0, bottom: 0, left: 0 };
    page.objects.push(behind, text, front);
    const exclusions = exclusionsForText(page, text);
    expect(exclusions).toHaveLength(1);
    expect(exclusions[0].x0).toBe(100);
  });
});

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

function fitWith(obj: ReturnType<typeof textObject>, text: string, exclusions: WrapExclusion[]) {
  const paragraphs = plain(text);
  const colW = obj.w - obj.style.padding * 2;
  const boxH = obj.h - obj.style.padding * 2;
  return fitText(paragraphs, obj, colW, 1, boxH, undefined, exclusions);
}

describe("wrapped text layout", () => {
  const base = () =>
    textObject({
      x: 0,
      y: 0,
      w: 200,
      h: 200,
      html: "<p>Test</p>",
      style: { ...DEFAULT_TEXT_STYLE, fontSize: 10, lineHeight: 1, padding: 0 },
    });

  test("each side rule narrows or shifts the lines that meet the obstacle", () => {
    const words = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll";
    const left = fitWith(base(), words, [ex(100, 0, 150, 100, "left")]);
    expect(left.layout.lines[0].xOffset).toBe(0);
    expect(left.layout.lines[0].width).toBeLessThanOrEqual(100);
    const right = fitWith(base(), words, [ex(50, 0, 100, 100, "right")]);
    expect(right.layout.lines[0].xOffset).toBeGreaterThanOrEqual(100);
    expect(right.layout.lines[0].width).toBeLessThanOrEqual(100);
    const both = fitWith(base(), words, [ex(80, 0, 120, 100, "both")]);
    // Both sides: the first interval is the left side, and a gap run moves
    // text to the right interval on the same baseline.
    expect(both.layout.lines[0].xOffset).toBe(0);
    expect(both.layout.lines.some((entry) => entry.line.runs.some((run) => run.gap))).toBe(true);
  });

  test("the largest rule switches sides per column", () => {
    const obj = base();
    obj.w = 440;
    obj.style.columns = 2;
    obj.style.columnGap = 10;
    const paragraphs = plain(
      "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll mmmm nnnn oooo pppp qqqq rrrr ssss tttt uuuu vvvv wwww",
    );
    // Left column has the obstacle on its right (text keeps left); right
    // column has it on its left (text keeps right).
    const fitted = fitText(paragraphs, obj, 200, 2, 40, undefined, [
      ex(100, 0, 150, 100, "largest"),
      ex(250, 0, 300, 100, "largest"),
    ]);
    const byColumn = (column: number) => fitted.layout.lines.filter((_, i) => fitted.layout.colForLine[i] === column);
    expect(byColumn(0)[0].xOffset).toBe(0);
    expect(byColumn(1)[0].xOffset).toBeGreaterThanOrEqual(300 - 220);
  });

  test("top and bottom skips to below the object", () => {
    const text = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj";
    const fitted = fitWith(base(), text, [ex(20, 10, 80, 40, "both", "topBottom")]);
    const lines = fitted.layout.lines;
    // The first line stays full width, then the text resumes below y=40.
    expect(lines[0].width).toBeGreaterThan(150);
    expect(lines[1].spaceBefore).toBeGreaterThanOrEqual(29);
    const total = lines.reduce((sum, entry) => sum + entry.spaceBefore + entry.lineHeight, 0);
    expect(total).toBeGreaterThanOrEqual(49);
  });

  test("columns fill top to bottom before moving right", () => {
    const obj = base();
    obj.w = 420;
    obj.style.columns = 2;
    obj.style.columnGap = 10;
    const paragraphs = plain(
      "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll mmmm nnnn oooo pppp qqqq rrrr",
    );
    const fitted = fitText(paragraphs, obj, 200, 2, 20, undefined, [ex(180, 0, 200, 300, "left")]);
    expect(fitted.layout.colForLine[0]).toBe(0);
    expect(fitted.layout.colForLine.some((column) => column === 1)).toBe(true);
  });

  test("shrink-to-fit accounts for the narrower wrapped lines", () => {
    const obj = base();
    obj.h = 25;
    const text = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj";
    const plain = fitWith(obj, text, []);
    const wrapped = fitWith(obj, text, [ex(80, 0, 160, 100, "left")]);
    expect(wrapped.scale).toBeLessThan(plain.scale);
    expect(wrapped.clipped).toBe(false);
  });
});

describe("Publisher wrap import", () => {
  test("reads wrap mode, sides, distances and frame references from a real fixture", async () => {
    const path = "tests/fixtures/publisher/officeimo/WrapObjectOrderLargerLeft/native-wrapobjectorderlargerleft.pub";
    const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
    const { doc } = importPub(bytes, "native-wrapobjectorderlargerleft.pub", { measureText: false });
    const page = doc.pages[0];
    const text = page.objects.find((obj) => obj.kind === "text");
    expect(text).toBeDefined();
    if (!text || text.kind !== "text") return;
    expect(text.wrapAround).toBe(true);
    expect(text.wrapIds?.length).toBe(2);
    const obstacles = page.objects.filter((obj) => obj.id !== text.id);
    expect(obstacles.map((obj) => obj.wrap.sides)).toEqual(["largest", "largest"]);
    expect(obstacles[0].wrap.mode).toBe("square");
    expect(obstacles[0].wrap.left).toBeCloseTo(6, 1);
    expect(obstacles[0].wrap.top).toBeCloseTo(6, 1);
    const exclusions = exclusionsForText(page, text);
    expect(exclusions).toHaveLength(2);
  });

  test("a frame with no references does not wrap when imported", async () => {
    const path = "tests/fixtures/publisher/officeimo/WrapObjectOrderNone/native-wrapobjectordernone.pub";
    const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
    const { doc } = importPub(bytes, "native-wrapobjectordernone.pub", { measureText: false });
    const text = doc.pages[0].objects.find((obj) => obj.kind === "text");
    expect(text?.kind).toBe("text");
    if (text?.kind === "text") expect(text.wrapAround).toBe(false);
    for (const obj of doc.pages[0].objects) expect(obj.wrap.mode).toBe("none");
  });
});

describe("wrap persistence", () => {
  test("wrap settings survive save and reopen", () => {
    const doc = createDoc();
    const page = doc.pages[0] ?? createPage("Page 1");
    if (!doc.pages.length) doc.pages.push(page);
    const shape = shapeObject({ x: 20, y: 30, w: 100, h: 80 });
    shape.wrap = { mode: "square", sides: "right", top: 3, right: 4, bottom: 5, left: 6 };
    const text = textObject({ x: 0, y: 0, w: 200, h: 200, html: "<p><b>Text</b></p>" });
    text.wrapAround = false;
    text.html = "<p>Text</p>";
    page.objects.push(shape, text);
    const reopened = parseProject(serializeProject(doc));
    const reopenedShape = reopened.pages[0].objects.find((obj) => obj.kind === "shape");
    const reopenedText = reopened.pages[0].objects.find((obj) => obj.kind === "text");
    expect(reopenedShape?.wrap).toEqual(shape.wrap);
    expect(reopenedText?.kind === "text" ? reopenedText.wrapAround : null).toBe(false);
  });

  test("older documents without wrap fields load with wrap off", () => {
    const doc = createDoc();
    doc.pages.push(createPage("Page 1"));
    const shape = shapeObject({ x: 0, y: 0, w: 10, h: 10 }) as unknown as Record<string, unknown>;
    delete shape.wrap;
    const text = textObject({ x: 0, y: 0, w: 10, h: 10 }) as unknown as Record<string, unknown>;
    delete text.wrap;
    delete text.wrapAround;
    delete text.wrapIds;
    doc.pages[0].objects.push(shape as never, text as never);
    const normalized = normalizeDoc(doc);
    expect(normalized.pages[0].objects[0].wrap).toEqual(NO_WRAP);
    expect(normalized.pages[0].objects[1].kind === "text" ? normalized.pages[0].objects[1].wrapAround : null).toBe(true);
  });
});
