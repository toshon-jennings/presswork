import { describe, expect, test } from "bun:test";
import { parseEscherDelayStm, parseEscherStm } from "../../src/format/pub/escher";
import { StreamFormatError } from "../../src/format/pub/binary";
import { Bytes, concat, record } from "./synthetic";

const DGG = 0xf000;
const BSTORE = 0xf001;
const DG = 0xf002;
const SPGR = 0xf003;
const SP = 0xf004;
const FSPGR = 0xf009;
const FSP = 0xf00a;
const FOPT = 0xf00b;
const CLIENT_ANCHOR = 0xf010;
const CLIENT_DATA = 0xf011;
const BLIP_PNG = 0xf01e;

const SHAPE_ID = 7;

function escherRecord(initial: number, type: number, body: Uint8Array, tail = 0): Uint8Array {
  return concat([new Bytes().u16(initial).u16(type).u32(body.length).bytes(), body, new Uint8Array(tail)]);
}

function pairs(entries: [number, number][]): Uint8Array {
  const out = new Bytes();
  for (const [id, value] of entries) out.u16(id).u32(value);
  return out.bytes();
}

function anchor(): Uint8Array {
  const values = pairs([
    [0x2001, 0],
    [0x2002, 0],
    [0x2003, 1000000],
    [0x2004, 500000],
  ]);
  return escherRecord(0, CLIENT_ANCHOR, concat([new Bytes().zeros(4).bytes(), values]));
}

function clientData(): Uint8Array {
  return escherRecord(0, CLIENT_DATA, concat([new Bytes().zeros(4).bytes(), pairs([[0x6801, SHAPE_ID]])]));
}

function properties(): Uint8Array {
  const values: [number, number][] = [
    [0x0180, 0], // solid fill
    [0x0181, 0x00ff0000], // red
    [0x0182, 0xffff], // opaque
    [0x01ff, (1 << 19) | (1 << 3)], // a line exists
    [0x01c0, 0x00008000], // green line
    [0x01cb, 12700], // 1 pt
    [0x0081, 18288], // left text margin
  ];
  return escherRecord(values.length << 4, FOPT, pairs(values));
}

function shape(): Uint8Array {
  const fsp = escherRecord(1 << 4, FSP, concat([new Bytes().zeros(4).u32(0).bytes()]));
  return escherRecord(
    0x000f,
    SP,
    concat([fsp, properties(), anchor(), clientData()]),
  );
}

function buildEscherStm(): Uint8Array {
  const bstore = escherRecord(0x000f, BSTORE, new Uint8Array(0));
  const dgg = escherRecord(0x000f, DGG, bstore, 4);
  const spgr = escherRecord(0x000f, SPGR, shape());
  const dg = escherRecord(0x000f, DG, spgr, 4);
  return concat([dgg, dg]);
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03]);

function buildDelayStm(): Uint8Array {
  const body = concat([new Bytes().zeros(0x11).bytes(), PNG]);
  return escherRecord(0x6e0 << 4, BLIP_PNG, body);
}

describe("Escher reader", () => {
  test("reads a shape record with geometry, fill, line and margins", () => {
    const escher = parseEscherStm(buildEscherStm());
    const found = escher.shapes.get(SHAPE_ID);
    expect(found).toBeDefined();
    expect(found!.shapeType).toBe(1);
    expect(found!.coordsEmu).toEqual({ xs: 0, ys: 0, xe: 1000000, ye: 500000 });
    expect(found!.fill).toEqual({ kind: "solid", colorRef: 0x00ff0000, opacity: 1 });
    expect(found!.line).toEqual({ colorRef: 0x00008000, widthEmu: 12700 });
    expect(found!.marginsEmu!.left).toBe(18288);
    expect(found!.marginsEmu!.top).toBe(36576);
    expect(escher.topLevel).toHaveLength(1);
    expect(escher.topLevel[0]).toEqual({ isGroup: false, seqNum: SHAPE_ID, children: [], order: 0 });
    expect(escher.delayIndices).toEqual([]);
  });

  test("reads a PNG picture from the delay stream", () => {
    const images = parseEscherDelayStm(buildDelayStm());
    expect(images).toHaveLength(1);
    expect(images[0].type).toBe("png");
    expect(images[0].data).toEqual(PNG);
  });

  test("a record that runs past the end of the drawing stream is named", () => {
    const bytes = buildEscherStm();
    const cut = bytes.subarray(0, bytes.length - 12);
    expect(() => parseEscherStm(cut)).toThrow(StreamFormatError);
    expect(() => parseEscherStm(cut)).toThrow("Escher/EscherStm");
  });

  test("a picture record that runs past the end is named", () => {
    const bytes = buildDelayStm();
    const cut = bytes.subarray(0, bytes.length - 4);
    expect(() => parseEscherDelayStm(cut)).toThrow("Escher/EscherDelayStm");
  });

  test("empty streams return nothing instead of throwing", () => {
    expect(parseEscherStm(new Uint8Array(0)).shapes.size).toBe(0);
    expect(parseEscherDelayStm(new Uint8Array(0))).toEqual([]);
  });
});
