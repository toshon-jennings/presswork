/**
 * Reader for Microsoft Compound File Binary (CFB / OLE2) containers — the
 * wrapper used by .pub, .doc and .xls files.
 *
 * Implemented from [MS-CFB]; no dependencies, no filesystem access.
 */

const END_OF_CHAIN = 0xfffffffe;
const FREE_SECT = 0xffffffff;
const MAX_REG_SECT = 0xfffffffa;

export class CfbError extends Error {}

export interface CfbStream {
  path: string;
  name: string;
  data: Uint8Array;
}

export interface CfbContents {
  streams: CfbStream[];
  /**
   * Damage found while reading, one line per stream. A truncated stream is
   * returned empty and named here, so the caller can report it.
   */
  warnings: string[];
  /** Case-insensitive lookup by full path ("Quill/QuillSub/CONTENTS") or bare name. */
  get(name: string): Uint8Array | null;
  has(name: string): boolean;
}

function isEnd(sector: number): boolean {
  return !Number.isSafeInteger(sector) || sector < 0 || sector === END_OF_CHAIN || sector === FREE_SECT || sector >= MAX_REG_SECT;
}

export function readCfb(bytes: Uint8Array): CfbContents {
  if (bytes.length < 512) throw new CfbError("File is too small to be a compound document.");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== magic[i]) throw new CfbError("Not an OLE2 compound document (bad signature).");
  }
  if (dv.getUint16(0x1c, true) !== 0xfffe) throw new CfbError("Unsupported byte order in compound document.");
  const sectorShift = dv.getUint16(0x1e, true);
  const miniSectorShift = dv.getUint16(0x20, true);
  if (sectorShift !== 9 && sectorShift !== 12) throw new CfbError("Unsupported sector size.");
  const sectorSize = 1 << sectorShift;
  if (miniSectorShift < 1 || miniSectorShift >= 31) throw new CfbError("Unsupported mini sector size.");
  const miniSectorSize = 1 << miniSectorShift;
  if (miniSectorSize <= 0 || miniSectorSize >= sectorSize) throw new CfbError("Unsupported mini sector size.");
  const rawMiniCutoff = dv.getUint32(0x38, true);
  if (rawMiniCutoff > 1 << 20) throw new CfbError("Invalid mini stream cutoff.");
  const miniCutoff = rawMiniCutoff || 4096;
  const firstDirSector = dv.getUint32(0x30, true);
  const firstMiniFatSector = dv.getUint32(0x3c, true);
  const numMiniFatSectors = dv.getUint32(0x40, true);
  const firstDifatSector = dv.getUint32(0x44, true);
  const numDifatSectors = dv.getUint32(0x48, true);

  if (sectorSize < 128) throw new CfbError("Invalid sector size.");

  const sectorOffset = (sector: number) => (sector + 1) * sectorSize;
  const inFile = (offset: number, length = 1) => offset >= 0 && offset + length <= bytes.length;

  // ---- FAT sector list: 109 header entries + DIFAT chain -------------------
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const sector = dv.getUint32(0x4c + i * 4, true);
    if (!isEnd(sector)) fatSectors.push(sector);
  }
  let difatSector = firstDifatSector;
  const seenDifat = new Set<number>();
  for (let i = 0; i < numDifatSectors && !isEnd(difatSector) && !seenDifat.has(difatSector); i++) {
    seenDifat.add(difatSector);
    const base = sectorOffset(difatSector);
    if (!inFile(base, sectorSize)) break;
    const entries = sectorSize / 4 - 1;
    for (let j = 0; j < entries; j++) {
      const sector = dv.getUint32(base + j * 4, true);
      if (!isEnd(sector)) fatSectors.push(sector);
    }
    difatSector = dv.getUint32(base + sectorSize - 4, true);
  }

  const fat: number[] = [];
  for (const sector of fatSectors) {
    const base = sectorOffset(sector);
    if (!inFile(base, sectorSize)) continue;
    for (let i = 0; i < sectorSize / 4; i++) fat.push(dv.getUint32(base + i * 4, true));
  }
  if (!fat.length) throw new CfbError("Compound document has no allocation table.");

  // A chain cannot hold more sectors than the file itself contains.
  const maxFileSectors = Math.max(1, Math.floor(bytes.length / sectorSize));
  const chain = (start: number, limit = Math.min(200000, maxFileSectors)): number[] => {
    const out: number[] = [];
    const seen = new Set<number>();
    let sector = start;
    while (!isEnd(sector) && sector < fat.length && !seen.has(sector) && out.length < limit) {
      seen.add(sector);
      out.push(sector);
      sector = fat[sector];
    }
    return out;
  };

  const readChain = (start: number, size?: number): Uint8Array => {
    const sectors = chain(start);
    const out = new Uint8Array(sectors.length * sectorSize);
    sectors.forEach((sector, i) => {
      const base = sectorOffset(sector);
      if (base + sectorSize <= bytes.length) out.set(bytes.subarray(base, base + sectorSize), i * sectorSize);
    });
    return size === undefined ? out : out.subarray(0, Math.min(size, out.length));
  };

  // ---- Directory ----------------------------------------------------------
  const dirData = readChain(firstDirSector);
  if (dirData.length < 128) throw new CfbError("Compound document has no directory.");
  const ddv = new DataView(dirData.buffer, dirData.byteOffset, dirData.byteLength);
  const entryCount = Math.floor(dirData.length / 128);

  interface DirEntry {
    index: number;
    name: string;
    type: number;
    left: number;
    right: number;
    child: number;
    start: number;
    size: number;
  }

  const entries: (DirEntry | null)[] = [];
  for (let i = 0; i < entryCount; i++) {
    const off = i * 128;
    const type = dirData[off + 66];
    if (type === 0) {
      entries.push(null);
      continue;
    }
    const nameLen = ddv.getUint16(off + 64, true);
    const clamped = Math.min(Math.max(nameLen, 2), 64);
    let name = "";
    for (let c = 0; c + 1 < clamped - 1; c += 2) {
      const code = ddv.getUint16(off + c, true);
      if (code === 0) break;
      name += String.fromCharCode(code);
    }
    entries.push({
      index: i,
      name,
      type,
      left: ddv.getUint32(off + 68, true),
      right: ddv.getUint32(off + 72, true),
      child: ddv.getUint32(off + 76, true),
      start: ddv.getUint32(off + 116, true),
      size: ddv.getUint32(off + 120, true),
    });
  }

  const root = entries.find((e) => e && e.type === 5);
  if (!root) throw new CfbError("Compound document has no root storage.");

  // ---- Mini stream --------------------------------------------------------
  const miniStream = readChain(root.start, root.size);
  const miniFatData = numMiniFatSectors ? readChain(firstMiniFatSector) : new Uint8Array(0);
  const mdv = new DataView(miniFatData.buffer, miniFatData.byteOffset, miniFatData.byteLength);
  const miniFat: number[] = [];
  for (let i = 0; i + 4 <= miniFatData.length; i += 4) miniFat.push(mdv.getUint32(i, true));

  const readMini = (start: number, size: number, path: string): Uint8Array => {
    if (!Number.isFinite(size) || size < 0 || size > miniStream.length) {
      throw new CfbError(`Stream "${path}" is truncated: its mini stream holds ${miniStream.length} of ${size} bytes.`);
    }
    const out = new Uint8Array(size);
    const seen = new Set<number>();
    let sector = start;
    let written = 0;
    while (!isEnd(sector) && written < size && !seen.has(sector)) {
      seen.add(sector);
      const base = sector * miniSectorSize;
      const chunk = miniStream.subarray(base, Math.min(miniStream.length, base + miniSectorSize));
      if (!chunk.length) break;
      out.set(chunk.subarray(0, Math.min(chunk.length, size - written)), written);
      written += miniSectorSize;
      if (sector >= miniFat.length) break;
      sector = miniFat[sector];
    }
    if (written < size) {
      throw new CfbError(`Stream "${path}" is truncated: its mini stream holds ${written} of ${size} bytes.`);
    }
    return out;
  };

  const readStream = (entry: DirEntry, path: string): Uint8Array => {
    if (entry.size === 0) return new Uint8Array(0);
    if (entry.size < miniCutoff) return readMini(entry.start, entry.size, path);
    const wantedSectors = Math.ceil(entry.size / sectorSize);
    const sectors = chain(entry.start);
    const missing = sectors.slice(0, wantedSectors).find((sector) => !inFile(sectorOffset(sector), sectorSize));
    if (missing !== undefined) {
      throw new CfbError(`Stream "${path}" is truncated: sector ${missing} is past the end of the file.`);
    }
    if (sectors.length < wantedSectors) {
      throw new CfbError(
        `Stream "${path}" is truncated: it needs ${wantedSectors} sectors but its chain holds ${sectors.length}.`,
      );
    }
    return readChain(entry.start, entry.size);
  };

  const warnings: string[] = [];
  const streams: CfbStream[] = [];
  const visited = new Set<number>();
  const walk = (index: number, prefix: string) => {
    if (index === 0xffffffff || index >= entries.length || visited.has(index)) return;
    const entry = entries[index];
    if (!entry) return;
    visited.add(index);
    walk(entry.left, prefix);
    walk(entry.right, prefix);
    if (entry.type === 1) {
      walk(entry.child, `${prefix}${entry.name}/`);
    } else if (entry.type === 2) {
      const path = `${prefix}${entry.name}`;
      try {
        streams.push({ path, name: entry.name, data: readStream(entry, path) });
      } catch (error) {
        warnings.push(error instanceof Error ? error.message : String(error));
        streams.push({ path, name: entry.name, data: new Uint8Array(0) });
      }
    }
  };
  walk(root.child, "");

  const byPath = new Map<string, Uint8Array>();
  for (const stream of streams) byPath.set(stream.path.toLowerCase(), stream.data);

  return {
    streams,
    warnings,
    get(name: string): Uint8Array | null {
      const wanted = name.toLowerCase().replace(/^\/+/, "");
      const direct = byPath.get(wanted);
      if (direct) return direct;
      const stream = streams.find((s) => s.name.toLowerCase() === wanted || s.path.toLowerCase().endsWith(`/${wanted}`));
      return stream ? stream.data : null;
    },
    has(name: string): boolean {
      return this.get(name) !== null;
    },
  };
}

export function looksLikeCfb(bytes: Uint8Array): boolean {
  const magic = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  return bytes.length > 8 && magic.every((b, i) => bytes[i] === b);
}

/** Little-endian helpers shared by the Publisher parsers. */
export function u16(b: Uint8Array, offset: number): number {
  return offset + 1 < b.length ? b[offset] | (b[offset + 1] << 8) : 0;
}

export function u32(b: Uint8Array, offset: number): number {
  if (offset + 3 >= b.length) return 0;
  return (b[offset] | (b[offset + 1] << 8) | (b[offset + 2] << 16) | (b[offset + 3] << 24)) >>> 0;
}

export function i32(b: Uint8Array, offset: number): number {
  return u32(b, offset) | 0;
}

export function ascii(b: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length && offset + i < b.length; i++) out += String.fromCharCode(b[offset + i]);
  return out;
}

export function utf16le(b: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i + 1 < length && offset + i + 1 < b.length; i += 2) {
    out += String.fromCharCode(b[offset + i] | (b[offset + i + 1] << 8));
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
