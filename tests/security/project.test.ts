import "./dom";
import { describe, expect, test } from "bun:test";
import { normalizeDoc, parseProject, serializeProject } from "../../src/format/project";

const SAFE_IMAGE = "data:image/png;base64,AAAA";

function docWith(objects: unknown[], extra: Record<string, unknown> = {}) {
  return {
    version: 1,
    title: "Test",
    pageW: 612,
    pageH: 792,
    margins: { top: 54, right: 54, bottom: 54, left: 54 },
    pageBackground: "#ffffff",
    pages: [{ id: "p1", name: "Page 1", background: "", objects }],
    guidesV: [],
    guidesH: [],
    ...extra,
  } as any;
}

describe("project normalization", () => {
  test("sanitizes text HTML, styles, colours and font names", () => {
    const doc = normalizeDoc(
      docWith([
        {
          id: "t1",
          kind: "text",
          x: 10,
          y: 10,
          w: 200,
          h: 80,
          html: '<p onclick="x">Safe <b>bold</b><img src=x onerror=x><script>alert(1)</script></p>',
          style: {
            fontFamily: 'Inter"; background:url(https://evil.test/x); <script>',
            color: "url(javascript:alert(1))",
            fontSize: 12,
          },
          fill: { type: "solid", color: "url(https://evil.test/x)", color2: "#fff", angle: 45 },
          stroke: { enabled: true, color: "red; background:url(x)", width: 2, dash: "solid" },
          shadow: { enabled: true, color: "red", opacity: 2 },
        },
      ]),
    );
    const text = doc.pages[0].objects[0] as any;
    expect(text.html).toBe("<p>Safe <b>bold</b></p>");
    expect(text.style.color).toBe("#1e1b16");
    expect(text.style.fontFamily).toContain("Inter");
    expect(text.style.fontFamily).not.toMatch(/["'\\<>;{},]/);
    expect(text.fill.color).toBe("#ffffff");
    expect(text.stroke.color).toBe("#1e1b16");
    expect(text.shadow.color).toBe("#000000");
    expect(text.shadow.opacity).toBe(1);
  });

  test("drops unsafe image objects and keeps inline base64 images", () => {
    const doc = normalizeDoc(
      docWith([
        { id: "bad-http", kind: "image", x: 0, y: 0, w: 10, h: 10, src: "https://evil.test/x.png" },
        { id: "bad-js", kind: "image", x: 0, y: 0, w: 10, h: 10, src: "javascript:alert(1)" },
        { id: "bad-blob", kind: "image", x: 0, y: 0, w: 10, h: 10, src: "blob:https://evil.test/1" },
        {
          id: "bad-attr",
          kind: "image",
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          src: 'data:image/png;base64,AAAA" onerror="alert(1)',
        },
        { id: "good", kind: "image", x: 0, y: 0, w: 10, h: 10, src: SAFE_IMAGE },
      ]),
    );
    const images = doc.pages[0].objects.filter((obj) => obj.kind === "image") as any[];
    expect(images).toHaveLength(1);
    expect(images[0].id).toBe("good");
    expect(images[0].src).toBe(SAFE_IMAGE);
  });

  test("sanitizes page, shape and table fields", () => {
    const doc = normalizeDoc(
      docWith(
        [
          {
            id: "sh1",
            kind: "shape",
            shape: "not-a-shape",
            x: 0,
            y: 0,
            w: 100,
            h: 50,
            fill: {
              type: "gradient",
              color: "#abc; background:url(x)",
              color2: "#12345678",
              angle: 999999,
            },
            stroke: { enabled: true, color: "url(x)", width: 2, dash: "solid" },
          },
          {
            id: "tb1",
            kind: "table",
            x: 0,
            y: 0,
            w: 300,
            h: 120,
            columns: [100, 0, -5, Number.NaN],
            rows: [50, Number.POSITIVE_INFINITY],
            cells: [
              {
                row: 0,
                col: 0,
                rowSpan: 1,
                colSpan: 1,
                html: "<p>Cell<script>alert(1)</script><img src=x onerror=x></p>",
                style: { color: "javascript:alert(1)" },
              },
              { row: 1, col: 0, html: "" },
              { row: 0, col: 1 },
            ],
          },
          {
            id: "tb2",
            kind: "table",
            x: 0,
            y: 0,
            w: 250,
            h: 90,
            columns: [],
            rows: [],
            cells: [],
          },
        ],
        {
          pageBackground: "url(https://evil.test/x)",
          guidesV: [1, Number.NaN, "2", 3],
          guidesH: [Number.POSITIVE_INFINITY, 4],
        },
      ),
    );

    expect(doc.pageBackground).toBe("#ffffff");
    expect(doc.pages[0].background).toBe("");
    expect(doc.guidesV).toEqual([1, 3]);
    expect(doc.guidesH).toEqual([4]);

    const page = doc.pages[0];
    expect(page.background).toBe("");

    const shape = page.objects.find((obj) => obj.id === "sh1") as any;
    expect(shape.shape).toBe("rect");
    expect(shape.fill.color).toBe("#e8dfd0");
    expect(shape.fill.color2).toBe("#12345678");
    expect(shape.fill.angle).toBe(36000);
    expect(shape.stroke.color).toBe("#1e1b16");

    const table = page.objects.find((obj) => obj.id === "tb1") as any;
    expect(table.columns).toEqual([100]);
    expect(table.rows).toEqual([50]);
    expect(table.cells).toHaveLength(2);
    expect(table.cells[0].html).toBe("<p>Cell</p>");
    expect(table.cells[0].style.color).toBe("#1e1b16");
    expect(table.cells[1].html).toBe("");

    const emptyTable = page.objects.find((obj) => obj.id === "tb2") as any;
    expect(emptyTable.columns).toEqual([250]);
    expect(emptyTable.rows).toEqual([90]);
    expect(emptyTable.cells).toHaveLength(1);
    expect(emptyTable.cells[0].html).toBe("");
  });

  test("clamps damaged page geometry and drops invalid objects", () => {
    const doc = normalizeDoc(
      docWith(
        [
          { id: "bad-geometry", kind: "text", x: Number.NaN, y: 0, w: 10, h: 10 },
          { id: "bad-kind", kind: "unknown", x: 0, y: 0, w: 10, h: 10 },
          { id: "clamped", kind: "shape", x: -9e9, y: 9e9, w: 1e9, h: 0 },
        ],
        {
          pageW: -50,
          pageH: "not-a-number",
          margins: { top: 9e9, right: -5, bottom: "x", left: Number.NaN },
          title: "   ",
          pages: [
            null,
            {
              id: "valid",
              name: "",
              background: "red",
              objects: [
                { id: "bad-geometry", kind: "text", x: Number.NaN, y: 0, w: 10, h: 10 },
                { id: "bad-kind", kind: "unknown", x: 0, y: 0, w: 10, h: 10 },
                { id: "clamped", kind: "shape", x: -9e9, y: 9e9, w: 1e9, h: 0 },
              ],
            },
          ],
        },
      ),
    );

    expect(doc.title).toBe("Untitled publication");
    expect(doc.pageW).toBe(72);
    expect(doc.pageH).toBe(792);
    expect(doc.margins).toEqual({ top: 792, right: 0, bottom: 54, left: 54 });
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0].name).toBe("Page 1");
    expect(doc.pages[0].background).toBe("");
    expect(doc.pages[0].objects.map((obj) => obj.id)).toEqual(["clamped"]);
    const clamped = doc.pages[0].objects[0] as any;
    expect(clamped.x).toBe(-1_000_000);
    expect(clamped.y).toBe(1_000_000);
    expect(clamped.w).toBe(1_000_000);
    expect(clamped.h).toBe(1);
  });
});

describe("project file parsing", () => {
  test("rejects bad JSON, wrong magic and damaged documents", () => {
    const bad = [
      "not json",
      "[]",
      JSON.stringify({ magic: "other", doc: { pages: [{ objects: [] }] } }),
      JSON.stringify({ magic: "presswork.publication" }),
      JSON.stringify({ magic: "presswork.publication", doc: { pages: [] } }),
      JSON.stringify({
        magic: "presswork.publication",
        doc: { pages: [{ objects: [] }], pageW: "612", pageH: 792 },
      }),
      JSON.stringify({
        magic: "presswork.publication",
        doc: { pages: [null, "x"], pageW: 612, pageH: 792 },
      }),
    ];
    for (const text of bad) expect(() => parseProject(text)).toThrow();
  });

  test("a loaded project is fully normalized before use", () => {
    const raw = docWith([
      {
        id: "t1",
        kind: "text",
        x: 10,
        y: 10,
        w: 100,
        h: 50,
        html: '<p>Hello<script>alert(1)</script><img src="https://evil.test/x.png"></p>',
        style: { color: "url(javascript:alert(1))" },
      },
      { id: "im1", kind: "image", x: 0, y: 0, w: 10, h: 10, src: "https://evil.test/x.png" },
    ]);
    const parsed = parseProject(serializeProject(raw));
    const text = parsed.pages[0].objects[0] as any;
    expect(text.html).toBe("<p>Hello</p>");
    expect(text.style.color).toBe("#1e1b16");
    expect(parsed.pages[0].objects.filter((obj) => obj.kind === "image")).toEqual([]);
  });
});
