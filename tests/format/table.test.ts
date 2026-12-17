import { describe, expect, test } from "bun:test";
import { ChunkType, parseContents } from "../../src/format/pub/contents";
import { buildDocument, importPub, type PubModel } from "../../src/format/pub/index";
import { parseProject, serializeProject } from "../../src/format/project";
import { tableGrid } from "../../src/format/tableLayout";
import { tableObject } from "../../src/model/doc";
import { DEFAULT_TEXT_STYLE, type TableCell } from "../../src/model/types";
import { Bytes, concat, container, prop, prop16, record, seqBlock, sizedBlock } from "./synthetic";

const HEADER = 0x40;

type Chunk = { type: number; parent: number; body: Uint8Array };

/** A Contents stream: header, chunk records, then the chunk directory trailer. */
function buildContents(chunks: Chunk[]): Uint8Array {
  const area = new Bytes();
  const offsets: number[] = [];
  for (const chunk of chunks) {
    offsets.push(HEADER + area.length);
    area.push(record(chunk.body));
  }
  const directory = new Bytes();
  chunks.forEach((chunk, i) => {
    directory.push(
      container(0x00, concat([prop16(0x02, chunk.type), prop(0x04, offsets[i]), prop(0x05, chunk.parent)])),
    );
  });

  const trailerOffset = HEADER + area.length;
  const trailerLength = 6 + directory.length;
  const body = new Bytes().push(new Uint8Array(HEADER)).push(area.bytes());
  body.setU32(0x1a, trailerOffset);
  body.u32(trailerLength).push(sizedBlock(0x00, 0x90, directory.bytes()));
  return body.bytes();
}

/** One `{0x01 end, 0x02 size}` grid entry, as the table record stores it. */
function gridEntry(end: number, size: number): Uint8Array {
  return container(0x00, concat([prop(0x01, end), prop(0x02, size)]));
}

/** One cell record: grid corners and, when given, four EMU text margins. */
function cellRecord(
  row: number,
  col: number,
  lastRow: number,
  lastCol: number,
  margin: number | null = null,
): Uint8Array {
  const parts = [prop16(0x01, row), prop16(0x02, lastRow), prop16(0x03, col), prop16(0x04, lastCol)];
  if (margin !== null) {
    parts.push(prop(0x0a, margin), prop(0x0b, margin), prop(0x0c, margin), prop(0x0d, margin));
  }
  return container(0x00, concat(parts));
}

/**
 * A page with one table: two rows by three columns, the first row's second and
 * third squares merged, and four cell records for the four visible cells.
 */
function tableChunks(): Chunk[] {
  const document = concat([container(0x12, concat([prop(0x01, 7772400), prop(0x02, 10058400)]))]);
  const page = container(0x02, concat([seqBlock(0x00, 2)]));
  const table = concat([
    prop16(0x66, 2),
    prop16(0x67, 3),
    prop(0x68, 2540000),
    prop(0x69, 1270000),
    prop(0x6b, 3),
    sizedBlock(0x6d, 0xa0, concat([gridEntry(1, 254000), gridEntry(2, 254000), gridEntry(3, 254000), gridEntry(4, 635000), gridEntry(5, 635000)])),
  ]);
  const cells = container(
    0x02,
    concat([
      cellRecord(0, 0, 0, 0, 91440),
      cellRecord(0, 1, 0, 2),
      cellRecord(1, 0, 1, 0),
      cellRecord(1, 1, 1, 1),
      cellRecord(1, 2, 1, 2),
    ]),
  );
  return [
    { type: ChunkType.DOCUMENT, parent: 0, body: document },
    { type: ChunkType.PAGE, parent: 0, body: page },
    { type: ChunkType.TABLE, parent: 1, body: table },
    { type: ChunkType.CELLS, parent: 2, body: cells },
  ];
}

function escapedParagraph(text: string) {
  return { style: {}, spans: [{ text, style: {} }] };
}

/** A model with one table shape on page 1 whose story holds `cellTexts`. */
function tableModel(
  cellTexts: string[],
  cells: PubModel["contents"]["cells"],
  tableCells = new Map<number, number[]>(),
  grid = { rows: 2, columns: 2 },
): PubModel {
  return {
    contents: {
      widthEmu: 7772400,
      heightEmu: 10058400,
      pageList: [1],
      pages: new Map([
        [
          1,
          {
            seqNum: 1,
            bgShapeSeqNum: null,
            shapeSeqNums: [5],
            isMaster: false,
            appliedMasterSeqNum: null,
            isDummy: false,
          },
        ],
      ]),
      shapeInfos: new Map([
        [
          5,
          {
            seqNum: 5,
            parentSeqNum: 1,
            chunkType: ChunkType.TABLE,
            isGroup: false,
            isTable: true,
            textId: 3,
            widthEmu: 0,
            heightEmu: 0,
            valign: null,
            borderImageId: null,
            cropType: null,
            table: {
              rows: grid.rows,
              columns: grid.columns,
              cellsSeqNum: 9,
              columnSizesEmu: [1270000, 1270000],
              rowSizesEmu: [635000, 635000],
            },
          },
        ],
      ]),
      paletteColors: [],
      cells,
    },
    quill: {
      texts: new Map([[3, { blockIndex: 0, paragraphs: cellTexts.map(escapedParagraph) }]]),
      fonts: [],
      textColors: [],
      defaultCharStyles: [],
      defaultParaStyles: [],
      tableCells,
    },
    escher: {
      shapes: new Map([
        [
          5,
          {
            seqNum: 5,
            shapeType: 202,
            isGroupLeader: false,
            flipH: false,
            flipV: false,
            coordsEmu: { xs: -1270000, ys: -635000, xe: 1270000, ye: 635000 },
            imgIndex: null,
            fill: null,
            line: null,
            rotation: 0,
            marginsEmu: null,
            numColumns: null,
            columnSpacingEmu: null,
            shadow: null,
            crop: null,
          },
        ],
      ]),
      topLevel: [],
      delayIndices: [],
    },
    images: [],
    warnings: [],
    version: "Publisher 2002–2019",
  };
}

const fourCells: PubModel["contents"]["cells"] = new Map([
  [
    9,
    [
      { row: 0, col: 0, lastRow: 0, lastCol: 0, marginsEmu: { left: 91440, top: 91440, right: 91440, bottom: 91440 } },
      { row: 0, col: 1, lastRow: 0, lastCol: 1, marginsEmu: null },
      { row: 1, col: 0, lastRow: 1, lastCol: 0, marginsEmu: null },
      { row: 1, col: 1, lastRow: 1, lastCol: 1, marginsEmu: null },
    ],
  ],
]);

describe("table records", () => {
  test("reads the grid, the column and row sizes and the cell list", () => {
    const contents = parseContents(buildContents(tableChunks()));
    const shape = contents.shapeInfos.get(2);
    expect(shape).toBeDefined();
    expect(shape!.isTable).toBe(true);
    expect(shape!.table).not.toBeNull();
    expect(shape!.table!.rows).toBe(2);
    expect(shape!.table!.columns).toBe(3);
    expect(shape!.table!.cellsSeqNum).toBe(3);
    // Columns come first in the size list, then the rows.
    expect(shape!.table!.columnSizesEmu).toEqual([254000, 254000, 254000]);
    expect(shape!.table!.rowSizesEmu).toEqual([635000, 635000]);

    const cells = contents.cells.get(3);
    expect(cells).toBeDefined();
    expect(cells!.length).toBe(5);
    expect(cells![1]).toMatchObject({ row: 0, col: 1, lastRow: 0, lastCol: 2 });
    expect(cells![0].marginsEmu?.left).toBe(91440);
    expect(cells![1].marginsEmu).toBeNull();
  });

  test("a non-table shape keeps a null table record", () => {
    const chunks = tableChunks();
    chunks[2] = { type: ChunkType.SHAPE, parent: 1, body: prop(0x27, 4) };
    const shape = parseContents(buildContents(chunks)).shapeInfos.get(2);
    expect(shape!.isTable).toBe(false);
    expect(shape!.table).toBeNull();
  });
});

describe("table import", () => {
  test("a table story becomes a real table with one cell of text per grid square", () => {
    const { doc, report } = buildDocument(
      tableModel(["One\u000f", "Two\u000f", "Three\u000f", "Four\u000f"], fourCells),
      "table.pub",
      { measureText: false },
    );
    const table = doc.pages[0].objects.find((obj) => obj.kind === "table");
    expect(table).toBeDefined();
    if (!table || table.kind !== "table") return;
    expect(table.cells.map((cell) => cell.html.replace(/<[^>]+>/g, ""))).toEqual([
      "One",
      "Two",
      "Three",
      "Four",
    ]);
    expect(table.cells[1]).toMatchObject({ row: 0, col: 1, rowSpan: 1, colSpan: 1 });
    // Stored sizes in EMU reach the object in points.
    expect(table.columns).toEqual([100, 100]);
    expect(table.rows).toEqual([50, 50]);
    // A 0.1 in cell margin is 7.2 pt of padding.
    expect(table.cells[0].style.padding).toBeCloseTo(7.2, 1);
    expect(report.tables).toBe(1);
    expect(report.issues.some((issue) => issue.detail.includes("rebuilt as a 2 × 2"))).toBe(true);
    expect(report.issues.some((issue) => issue.detail.startsWith("Table flattened"))).toBe(false);
  });

  test("a story with no separators is split at the TCD cell ends", () => {
    const twoCells: PubModel["contents"]["cells"] = new Map([
      [
        9,
        [
          { row: 0, col: 0, lastRow: 0, lastCol: 0, marginsEmu: null },
          { row: 0, col: 1, lastRow: 0, lastCol: 1, marginsEmu: null },
        ],
      ],
    ]);
    // "One\rTwo\rThree": the first cell ends after "Two"'s paragraph mark, the second at the end.
    const { doc, report } = buildDocument(
      tableModel(["One", "Two", "Three"], twoCells, new Map([[0, [8, 13]]]), {
        rows: 1,
        columns: 2,
      }),
      "table.pub",
      { measureText: false },
    );
    const table = doc.pages[0].objects.find((obj) => obj.kind === "table");
    expect(table).toBeDefined();
    if (!table || table.kind !== "table") return;
    expect(table.cells).toHaveLength(2);
    expect(table.cells[0].html).toContain("One");
    expect(table.cells[0].html).toContain("Two");
    expect(table.cells[1].html).toContain("Three");
    expect(table.cells[1].html).not.toContain("One");
    expect(report.issues.some((issue) => issue.detail.startsWith("Table flattened"))).toBe(false);
  });

  test("a story that cannot be paired with its cells keeps the text and says so", () => {
    const { doc, report } = buildDocument(
      tableModel(["Para one\u000f", "Para two\u000f", "Para three\u000f"], new Map()),
      "table.pub",
      { measureText: false },
    );
    const page = doc.pages[0];
    expect(page.objects.some((obj) => obj.kind === "table")).toBe(false);
    const text = page.objects.find((obj) => obj.kind === "text");
    expect(text).toBeDefined();
    expect(report.tables).toBe(1);
    expect(report.issues.some((issue) => issue.detail.startsWith("Table flattened"))).toBe(true);
  });

  test("table cell fills and rules from real Publisher fixtures reach the model", async () => {
    const load = async (name: string) => {
      const base = `tests/fixtures/publisher/officeimo/${name}/native-${name.toLowerCase()}`;
      const bytes = new Uint8Array(await Bun.file(`${base}.pub`).arrayBuffer());
      return importPub(bytes, `${base}.pub`, { measureText: false });
    };
    const fills = await load("TableUtilityPairFills");
    const tables = fills.doc.pages[0].objects.filter((obj) => obj.kind === "table");
    expect(tables).toHaveLength(2);
    if (tables[0].kind !== "table" || tables[1].kind !== "table") return;
    expect(tables[0].cells.map((cell) => cell.fill)).toEqual(["#ffe0a0", "#a0e0ff", undefined, "#b4f0b4"]);
    expect(tables[0].cells[0].borders?.left).toEqual({ color: "#ff0000", width: 2 });
    expect(tables[0].cells[0].borders?.top).toEqual({ color: "#0000ff", width: 3 });
    expect(tables[0].cells[3].borders?.right).toEqual({ color: "#ff00ff", width: 4 });
    expect(tables[0].cells[3].borders?.bottom).toEqual({ color: "#00ffff", width: 2 });
    expect(tables[1].cells[1].borders).toBeUndefined();
    expect(tables[1].cells[3].fill).toBe("#b4f0b4");
    expect(fills.report.issues.some((issue) => /cell.*not recovered/i.test(issue.detail))).toBe(false);

    const borders = await load("TableUtilityPairBorders");
    const bordered = borders.doc.pages[0].objects.filter((obj) => obj.kind === "table");
    if (bordered[1].kind !== "table") return;
    expect(bordered[1].cells[0].fill).toBeUndefined();
    expect(bordered[1].cells[0].borders?.left).toEqual({ color: "#ff0000", width: 2 });

    const styled = await load("TableUtilityPairStyled");
    const styledTables = styled.doc.pages[0].objects.filter((obj) => obj.kind === "table");
    if (styledTables[0].kind !== "table") return;
    expect(styledTables[0].cells[2].borders?.top).toEqual({ color: "#800080", width: 1 });
    expect(styledTables[0].cells[3].fill).toBe("#b4f0b4");
  });

  test("merged table cells keep their spans, text, fills, and rules", async () => {
    const base = "tests/fixtures/publisher/officeimo/TableMergedDecoration/native-tablemergeddecoration";
    const bytes = new Uint8Array(await Bun.file(`${base}.pub`).arrayBuffer());
    const { doc, report } = importPub(bytes, `${base}.pub`, { measureText: false });
    const table = doc.pages[0].objects.find((obj) => obj.kind === "table");
    expect(table).toBeDefined();
    if (!table || table.kind !== "table") return;
    expect(table.cells.map((cell) => [cell.row, cell.col, cell.rowSpan, cell.colSpan])).toEqual([
      [0, 0, 1, 2],
      [0, 2, 1, 1],
      [0, 3, 1, 1],
      [1, 0, 2, 1],
      [1, 1, 1, 1],
      [2, 1, 1, 1],
      [1, 2, 2, 2],
    ]);
    const text = table.cells.map((cell) => cell.html.replace(/<[^>]+>/g, "").trim());
    expect(text).toEqual(["Horizontal", "R1C3", "R1C4", "Vertical", "R2C2", "R3C2", "BlockSecond line"]);
    expect(table.cells[0].fill).toBe("#ffe0a0");
    expect(table.cells[3].fill).toBe("#a0e0ff");
    expect(table.cells[6].fill).toBe("#b4f0b4");
    expect(table.cells[0].borders?.left).toEqual({ color: "#008000", width: 0.5 });
    expect(report.issues.some((issue) => issue.detail.startsWith("Table flattened"))).toBe(false);

    const reopened = parseProject(serializeProject(doc));
    const again = reopened.pages[0].objects.find((obj) => obj.kind === "table");
    if (!again || again.kind !== "table") return;
    expect(again.cells.map((cell) => cell.fill)).toEqual(table.cells.map((cell) => cell.fill));
    expect(again.cells.map((cell) => cell.borders)).toEqual(table.cells.map((cell) => cell.borders));
  });

  test("a merged cell spans its columns in the drawn grid", () => {
    const cells: TableCell[] = [
      { row: 0, col: 0, rowSpan: 1, colSpan: 2, html: "Wide", style: { ...DEFAULT_TEXT_STYLE } },
      { row: 1, col: 0, rowSpan: 1, colSpan: 1, html: "A", style: { ...DEFAULT_TEXT_STYLE } },
      { row: 1, col: 1, rowSpan: 1, colSpan: 1, html: "B", style: { ...DEFAULT_TEXT_STYLE } },
    ];
    const obj = tableObject({ columns: [100, 50], rows: [40, 40], cells, w: 300, h: 160 });
    const grid = tableGrid(obj);
    expect(grid.columns).toEqual([200, 100]);
    expect(grid.rows).toEqual([80, 80]);
  });
});
