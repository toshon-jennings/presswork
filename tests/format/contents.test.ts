import { describe, expect, test } from "bun:test";
import { ChunkType, parseContents } from "../../src/format/pub/contents";
import { StreamFormatError } from "../../src/format/pub/binary";
import { Bytes, concat, container, prop, prop16, record, seqBlock, sizedBlock } from "./synthetic";

const HEADER = 0x40;
const PAGE_W_EMU = 7772400;
const PAGE_H_EMU = 10058400;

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

  // The trailer starts with its own length, then the directory block.
  const trailerOffset = HEADER + area.length;
  const trailerLength = 6 + directory.length;
  const body = new Bytes().push(new Uint8Array(HEADER)).push(area.bytes());
  body.setU32(0x1a, trailerOffset);
  body.u32(trailerLength).push(sizedBlock(0x00, 0x90, directory.bytes()));
  return body.bytes();
}

function sampleChunks(): Chunk[] {
  const document = concat([
    container(0x12, concat([prop(0x01, PAGE_W_EMU), prop(0x02, PAGE_H_EMU)])),
    // The page list skips its own header block (id 1) and keeps the id-0 entries.
    container(0x02, concat([prop16(0x01, 2), prop(0x00, 1), prop(0x00, 2)])),
  ]);
  const palette = sizedBlock(
    0x00,
    0xa0,
    container(0x00, prop(0x01, 0x0000ff00)),
  );
  const page = concat([
    prop(0x0a, 5),
    container(0x02, concat([seqBlock(0x00, 3), seqBlock(0x00, 4)])),
  ]);
  const shape = concat([prop(0xaa, 1270000), prop(0xab, 635000), prop(0x27, 7)]);
  return [
    { type: ChunkType.DOCUMENT, parent: 0, body: document },
    { type: ChunkType.PALETTE, parent: 0, body: palette },
    { type: ChunkType.PAGE, parent: 0, body: page },
    { type: ChunkType.SHAPE, parent: 2, body: shape },
  ];
}

describe("Contents reader", () => {
  test("reads the page size, the page list, a page and a shape", () => {
    const contents = parseContents(buildContents(sampleChunks()));
    expect(contents.widthEmu).toBe(PAGE_W_EMU);
    expect(contents.heightEmu).toBe(PAGE_H_EMU);
    expect(contents.pageList).toEqual([1, 2]);
    expect(contents.paletteColors).toEqual([{ r: 0, g: 255, b: 0 }]);

    const page = contents.pages.get(2);
    expect(page).toBeDefined();
    expect(page!.bgShapeSeqNum).toBe(5);
    expect(page!.shapeSeqNums).toEqual([3, 4]);
    expect(page!.isDummy).toBe(false);
    expect(page!.isMaster).toBe(false);

    const shape = contents.shapeInfos.get(3);
    expect(shape).toBeDefined();
    expect(shape!.chunkType).toBe(ChunkType.SHAPE);
    expect(shape!.parentSeqNum).toBe(2);
    expect(shape!.widthEmu).toBe(1270000);
    expect(shape!.heightEmu).toBe(635000);
    expect(shape!.textId).toBe(7);
    expect(shape!.isGroup).toBe(false);
  });

  test("a stream with no trailer directory returns an empty result", () => {
    const contents = parseContents(new Bytes().zeros(0x40).bytes());
    expect(contents.pages.size).toBe(0);
    expect(contents.shapeInfos.size).toBe(0);
    expect(contents.widthEmu).toBe(0);
  });

  test("a stream cut inside its trailer is named", () => {
    const bytes = buildContents(sampleChunks());
    const cut = bytes.subarray(0, bytes.length - 40);
    expect(() => parseContents(cut)).toThrow(StreamFormatError);
    expect(() => parseContents(cut)).toThrow(/Contents/);
  });

  test("the no-directory sentinel returns an empty result", () => {
    const bytes = buildContents(sampleChunks());
    new DataView(bytes.buffer).setUint32(0x1a, 0xffffffff, true);
    expect(parseContents(bytes).pages.size).toBe(0);
  });

  test("a trailer that points past the end is named", () => {
    const bytes = buildContents(sampleChunks());
    new DataView(bytes.buffer).setUint32(0x1a, bytes.length + 100, true);
    expect(() => parseContents(bytes)).toThrow(/Contents/);
  });

  test("a chunk whose length runs past the end is named", () => {
    const bytes = buildContents(sampleChunks());
    // The first chunk sits right after the fixed header.
    new DataView(bytes.buffer).setUint32(HEADER, 0xffff, true);
    expect(() => parseContents(bytes)).toThrow(/Contents/);
  });
});
