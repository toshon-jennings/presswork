import { describe, expect, test } from "bun:test";
import { parseQuill } from "../../src/format/pub/quill";
import { StreamFormatError } from "../../src/format/pub/binary";
import { Bytes, concat, flag, prop, record } from "./synthetic";

const TABLE_AT = 0x18;
const REFS_AT = TABLE_AT + 8;
const CHUNKS = ["TEXT", "STRS", "SYID", "TCD ", "FDPC", "FDPP", "FONT", "PL  "];
const TEXT_AT = REFS_AT + CHUNKS.length * 24;
const TEXT = "Hello\rWorld";
const STORY_ID = 42;

function characterStyle(blocks: Uint8Array[]): Uint8Array {
  return record(concat(blocks));
}

function buildQuill(): Uint8Array {
  // Chunk offsets point at the payload; the reference carries the length.
  const textChunk = new Bytes().utf16(TEXT).bytes();
  const strsChunk = new Bytes().u32(1).u32(8).u32(0).u32(TEXT.length).bytes();
  const syidChunk = new Bytes().u32(0).u32(1).u32(STORY_ID).bytes();
  // Two cells: "Hello\r" ends at byte 12 (stored 10, without its mark) and
  // "World" ends at byte 22, the story length.
  const tcdChunk = new Bytes().u32(1).zeros(8).u32(10).u32(22).bytes();

  const bold = characterStyle([flag(0x02), prop(0x0c, 18 * 12700)]);
  const italic = characterStyle([flag(0x03), prop(0x0c, 12 * 12700), prop(0x2e, 3)]);
  // 2-byte count, 6 bytes of padding, one text offset and one chunk offset per run.
  const runTable = new Bytes()
    .u16(2)
    .zeros(6)
    .u32(TEXT_AT + 10)
    .u32(TEXT_AT + 22)
    .u16(20)
    .u16(20 + bold.length)
    .bytes();
  const fdpcChunk = concat([runTable, bold, italic]);

  const paraStyle = characterStyle([prop(0x04, 2), prop(0x13, 45720)]);
  const paraTable = new Bytes().u16(1).zeros(6).u32(TEXT_AT + 22).u16(14).bytes();
  const fdppChunk = concat([paraTable, paraStyle]);

  const fontChunk = concat([
    new Bytes().u32(0).u32(2).zeros(12).zeros(8).bytes(),
    new Bytes().u16("Georgia".length).utf16("Georgia").u32(0).bytes(),
    new Bytes().u16(0).u32(0).bytes(),
  ]);

  const colours = new Bytes().u8(0x01).u8(0x20).u32(0x0000ff00).bytes();
  const plChunk = concat([new Bytes().u32(1).zeros(8).u32(4 + colours.length).bytes(), colours]);

  const chunks = [textChunk, strsChunk, syidChunk, tcdChunk, fdpcChunk, fdppChunk, fontChunk, plChunk];
  const stream = new Bytes().zeros(TABLE_AT).u16(0).u16(chunks.length).u32(0xffffffff);
  let offset = TEXT_AT;
  chunks.forEach((chunk, i) => {
    stream.u16(0).ascii(CHUNKS[i]).u16(0).zeros(4).ascii("    ").u32(offset).u32(chunk.length);
    offset += chunk.length;
  });
  expect(stream.length).toBe(TEXT_AT);
  chunks.forEach((chunk) => stream.push(chunk));
  return stream.bytes();
}

describe("Quill reader", () => {
  test("reads text, character runs, a paragraph and the font and colour tables", () => {
    const quill = parseQuill(buildQuill());
    expect(quill.fonts).toEqual(["Georgia", ""]);
    expect(quill.textColors).toEqual([0x0000ff00]);

    const story = quill.texts.get(STORY_ID);
    expect(story).toBeDefined();
    expect(story!.paragraphs).toHaveLength(1);
    const paragraph = story!.paragraphs[0];
    expect(paragraph.spans.map((span) => span.text)).toEqual(["Hello", "\nWorld"]);
    expect(paragraph.spans[0].style.bold).toBe(true);
    expect(paragraph.spans[0].style.textSizePt).toBe(18);
    expect(paragraph.spans[1].style.italic).toBe(true);
    expect(paragraph.spans[1].style.textSizePt).toBe(12);
    expect(paragraph.spans[1].style.colorIndex).toBe(3);
    expect(paragraph.style.align).toBe(2);
    expect(paragraph.style.spaceAfterEmu).toBe(45720);
  });

  test("reads the TCD cell ends, keyed by the story's block index", () => {
    const quill = parseQuill(buildQuill());
    // TCD ends are exclusive character offsets; the final cell can be left open.
    expect(quill.tableCells.get(0)).toEqual([11, 22]);
  });

  test("zeroes return an empty result instead of a story", () => {
    const quill = parseQuill(new Bytes().zeros(64).bytes());
    expect(quill.texts.size).toBe(0);
    expect(quill.fonts).toEqual([]);
    expect(quill.textColors).toEqual([]);
  });

  test("a TEXT chunk that runs past the end of the stream is named", () => {
    const bytes = buildQuill();
    const lengthAt = REFS_AT + 20; // TEXT is the first reference
    new DataView(bytes.buffer).setUint32(lengthAt, bytes.length, true);
    expect(() => parseQuill(bytes)).toThrow(StreamFormatError);
    expect(() => parseQuill(bytes)).toThrow("Quill/QuillSub/CONTENTS");
  });

  test("a damaged optional chunk costs the formatting, not the text", () => {
    const bytes = buildQuill();
    const lengthAt = REFS_AT + CHUNKS.indexOf("PL  ") * 24 + 20; // the colour table
    new DataView(bytes.buffer).setUint32(lengthAt, 0xffff, true);
    const quill = parseQuill(bytes);
    expect(quill.textColors).toEqual([]);
    expect(quill.texts.get(STORY_ID)).toBeDefined();
  });
});
