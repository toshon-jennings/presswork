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
    },
    quill: { texts: new Map(), fonts: [], textColors: [], defaultCharStyles: [], defaultParaStyles: [] },
    escher: { shapes: new Map(), topLevel: [], delayIndices: [] },
    images: [],
    warnings,
    version: "Publisher 2002–2019",
  };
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
});
