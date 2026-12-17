/**
 * Parser for Quill/QuillSub/CONTENTS — Publisher's text engine stream. Holds
 * all story text (UTF-16LE), character and paragraph formatting runs, the font
 * table and the text colour table.
 *
 * Portions adapted from PubBridge (MIT, © Korbin Carter), itself a port of
 * libmspub (MPL-2.0) by the Document Liberation Project.
 */

import { BinReader, BlockType, StreamFormatError, parseBlock } from "./binary";

const EMUS_IN_INCH = 914400;
const POINTS_IN_INCH = 72;

export interface CharStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  textSizePt?: number;
  colorIndex?: number;
  fontIndex?: number;
  superSubType?: number;
  outline?: boolean;
  shadow?: boolean;
  smallCaps?: boolean;
  allCaps?: boolean;
  textScale?: number;
}

export interface ParaStyle {
  align?: number;
  bulletChar?: number;
  lineSpacingPt?: number;
  lineSpacingMultiple?: number;
  spaceBeforeEmu?: number;
  spaceAfterEmu?: number;
  firstLineIndentEmu?: number;
  leftIndentEmu?: number;
  rightIndentEmu?: number;
  dropCapLines?: number;
  /** Index into the STSH default style table (block 0x19). libmspub reads
   *  this same index for both the paragraph and character defaults. */
  defaultStyleIndex?: number;
}

export interface StorySpan {
  text: string;
  style: CharStyle;
}

export interface StoryParagraph {
  spans: StorySpan[];
  style: ParaStyle;
}

export interface Story {
  paragraphs: StoryParagraph[];
  blockIndex: number;
}

export interface QuillResult {
  texts: Map<number, Story>;
  fonts: string[];
  textColors: number[];
  defaultCharStyles: CharStyle[];
  defaultParaStyles: ParaStyle[];
  /**
   * Table cell ends, keyed by the story's block index. Each list holds
   * character offsets into the story text, one per cell, with the last one at the story
   * end. Publisher 2002+ files use this instead of 0x0F separators.
   */
  tableCells: Map<number, number[]>;
}

interface ChunkRef {
  name: string;
  id: number;
  offset: number;
  length: number;
}

interface StyleRun<T> {
  end: number;
  style: T;
}

export function parseQuill(bytes: Uint8Array): QuillResult {
  const r = new BinReader(bytes);
  const result: QuillResult = {
    texts: new Map(),
    fonts: [],
    textColors: [],
    defaultCharStyles: [],
    defaultParaStyles: [],
    tableCells: new Map(),
  };
  if (bytes.length < 0x20) return result;

  // Chunk reference tables form a linked list beginning at 0x18.
  const chunkRefs: ChunkRef[] = [];
  let listOffset = 0x18;
  const seen = new Set<number>();
  let guard = 0;
  while (listOffset !== 0xffffffff && !seen.has(listOffset) && guard++ < 64) {
    if (listOffset + 6 > bytes.length) break;
    seen.add(listOffset);
    r.seek(listOffset + 2);
    const numChunks = r.u16();
    listOffset = r.u32();
    for (let i = 0; i < numChunks && i < 512; i++) {
      const ref = parseQuillChunkReference(r);
      if (!ref) continue;
      if (ref.offset + ref.length > bytes.length) {
        // A cut text block means the file is damaged; a cut formatting chunk
        // only costs that formatting, so the text still arrives.
        if (ref.name === "TEXT") {
          throw new StreamFormatError(
            "Quill/QuillSub/CONTENTS",
            `the TEXT chunk at 0x${ref.offset.toString(16)} claims ${ref.length} bytes, but the stream ends at 0x${bytes.length.toString(16)}.`,
          );
        }
        continue;
      }
      chunkRefs.push(ref);
    }
  }

  let textChunk: ChunkRef | null = null;
  const textLengths: number[] = [];
  const textIDs: number[] = [];
  let spans: StyleRun<CharStyle>[] = [];
  let paras: StyleRun<ParaStyle>[] = [];
  let stshSeen = 0;

  for (const chunk of chunkRefs) {
    try {
      if (chunk.name === "TEXT") {
        textChunk = chunk;
      } else if (chunk.name === "STRS") {
        r.seek(chunk.offset);
        const numLengths = r.u32();
        const skipLen = r.u32();
        r.seek(4 + chunk.offset + skipLen);
        for (let j = 0; j < numLengths && j < 100000; j++) textLengths.push(r.u32());
      } else if (chunk.name === "SYID") {
        r.seek(chunk.offset);
        r.u32();
        const numIDs = r.u32();
        for (let j = 0; j < numIDs && j < 100000; j++) textIDs.push(r.u32());
      } else if (chunk.name === "PL  ") {
        r.seek(chunk.offset);
        parseColors(r, chunk, result);
      } else if (chunk.name === "FDPC") {
        r.seek(chunk.offset);
        spans = spans.concat(parseStyleRuns(r, chunk, getCharacterStyle));
      } else if (chunk.name === "FDPP") {
        r.seek(chunk.offset);
        paras = paras.concat(parseStyleRuns(r, chunk, getParagraphStyle));
      } else if (chunk.name === "STSH") {
        if (stshSeen++ === 1) {
          r.seek(chunk.offset);
          parseDefaultStyle(r, chunk, result);
        }
      } else if (chunk.name === "FONT") {
        r.seek(chunk.offset);
        parseFonts(r, result);
      } else if (chunk.name === "TCD ") {
        r.seek(chunk.offset);
        const ends = parseTableCellEnds(r, chunk);
        if (ends.length > 1) result.tableCells.set(chunk.id, ends);
      }
    } catch {
      // Ignore a single unreadable formatting chunk; text may still be intact.
    }
  }

  if (!textChunk) return result;

  // Reader positions in the TEXT chunk are absolute stream offsets.
  const textEnd = Math.min(bytes.length, textChunk.offset + textChunk.length);
  r.seek(textChunk.offset);

  const blockCount = Math.max(textIDs.length, textLengths.length, 1);
  let paraIdx = 0;
  let spanIdx = 0;
  let absolute = textChunk.offset;

  for (let block = 0; block < blockCount && absolute < textEnd; block++) {
    const id = textIDs[block] ?? block;
    // STRS lengths are character counts, not byte counts.
    const charCount = textLengths[block] ?? Math.floor((textEnd - absolute) / 2);
    const readParas: StoryParagraph[] = [];
    let readSpans: StorySpan[] = [];
    let chars = "";
    const blockEnd = Math.min(textEnd, absolute + Math.max(0, charCount) * 2);

    while (absolute < blockEnd) {
      const code = r.u16();
      absolute += 2;
      chars += code === 0x0d ? "\n" : String.fromCharCode(code);

      const spanEnd = spans[spanIdx] ? spans[spanIdx].end : Number.POSITIVE_INFINITY;
      const paraEnd = paras[paraIdx] ? paras[paraIdx].end : Number.POSITIVE_INFINITY;
      const spanBoundary = absolute >= spanEnd;
      const paraBoundary = absolute >= paraEnd;
      if (spanBoundary || paraBoundary) {
        if (chars) {
          readSpans.push({ text: chars, style: spans[spanIdx]?.style ?? {} });
          chars = "";
        }
        if (spanBoundary && spanIdx < spans.length) spanIdx++;
        if (paraBoundary && paraIdx < paras.length) {
          if (readSpans.length) readParas.push({ spans: readSpans, style: paras[paraIdx].style });
          readSpans = [];
          paraIdx++;
        }
      }
      if (!spans.length && !paras.length && !chars) break;
    }
    if (chars) readSpans.push({ text: chars, style: spans[spanIdx]?.style ?? {} });
    if (readSpans.length) {
      readParas.push({ spans: readSpans, style: paras[paraIdx]?.style ?? paras[paras.length - 1]?.style ?? {} });
      if (paraIdx < paras.length) paraIdx++;
    }

    const cleaned = readParas
      .map((p) => ({
        style: p.style,
        spans: p.spans
          .map((s) => ({ ...s, text: sanitize(s.text) }))
          .filter((s) => s.text.length > 0),
      }))
      .filter((p) => p.spans.length > 0);

    if (cleaned.length) {
      result.texts.set(id, { paragraphs: cleaned, blockIndex: block });
    }
  }

  // Fallback for files whose STRS/SYID tables are missing: treat the whole
  // TEXT chunk as one story split on paragraph marks.
  if (!result.texts.size) {
    const text = sanitize(decodeUtf16(bytes.subarray(textChunk.offset, textEnd)));
    if (text.trim()) {
      result.texts.set(0, {
        blockIndex: 0,
        paragraphs: text.split("\n").map((line) => ({
          style: {},
          spans: [{ text: line, style: {} }],
        })),
      });
    }
  }
  return result;
}

function sanitize(text: string): string {
  return text
    .replace(/\u0000/g, "")
    // 0x0F separates the cells of a table story, so it must survive: the
    // importer uses it to give each cell its own text.
    .replace(/[\u0001-\u0008\u000b\u000c\u000e\u000f-\u001f]/g, "")
    .replace(/\r/g, "\n");
}

function decodeUtf16(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
  }
  return out;
}

function parseQuillChunkReference(r: BinReader): ChunkRef | null {
  r.u16();
  const name = r.ascii(4);
  const id = r.u16();
  r.skip(4);
  r.ascii(4);
  const offset = r.u32();
  const length = r.u32();
  if (!/^[\x20-\x7e]{4}$/.test(name)) return null;
  return { name, id, offset, length };
}

function parseStyleRuns<T>(
  r: BinReader,
  chunk: ChunkRef,
  styleParser: (r: BinReader) => T,
): StyleRun<T>[] {
  const numEntries = r.u16();
  r.skip(6);
  if (!numEntries || numEntries > 20000) return [];
  const textOffsets: number[] = [];
  const chunkOffsets: number[] = [];
  for (let i = 0; i < numEntries; i++) textOffsets.push(r.u32());
  for (let i = 0; i < numEntries; i++) chunkOffsets.push(r.u16());
  const runs: StyleRun<T>[] = [];
  for (let i = 0; i < numEntries; i++) {
    const target = chunk.offset + chunkOffsets[i];
    if (target <= 0 || target >= r.length) continue;
    r.seek(target);
    try {
      runs.push({ end: textOffsets[i], style: styleParser(r) });
    } catch {
      // skip unreadable style
    }
  }
  return runs;
}

function getCharacterStyle(r: BinReader): CharStyle {
  const style: CharStyle = {};
  const offset = r.tell();
  const len = r.u32();
  const end = Math.min(r.length, offset + len);
  let guard = 0;
  while (r.stillReading(end) && guard++ < 500) {
    const info = parseBlock(r, true);
    switch (info.id) {
      case 0x02:
      case 0x37:
        style.bold = true;
        break;
      case 0x03:
      case 0x38:
        style.italic = true;
        break;
      case 0x1e:
        style.underline = info.data !== 0;
        break;
      case 0x0c:
        style.textSizePt = (info.data * POINTS_IN_INCH) / EMUS_IN_INCH;
        break;
      case 0x2e:
        style.colorIndex = info.data;
        break;
      case 0x44:
        style.colorIndex = getIndexFromContainer(r, info, 0x00) ?? style.colorIndex;
        break;
      case 0x24:
        style.fontIndex = getFontIndexFromContainer(r, info) ?? style.fontIndex;
        break;
      case 0x0f:
        style.superSubType = info.data;
        break;
      case 0x04:
        style.outline = true;
        break;
      case 0x05:
        style.shadow = true;
        break;
      case 0x13:
        style.smallCaps = true;
        break;
      case 0x14:
        style.allCaps = true;
        break;
      case 0x20:
        style.textScale = info.data / 10;
        break;
      default:
        break;
    }
  }
  return style;
}

function getParagraphStyle(r: BinReader): ParaStyle {
  const style: ParaStyle = {};
  let isList = false;
  let bulletChar = 0;
  const offset = r.tell();
  const len = r.u32();
  const end = Math.min(r.length, offset + len);
  let guard = 0;
  while (r.stillReading(end) && guard++ < 500) {
    const info = parseBlock(r, true);
    switch (info.id) {
      case 0x04:
        style.align = info.data & 0xff;
        break;
      case 0x19:
        style.defaultStyleIndex = info.data;
        break;
      case 0x34:
        // Publisher stores both forms as EMU-scale fixed point (the format's
        // own quirk, documented by libmspub): bit 0 means exact spacing in
        // eighths of an EMU, bit 1 a multiple in EMUs as if the font were
        // 96pt. A 1.25 multiple arrives as 1524002, for example.
        if (info.data & 1) style.lineSpacingPt = ((info.data - 1) / 8) * (72 / EMUS_IN_INCH);
        else if (info.data & 2) style.lineSpacingMultiple = ((info.data - 2) / EMUS_IN_INCH) * (72 / 96);
        break;
      case 0x12:
        style.spaceBeforeEmu = info.data;
        break;
      case 0x13:
        style.spaceAfterEmu = info.data;
        break;
      case 0x0c:
        style.firstLineIndentEmu = info.data | 0;
        break;
      case 0x0d:
        style.leftIndentEmu = info.data;
        break;
      case 0x0e:
        style.rightIndentEmu = info.data;
        break;
      case 0x57: {
        isList = true;
        const subEnd = Math.min(end, info.dataOffset + info.dataLength);
        r.seek(info.dataOffset + 4);
        while (r.stillReading(subEnd)) {
          const sub = parseBlock(r, true);
          if (sub.id === 0x01) bulletChar = sub.data;
        }
        break;
      }
      case 0x08:
        style.dropCapLines = info.data;
        break;
      default:
        break;
    }
  }
  if (isList) style.bulletChar = bulletChar || 0x2022;
  return style;
}

function getIndexFromContainer(r: BinReader, info: { dataOffset: number; dataLength: number }, wantedId: number): number | null {
  const saved = r.tell();
  const end = Math.min(r.length, info.dataOffset + info.dataLength);
  r.seek(info.dataOffset + 4);
  let found: number | null = null;
  let guard = 0;
  while (r.stillReading(end) && guard++ < 100) {
    const sub = parseBlock(r, true);
    if (sub.id === wantedId) {
      found = sub.data;
      break;
    }
  }
  r.seek(Math.max(saved, end));
  return found;
}

function getFontIndexFromContainer(r: BinReader, info: { dataOffset: number; dataLength: number }): number | null {
  const saved = r.tell();
  const end = Math.min(r.length, info.dataOffset + info.dataLength);
  r.seek(info.dataOffset + 4);
  let found: number | null = null;
  let guard = 0;
  while (r.stillReading(end) && guard++ < 100) {
    const sub = parseBlock(r, true);
    if (sub.type === BlockType.GENERAL_CONTAINER) {
      const innerEnd = Math.min(end, sub.dataOffset + sub.dataLength);
      r.seek(sub.dataOffset + 4);
      if (r.stillReading(innerEnd)) found = parseBlock(r, true).data;
      break;
    }
  }
  r.seek(Math.max(saved, end));
  return found;
}

function parseColors(r: BinReader, chunk: ChunkRef, result: QuillResult): void {
  const numEntries = r.u32();
  r.skip(8);
  for (let i = 0; i < numEntries && i < 4096; i++) {
    const blocksOffset = r.tell();
    const len = r.u32();
    const end = Math.min(chunk.offset + chunk.length, blocksOffset + len);
    while (r.stillReading(end)) {
      const info = parseBlock(r, true);
      if (info.id === 0x01) result.textColors.push(info.data >>> 0);
    }
  }
}

/**
 * A TCD chunk lists where each cell of a table story ends. The count is stored
 * one short, the ends start at 0x0C, and every end but the last stops short of
 * the cell's closing paragraph mark, so it gains the two bytes of that mark.
 * The chunk's id is the block index of the story it belongs to.
 */
function parseTableCellEnds(r: BinReader, chunk: ChunkRef): number[] {
  const count = r.u32() + 1;
  if (count < 2 || count > 5000) return [];
  r.seek(chunk.offset + 0xc);
  const limit = chunk.offset + chunk.length;
  const ends: number[] = [];
  for (let i = 0; i < count; i++) {
    if (r.tell() + 4 > limit) break;
    let end = r.u32();
    // Non-final entries point at the cell's closing character, so one more
    // character makes the endpoint exclusive.
    if (i !== count - 1) end += 1;
    ends.push(end);
  }
  return ends;
}

function parseFonts(r: BinReader, result: QuillResult): void {
  r.u32();
  const numElements = r.u32();
  if (numElements > 4096) return;
  r.skip(12 + 4 * numElements);
  for (let i = 0; i < numElements; i++) {
    const nameLength = r.u16();
    if (nameLength > 0 && nameLength < 512) {
      let name = "";
      for (let c = 0; c < nameLength; c++) name += String.fromCharCode(r.u16());
      result.fonts.push(name.replace(/\0+$/, ""));
    } else {
      result.fonts.push("");
    }
    r.u32();
  }
}

function parseDefaultStyle(r: BinReader, chunk: ChunkRef, result: QuillResult): void {
  r.u32();
  const numElements = r.u32();
  if (numElements > 4096) return;
  r.skip(12);
  const offsets: number[] = [];
  for (let i = 0; i < numElements; i++) offsets.push(r.u32());
  for (let i = 0; i < numElements; i++) {
    r.seek(chunk.offset + 20 + offsets[i]);
    r.u16();
    try {
      if (i % 2 === 0) result.defaultCharStyles.push(getCharacterStyle(r));
      else result.defaultParaStyles.push(getParagraphStyle(r));
    } catch {
      // ignore
    }
  }
}
