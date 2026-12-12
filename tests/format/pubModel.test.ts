import { describe, expect, test } from "bun:test";
import { buildDocument, parsePubModel, type PubModel } from "../../src/format/pub/index";
import { Bytes, compoundFile } from "./synthetic";

const SECTOR = 512;
const PAYLOAD = new Bytes().ascii("MAGIC").zeros(4195).bytes();

/** A file whose Contents stream claims more sectors than the file holds. */
function cutContents(): Uint8Array {
  return compoundFile(PAYLOAD, "Contents", false).subarray(0, SECTOR * 3);
}

function emptyModel(warnings: string[]): PubModel {
  return {
    contents: {
      widthEmu: 7772400,
      heightEmu: 10058400,
      pageList: [],
      pages: new Map(),
      shapeInfos: new Map(),
      paletteColors: [],
      cells: new Map(),
    },
    quill: {
      texts: new Map(),
      fonts: [],
      textColors: [],
      defaultCharStyles: [],
      defaultParaStyles: [],
      tableCells: new Map(),
    },
    escher: { shapes: new Map(), topLevel: [], delayIndices: [] },
    images: [],
    warnings,
    version: "Publisher 2002–2019",
  };
}

/** One page with `count` plain filled shapes, to exercise the per-page cap. */
function bulkModel(count: number): PubModel {
  const model = emptyModel([]);
  const seqs = Array.from({ length: count }, (_, index) => index + 1);
  model.contents.pageList = [1];
  model.contents.pages = new Map([
    [
      1,
      {
        seqNum: 1,
        bgShapeSeqNum: null,
        shapeSeqNums: seqs,
        isMaster: false,
        appliedMasterSeqNum: null,
        isDummy: false,
      },
    ],
  ]);
  model.contents.paletteColors = [{ r: 0, g: 0, b: 0 }];
  for (const seq of seqs) {
    model.contents.shapeInfos.set(seq, {
      seqNum: seq,
      parentSeqNum: 0,
      chunkType: 0,
      isGroup: false,
      isTable: false,
      textId: null,
      widthEmu: 914400,
      heightEmu: 914400,
      valign: null,
      borderImageId: null,
      cropType: null,
      table: null,
    });
    model.escher.shapes.set(seq, {
      seqNum: seq,
      shapeType: 1,
      isGroupLeader: false,
      flipH: false,
      flipV: false,
      coordsEmu: { xs: 0, ys: 0, xe: 914400, ye: 914400 },
      imgIndex: null,
      fill: { kind: "solid", colorRef: 0 },
      line: null,
      rotation: 0,
      marginsEmu: null,
      numColumns: null,
      columnSpacingEmu: null,
      shadow: null,
      crop: null,
    });
  }
  return model;
}

describe("import model", () => {
  test("a cut Contents stream is reported as damage, not as absence", () => {
    let message = "";
    try {
      parsePubModel(cutContents());
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('Stream "Contents" is truncated');
    expect(message).not.toContain("no Contents stream");
  });

  test("a file with no Contents stream still says so", () => {
    const other = compoundFile(PAYLOAD, "OtherStream", false);
    expect(() => parsePubModel(other)).toThrow(/no Contents stream/);
  });

  test("container warnings reach the import report", () => {
    const warning = 'Stream "Escher/EscherDelayStm" is truncated: sector 12 is past the end of the file.';
    const { report } = buildDocument(emptyModel([warning]), "cut.pub");
    expect(report.warnings).toContain(warning);
  });

  test("a page stops at 1,500 objects and reports the rest", () => {
    const { doc, report } = buildDocument(bulkModel(1605), "huge.pub");
    expect(doc.pages[0].objects.length).toBe(1500);
    const limit = report.issues.find((issue) => issue.detail.startsWith("Page limit reached"));
    expect(limit).toBeDefined();
    expect(limit?.detail).toContain("105 further objects");
    expect(limit?.detail).toContain("1,500 per page");
  });
});
