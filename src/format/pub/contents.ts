/**
 * Parser for the "Contents" stream of a .pub file: the chunk directory in the
 * stream trailer, followed by document, page, shape and palette chunks.
 *
 * Portions adapted from PubBridge (MIT, © Korbin Carter), itself a port of
 * libmspub (MPL-2.0) by the Document Liberation Project.
 */

import { BinReader, BlockType, StreamFormatError, parseBlock, skipBlock } from "./binary";

export const ChunkType = {
  UNKNOWN: 0,
  SHAPE: 0x01,
  ALTSHAPE: 0x20,
  DOCUMENT: 0x44,
  PAGE: 0x43,
  PALETTE: 0x5c,
  BORDER_ART: 0x46,
  GROUP: 0x30,
  LOGO: 0x31,
  TABLE: 0x10,
  CELLS: 0x63,
  FONT: 0x6c,
} as const;

const DUMMY_PAGE_SEQNUMS = new Set([0x10d, 0x110, 0x113, 0x117]);

export interface ContentChunk {
  type: number;
  offset: number;
  end: number;
  seqNum: number;
  parentSeqNum: number;
}

/** One cell of a Publisher 2k2 table: its grid rectangle and text margins. */
export interface TableCellInfo {
  /** Zero-based grid row and column of the cell's top-left corner. */
  row: number;
  col: number;
  /** Zero-based grid row and column of the cell's bottom-right corner. */
  lastRow: number;
  lastCol: number;
  marginsEmu: { left: number; top: number; right: number; bottom: number } | null;
}

/** The table record (Contents chunk type 0x10) for a Publisher 2002+ file. */
export interface TableInfo {
  rows: number;
  columns: number;
  /** Sequence number of the CELLS chunk that lists the cells, when the file has one. */
  cellsSeqNum: number | null;
  /** Column widths, in EMU, in grid order. */
  columnSizesEmu: number[];
  /** Row heights, in EMU, in grid order. */
  rowSizesEmu: number[];
}

export interface ShapeInfo {
  seqNum: number;
  parentSeqNum: number;
  chunkType: number;
  isGroup: boolean;
  isTable: boolean;
  textId: number | null;
  widthEmu: number;
  heightEmu: number;
  valign: number | null;
  borderImageId: number | null;
  cropType: number | null;
  table: TableInfo | null;
  /** Contents field 4: wrap mode, e.g. 0x100 = none. */
  wrapTypeRaw: number | null;
  /** Contents field 5: side control (0x101 left, 0x102 right, 0x103 largest). */
  wrapSideRaw: number | null;
  /** Shape sequence numbers this text frame wraps around (field 0x47). */
  wrapRefs: number[];
}

export interface PageInfo {
  seqNum: number;
  bgShapeSeqNum: number | null;
  shapeSeqNums: number[];
  isMaster: boolean;
  appliedMasterSeqNum: number | null;
  isDummy: boolean;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface ContentsResult {
  widthEmu: number;
  heightEmu: number;
  pageList: number[];
  pages: Map<number, PageInfo>;
  shapeInfos: Map<number, ShapeInfo>;
  paletteColors: Rgb[];
  /** Cell lists, keyed by the sequence number of their CELLS chunk. */
  cells: Map<number, TableCellInfo[]>;
}

export function parseContents(bytes: Uint8Array): ContentsResult {
  const r = new BinReader(bytes);
  const result: ContentsResult = {
    widthEmu: 0,
    heightEmu: 0,
    pageList: [],
    pages: new Map(),
    shapeInfos: new Map(),
    paletteColors: [],
    cells: new Map(),
  };
  if (bytes.length < 0x40) return result;

  r.seek(0x1a);
  const trailerOffset = r.u32();
  // 0 and 0xffffffff are the "no directory" sentinels early files use.
  if (trailerOffset < 4 || trailerOffset === 0xffffffff) return result;
  if (trailerOffset >= bytes.length) {
    throw new StreamFormatError(
      "Contents",
      `the chunk directory offset 0x${trailerOffset.toString(16)} is past the end of the stream (0x${bytes.length.toString(16)}).`,
    );
  }
  r.seek(trailerOffset);
  const trailerLength = r.u32();
  if (trailerLength < 8) return result;
  if (trailerOffset + trailerLength > bytes.length) {
    throw new StreamFormatError(
      "Contents",
      `the chunk directory at 0x${trailerOffset.toString(16)} claims ${trailerLength} bytes, but the stream ends at 0x${bytes.length.toString(16)}.`,
    );
  }

  const chunks: ContentChunk[] = [];
  let lastSeenSeqNum = -1;

  for (let part = 0; part < 3; part++) {
    const partStart = r.tell();
    if (!r.stillReading(bytes.length)) break;
    const header = parseBlock(r);
    if (header.type !== BlockType.TRAILER_DIRECTORY) {
      skipBlock(r, header);
      // Trailer begins with a length + directory record; tolerate leading junk.
      if (part === 0 && header.type === BlockType.GENERAL_CONTAINER) r.seek(header.dataOffset);
      continue;
    }
    const partEnd = Math.min(bytes.length, header.dataOffset + header.dataLength);
    let guard = 0;
    while (r.stillReading(partEnd) && guard++ < 20000) {
      const block = parseBlock(r);
      lastSeenSeqNum += 1;
      if (block.type === BlockType.GENERAL_CONTAINER) {
        const ref = parseContentChunkReference(r, block, lastSeenSeqNum, partEnd);
        if (ref) {
          if (chunks.length) chunks[chunks.length - 1].end = ref.offset;
          chunks.push(ref);
        }
      } else {
        skipBlock(r, block);
      }
    }
    if (chunks.length) chunks[chunks.length - 1].end = partEnd;
    r.seek(partEnd);
    r.seek(partStart + trailerLength);
    if (r.tell() <= partStart) break;
  }

  const documentChunk = chunks.find((c) => c.type === ChunkType.DOCUMENT);
  if (!documentChunk) {
    // Some early files have no trailer directory we can read; caller falls back.
    return result;
  }

  for (const chunk of chunks) {
    assertChunkFits(r, chunk);
    r.seek(chunk.offset);
    if (chunk.type === ChunkType.DOCUMENT) parseDocumentChunk(r, chunk, result);
    else if (chunk.type === ChunkType.PALETTE) parsePaletteChunk(r, chunk, result);
    else if (
      chunk.type === ChunkType.SHAPE ||
      chunk.type === ChunkType.ALTSHAPE ||
      chunk.type === ChunkType.GROUP ||
      chunk.type === ChunkType.LOGO ||
      chunk.type === ChunkType.TABLE
    ) {
      parseShapeChunk(r, chunk, result);
    }
  }
  for (const chunk of chunks) {
    if (chunk.type !== ChunkType.CELLS) continue;
    assertChunkFits(r, chunk);
    r.seek(chunk.offset);
    try {
      result.cells.set(chunk.seqNum, parseCellsChunk(r, chunk));
    } catch {
      // A malformed cell list costs that table's grid, not the import.
    }
  }
  for (const chunk of chunks) {
    if (chunk.type !== ChunkType.PAGE) continue;
    assertChunkFits(r, chunk);
    r.seek(chunk.offset);
    try {
      parsePageChunk(r, chunk, result);
    } catch {
      // A malformed page should not abort the whole import.
    }
  }

  if (!result.widthEmu || !result.heightEmu) {
    result.widthEmu = result.widthEmu || 7772400;
    result.heightEmu = result.heightEmu || 10058400;
  }
  return result;
}

/** A record that claims more bytes than the stream holds means the file is cut. */
function assertChunkFits(r: BinReader, chunk: ContentChunk): void {
  r.seek(chunk.offset);
  const declared = r.u32();
  if (declared > 0 && chunk.offset + declared > r.length) {
    throw new StreamFormatError(
      "Contents",
      `the record at 0x${chunk.offset.toString(16)} claims ${declared} bytes, but the stream ends at 0x${r.length.toString(16)}.`,
    );
  }
}

function parseContentChunkReference(
  r: BinReader,
  block: { dataOffset: number; dataLength: number },
  seqNum: number,
  limit: number,
): ContentChunk | null {
  let type: number = ChunkType.UNKNOWN;
  let offset = 0;
  let parentSeqNum = 0;
  let seenType = false;
  let seenOffset = false;
  const end = Math.min(limit, block.dataOffset + block.dataLength);
  let guard = 0;
  while (r.stillReading(end) && guard++ < 500) {
    const sub = parseBlock(r, true);
    if (sub.id === 0x2) {
      type = sub.data;
      seenType = true;
    } else if (sub.id === 0x4) {
      offset = sub.data;
      seenOffset = true;
    } else if (sub.id === 0x5) {
      parentSeqNum = sub.data;
    }
  }
  r.seek(end);
  if (seenType && seenOffset && offset > 0 && offset < r.length) {
    return { type, offset, end: 0, seqNum, parentSeqNum };
  }
  return null;
}

function parseDocumentChunk(r: BinReader, chunk: ContentChunk, result: ContentsResult): void {
  const begin = r.tell();
  const len = r.u32();
  const end = Math.min(r.length, begin + len);
  let guard = 0;
  while (r.stillReading(end) && guard++ < 5000) {
    const info = parseBlock(r);
    if (info.id === 0x12) {
      const subEnd = Math.min(end, info.dataOffset + info.dataLength);
      while (r.stillReading(subEnd)) {
        const sub = parseBlock(r, true);
        if (sub.id === 0x1) result.widthEmu = sub.data;
        else if (sub.id === 0x2) result.heightEmu = sub.data;
      }
    } else if (info.id === 0x2) {
      r.seek(info.dataOffset + 4);
      const subEnd = Math.min(end, info.dataOffset + info.dataLength);
      while (r.stillReading(subEnd)) {
        const sub = parseBlock(r, true);
        if (sub.id === 0) result.pageList.push(sub.data);
      }
    } else {
      skipBlock(r, info);
    }
  }
}

function parsePageChunk(r: BinReader, chunk: ContentChunk, result: ContentsResult): void {
  const length = r.u32();
  const end = Math.min(r.length, chunk.offset + length);
  const page: PageInfo = {
    seqNum: chunk.seqNum,
    bgShapeSeqNum: null,
    shapeSeqNums: [],
    isMaster: false,
    appliedMasterSeqNum: null,
    isDummy: DUMMY_PAGE_SEQNUMS.has(chunk.seqNum),
  };
  let guard = 0;
  while (r.stillReading(end) && guard++ < 5000) {
    const info = parseBlock(r);
    if (info.id === 0xa) {
      page.bgShapeSeqNum = info.data;
    } else if (info.id === 0x2) {
      const subEnd = Math.min(end, info.dataOffset + info.dataLength);
      while (r.stillReading(subEnd)) {
        const sub = parseBlock(r, true);
        if (sub.type === BlockType.SHAPE_SEQNUM) page.shapeSeqNums.push(sub.data);
      }
    } else if (info.id === 0xe) {
      if (info.stringData && Array.from(info.stringData).some((b) => b !== 0)) page.isMaster = true;
    } else if (info.id === 0xd) {
      page.appliedMasterSeqNum = info.data;
    } else {
      skipBlock(r, info);
    }
  }
  result.pages.set(chunk.seqNum, page);
}

function parseShapeChunk(r: BinReader, chunk: ContentChunk, result: ContentsResult): void {
  const pos = r.tell();
  const length = r.u32();
  const end = Math.min(r.length, chunk.offset + length);
  const shape: ShapeInfo = {
    seqNum: chunk.seqNum,
    parentSeqNum: chunk.parentSeqNum,
    chunkType: chunk.type,
    isGroup: chunk.type === ChunkType.GROUP || chunk.type === ChunkType.LOGO,
    isTable: chunk.type === ChunkType.TABLE,
    textId: null,
    widthEmu: 0,
    heightEmu: 0,
    valign: null,
    borderImageId: null,
    cropType: null,
    table: null,
    wrapTypeRaw: null,
    wrapSideRaw: null,
    wrapRefs: [],
  };
  // A table record keeps its grid in blocks 0x66–0x6d.
  const table: TableInfo = {
    rows: 0,
    columns: 0,
    cellsSeqNum: null,
    columnSizesEmu: [],
    rowSizesEmu: [],
  };
  const gridSizes: number[] = [];

  let guard = 0;
  while (r.stillReading(end) && guard++ < 5000) {
    const info = parseBlock(r, true);
    switch (info.id) {
      case 0xaa:
        shape.widthEmu = info.data;
        break;
      case 0xab:
        shape.heightEmu = info.data;
        break;
      case 0x27:
        shape.textId = info.data;
        break;
      case 0x35:
        shape.valign = info.data;
        break;
      case 0x09:
        shape.borderImageId = info.data;
        break;
      case 0xb7:
        if (info.data !== 0) shape.cropType = info.data;
        break;
      case 0x04:
        if (info.type === 0x10) shape.wrapTypeRaw = info.data;
        break;
      case 0x05:
        if (info.type === 0x10) shape.wrapSideRaw = info.data;
        break;
      case 0x46:
        // Wrap reference count; the list itself is in field 0x47.
        break;
      case 0x47: {
        // A container of 0x68 blocks, each holding one shape sequence number.
        const limit = Math.min(end, info.dataOffset + info.dataLength);
        r.seek(Math.min(limit, info.dataOffset + 4));
        let refGuard = 0;
        while (r.stillReading(limit) && refGuard++ < 500) {
          const child = parseBlock(r, true);
          if (child.type === 0x68 && child.id === 0 && shape.wrapRefs.length < 500) {
            shape.wrapRefs.push(child.data);
          }
          if (child.type === BlockType.GENERAL_CONTAINER && child.id === 0 && shape.wrapRefs.length === 0) {
            // Tolerate a repeated reference wrapper if one appears.
            const innerEnd = Math.min(limit, child.dataOffset + child.dataLength);
            r.seek(Math.min(innerEnd, child.dataOffset + 4));
            let innerGuard = 0;
            while (r.stillReading(innerEnd) && innerGuard++ < 500) {
              const item = parseBlock(r, true);
              if (item.type === 0x68 && item.id === 0 && shape.wrapRefs.length < 500) shape.wrapRefs.push(item.data);
              skipBlock(r, item);
            }
            r.seek(innerEnd);
          }
        }
        r.seek(limit);
        break;
      }
      case 0x66:
        table.rows = info.data;
        break;
      case 0x67:
        table.columns = info.data;
        break;
      case 0x6b:
        if (info.data > 0) table.cellsSeqNum = info.data;
        break;
      case 0x6d: {
        // parseBlock skipped the payload, so read it from its own start.
        const limit = Math.min(end, info.dataOffset + info.dataLength);
        r.seek(Math.min(limit, info.dataOffset + 4));
        readGridSizes(r, limit, gridSizes);
        break;
      }
      default:
        break;
    }
  }

  if (shape.isTable && (table.rows > 0 || table.columns > 0)) {
    // Columns come first in the size list, then the rows.
    const columns = Math.max(0, table.columns);
    table.columnSizesEmu = gridSizes.slice(0, columns);
    table.rowSizesEmu = gridSizes.slice(columns);
    shape.table = table;
  }
  result.shapeInfos.set(chunk.seqNum, shape);
}

/**
 * The table record's 0x6d block lists one `{0x01 end, 0x02 size}` record per
 * column and then per row. Only the sizes are needed: the importer scales them
 * to the table's own frame, so a wrong unit would change nothing.
 */
function readGridSizes(r: BinReader, limit: number, out: number[]): void {
  let guard = 0;
  while (r.stillReading(limit) && guard++ < 2000) {
    const block = parseBlock(r);
    if (block.type === BlockType.GENERAL_CONTAINER) {
      const entryEnd = Math.min(limit, block.dataOffset + block.dataLength);
      let size: number | null = null;
      let innerGuard = 0;
      while (r.stillReading(entryEnd) && innerGuard++ < 20) {
        const sub = parseBlock(r, true);
        if (sub.id === 0x02) size = sub.data;
      }
      if (size !== null && size > 0 && out.length < 2000) out.push(size);
      r.seek(entryEnd);
    } else if (block.id === 0x02) {
      if (block.data > 0 && out.length < 2000) out.push(block.data);
      skipBlock(r, block);
    } else {
      skipBlock(r, block);
    }
  }
  r.seek(limit);
}

/**
 * A CELLS chunk (type 0x63) holds one record per cell, in reading order, with
 * the cell's grid corners and its text margins. A merged cell appears once and
 * spans several grid squares.
 */
function parseCellsChunk(r: BinReader, chunk: ContentChunk): TableCellInfo[] {
  const length = r.u32();
  const end = Math.min(r.length, chunk.offset + length);
  const cells: TableCellInfo[] = [];
  let guard = 0;
  while (r.stillReading(end) && guard++ < 500) {
    const block = parseBlock(r);
    const payloadEnd = Math.min(end, block.dataOffset + block.dataLength);
    if (block.type === BlockType.GENERAL_CONTAINER) {
      // The cells hang off the array block, id 0x02.
      if (block.id === 0x02) readCellRecords(r, payloadEnd, cells);
      r.seek(payloadEnd);
    } else if (block.type === 0xa0 && block.id === 0x02) {
      // Real files wrap the cell array in a length-prefixed block whose
      // children are the same cell containers.
      r.seek(Math.min(payloadEnd, block.dataOffset + 4));
      readCellRecords(r, payloadEnd, cells);
      r.seek(payloadEnd);
    } else {
      r.seek(payloadEnd);
    }
  }
  return cells;
}

function readCellRecords(r: BinReader, limit: number, out: TableCellInfo[]): void {
  let guard = 0;
  while (r.stillReading(limit) && guard++ < 5000) {
    const entry = parseBlock(r);
    if (entry.type !== BlockType.GENERAL_CONTAINER) {
      skipBlock(r, entry);
      continue;
    }
    const entryEnd = Math.min(limit, entry.dataOffset + entry.dataLength);
    const values = new Map<number, number>();
    let innerGuard = 0;
    while (r.stillReading(entryEnd) && innerGuard++ < 100) {
      const sub = parseBlock(r, true);
      if (sub.id >= 0x01 && sub.id <= 0x04) values.set(sub.id, sub.data);
      else if (sub.id >= 0x0a && sub.id <= 0x0d) values.set(sub.id, sub.data);
    }
    const row = values.get(0x01) ?? 0;
    const col = values.get(0x03) ?? 0;
    const margins = [0x0a, 0x0b, 0x0c, 0x0d].some((id) => values.has(id))
      ? {
          left: values.get(0x0a) ?? 0,
          top: values.get(0x0b) ?? 0,
          right: values.get(0x0c) ?? 0,
          bottom: values.get(0x0d) ?? 0,
        }
      : null;
    if (out.length < 5000) {
      out.push({
        row,
        col,
        lastRow: Math.max(row, values.get(0x02) ?? row),
        lastCol: Math.max(col, values.get(0x04) ?? col),
        marginsEmu: margins,
      });
    }
    r.seek(entryEnd);
  }
  r.seek(limit);
}

function parsePaletteChunk(r: BinReader, chunk: ContentChunk, result: ContentsResult): void {
  const length = r.u32();
  const end = Math.min(r.length, chunk.offset + length);
  let guard = 0;
  while (r.stillReading(end) && guard++ < 2000) {
    const info = parseBlock(r);
    if (info.type === 0xa0) {
      const subEnd = Math.min(end, info.dataOffset + info.dataLength);
      while (r.stillReading(subEnd)) {
        const sub = parseBlock(r);
        if (sub.type === BlockType.GENERAL_CONTAINER) {
          const entryEnd = Math.min(subEnd, sub.dataOffset + sub.dataLength);
          while (r.stillReading(entryEnd)) {
            const entry = parseBlock(r, true);
            if (entry.id === 0x01) {
              result.paletteColors.push({
                r: entry.data & 0xff,
                g: (entry.data >> 8) & 0xff,
                b: (entry.data >> 16) & 0xff,
              });
            }
          }
        } else if (sub.type === BlockType.DUMMY) {
          result.paletteColors.push({ r: 0, g: 0, b: 0 });
        } else {
          skipBlock(r, sub);
        }
      }
    } else {
      skipBlock(r, info);
    }
  }
}
