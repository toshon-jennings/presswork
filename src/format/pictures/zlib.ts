/**
 * A small zlib reader and writer.
 *
 * Pictures arrive compressed, or have to be written compressed, and neither
 * can wait for an async `DecompressionStream`: the importer builds a document
 * synchronously, in a worker that has no canvas. So the two directions live
 * here, in code that runs the same in the browser, the worker and `bun test`.
 */

const LEN_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LEN_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
  2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
  13,
];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export class ZlibError extends Error {}

class BitReader {
  private pos = 0;
  private buffer = 0;
  private count = 0;
  constructor(private readonly data: Uint8Array) {}

  bits(wanted: number): number {
    while (this.count < wanted) {
      if (this.pos >= this.data.length) throw new ZlibError("the compressed data ended early");
      this.buffer |= this.data[this.pos++] << this.count;
      this.count += 8;
    }
    const value = this.buffer & ((1 << wanted) - 1);
    this.buffer >>>= wanted;
    this.count -= wanted;
    return value;
  }

  alignToByte(): void {
    this.buffer = 0;
    this.count = 0;
  }

  bytes(count: number): Uint8Array {
    const out = this.data.subarray(this.pos, this.pos + count);
    this.pos += count;
    return out;
  }
}

class BitWriter {
  private bytes: number[] = [];
  private buffer = 0;
  private count = 0;

  push(value: number, bits: number): void {
    for (let i = 0; i < bits; i++) {
      this.buffer |= ((value >>> i) & 1) << this.count;
      if (++this.count === 8) {
        this.bytes.push(this.buffer);
        this.buffer = 0;
        this.count = 0;
      }
    }
  }

  /** Deflate writes Huffman codes most significant bit first. */
  pushCode(code: number, bits: number): void {
    let reversed = 0;
    for (let i = 0; i < bits; i++) reversed |= ((code >>> i) & 1) << (bits - 1 - i);
    this.push(reversed, bits);
  }

  finish(): Uint8Array {
    if (this.count) {
      this.bytes.push(this.buffer);
      this.buffer = 0;
      this.count = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

interface Huffman {
  counts: Uint16Array;
  symbols: Uint16Array;
}

function buildHuffman(lengths: ArrayLike<number>, count: number): Huffman {
  const counts = new Uint16Array(16);
  for (let i = 0; i < count; i++) counts[lengths[i]]++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offsets[len + 1] = offsets[len] + counts[len];
  const symbols = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    if (lengths[i]) symbols[offsets[lengths[i]]++] = i;
  }
  return { counts, symbols };
}

function decodeSymbol(br: BitReader, table: Huffman): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len <= 15; len++) {
    code |= br.bits(1);
    const count = table.counts[len];
    if (code - first < count) return table.symbols[index + (code - first)];
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new ZlibError("the compressed data holds a code that is not in its table");
}

const FIXED = (() => {
  const lengths = new Uint8Array(288);
  lengths.fill(8, 0, 144);
  lengths.fill(9, 144, 256);
  lengths.fill(7, 256, 280);
  lengths.fill(8, 280, 288);
  return { lit: buildHuffman(lengths, 288), dist: buildHuffman(new Uint8Array(30).fill(5), 30) };
})();

/** A byte buffer that grows on demand and stops at a ceiling. */
class Output {
  bytes: Uint8Array;
  length = 0;
  constructor(start: number, private readonly max: number) {
    this.bytes = new Uint8Array(Math.max(64, Math.min(start, max)));
  }

  reserve(extra: number): void {
    const needed = this.length + extra;
    if (needed <= this.bytes.length) return;
    if (needed > this.max) throw new ZlibError("the picture is larger than this reader allows");
    let size = this.bytes.length;
    while (size < needed) size *= 2;
    const next = new Uint8Array(Math.min(size, this.max));
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }

  push(byte: number): void {
    this.reserve(1);
    this.bytes[this.length++] = byte;
  }

  done(): Uint8Array {
    return this.bytes.subarray(0, this.length);
  }
}

function inflateBlock(br: BitReader, out: Output, lit: Huffman, dist: Huffman): void {
  for (;;) {
    const symbol = decodeSymbol(br, lit);
    if (symbol < 256) {
      out.push(symbol);
    } else if (symbol === 256) {
      return;
    } else {
      const lenIndex = symbol - 257;
      if (lenIndex >= LEN_BASE.length) throw new ZlibError("the compressed data has a bad length code");
      const length = LEN_BASE[lenIndex] + br.bits(LEN_EXTRA[lenIndex]);
      const distSymbol = decodeSymbol(br, dist);
      if (distSymbol >= DIST_BASE.length) throw new ZlibError("the compressed data has a bad distance code");
      const distance = DIST_BASE[distSymbol] + br.bits(DIST_EXTRA[distSymbol]);
      if (distance > out.length) throw new ZlibError("the compressed data reaches back before its start");
      out.reserve(length);
      for (let i = 0; i < length; i++) {
        out.bytes[out.length] = out.bytes[out.length - distance];
        out.length++;
      }
    }
  }
}

/**
 * Reads a deflate stream. `sizeHint` seeds the output buffer; it grows as
 * needed, and stops at `maxSize` so a damaged record cannot claim gigabytes.
 */
export function inflateRaw(src: Uint8Array, sizeHint = 1 << 16, maxSize = 1 << 26): Uint8Array {
  const br = new BitReader(src);
  const out = new Output(sizeHint, maxSize);
  let last = 0;
  let blocks = 0;
  while (!last) {
    if (blocks++ > 10000) throw new ZlibError("the compressed data has too many blocks");
    last = br.bits(1);
    const type = br.bits(2);
    if (type === 0) {
      br.alignToByte();
      const header = br.bytes(4);
      if (header.length < 4) throw new ZlibError("the compressed data ended early");
      const length = header[0] | (header[1] << 8);
      const inverse = header[2] | (header[3] << 8);
      if ((length ^ 0xffff) !== inverse) throw new ZlibError("a stored block has a bad length");
      const chunk = br.bytes(length);
      if (chunk.length < length) throw new ZlibError("the compressed data ended early");
      out.reserve(length);
      out.bytes.set(chunk, out.length);
      out.length += length;
    } else if (type === 1) {
      inflateBlock(br, out, FIXED.lit, FIXED.dist);
    } else if (type === 2) {
      const litCount = br.bits(5) + 257;
      const distCount = br.bits(5) + 1;
      const codeCount = br.bits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < codeCount; i++) codeLengths[CODE_LENGTH_ORDER[i]] = br.bits(3);
      const codeTable = buildHuffman(codeLengths, 19);
      const lengths = new Uint8Array(litCount + distCount);
      let index = 0;
      while (index < lengths.length) {
        const symbol = decodeSymbol(br, codeTable);
        if (symbol < 16) {
          lengths[index++] = symbol;
        } else if (symbol === 16) {
          if (index === 0) throw new ZlibError("the compressed data repeats a length before any is set");
          const previous = lengths[index - 1];
          let repeat = 3 + br.bits(2);
          while (repeat-- > 0 && index < lengths.length) lengths[index++] = previous;
        } else if (symbol === 17) {
          let repeat = 3 + br.bits(3);
          while (repeat-- > 0 && index < lengths.length) lengths[index++] = 0;
        } else {
          let repeat = 11 + br.bits(7);
          while (repeat-- > 0 && index < lengths.length) lengths[index++] = 0;
        }
      }
      const lit = buildHuffman(lengths.subarray(0, litCount), litCount);
      const dist = buildHuffman(lengths.subarray(litCount), distCount);
      inflateBlock(br, out, lit, dist);
    } else {
      throw new ZlibError("the compressed data has a bad block type");
    }
  }
  return out.done();
}

/** Reads a zlib stream, header and checksum included. */
export function inflateZlib(src: Uint8Array, sizeHint = 1 << 16, maxSize = 1 << 26): Uint8Array {
  if (src.length < 3) throw new ZlibError("the compressed data is too short");
  const cmf = src[0];
  const flg = src[1];
  if ((cmf & 0x0f) !== 8 || ((cmf << 8) | flg) % 31 !== 0) {
    throw new ZlibError("this is not a zlib stream");
  }
  return inflateRaw(src.subarray(2), sizeHint, maxSize);
}

/** True when the bytes at `at` look like the start of a zlib stream. */
export function isZlibAt(bytes: Uint8Array, at: number): boolean {
  if (at + 2 >= bytes.length) return false;
  const cmf = bytes[at];
  const flg = bytes[at + 1];
  return (cmf & 0x0f) === 8 && (cmf >> 4) <= 7 && ((cmf << 8) | flg) % 31 === 0;
}

function writeLiteral(bw: BitWriter, value: number): void {
  if (value < 144) bw.pushCode(0x30 + value, 8);
  else if (value < 256) bw.pushCode(0x190 + value - 144, 9);
  else if (value < 280) bw.pushCode(value - 256, 7);
  else bw.pushCode(0xc0 + value - 280, 8);
}

function indexOf(table: number[], value: number): number {
  let found = 0;
  for (let i = 0; i < table.length; i++) {
    if (table[i] <= value) found = i;
    else break;
  }
  return found;
}

function writeMatch(bw: BitWriter, length: number, distance: number): void {
  const lenIndex = indexOf(LEN_BASE, length);
  writeLiteral(bw, 257 + lenIndex);
  const lenExtra = LEN_EXTRA[lenIndex];
  if (lenExtra) bw.push(length - LEN_BASE[lenIndex], lenExtra);
  const distIndex = indexOf(DIST_BASE, distance);
  bw.pushCode(distIndex, 5);
  const distExtra = DIST_EXTRA[distIndex];
  if (distExtra) bw.push(distance - DIST_BASE[distIndex], distExtra);
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const WINDOW = 1 << 15;

/**
 * Writes a zlib stream made of one fixed-Huffman block with greedy matches.
 * Flat artwork compresses many times over, which is what keeps a rendered
 * picture small enough to sit in a document.
 */
export function deflateFixed(src: Uint8Array): Uint8Array {
  const bw = new BitWriter();
  bw.push(1, 1);
  bw.push(1, 2);
  const head = new Int32Array(1 << 15).fill(-1);
  const prev = new Int32Array(WINDOW).fill(-1);
  const hash = (at: number) => ((src[at] << 10) ^ (src[at + 1] << 5) ^ src[at + 2]) & 0x7fff;
  const remember = (index: number) => {
    if (index + 2 >= src.length) return;
    const h = hash(index);
    prev[index % WINDOW] = head[h];
    head[h] = index;
  };
  let at = 0;
  while (at < src.length) {
    let bestLength = 0;
    let bestDistance = 0;
    if (at + 2 < src.length) {
      let candidate = head[hash(at)];
      let chain = 0;
      const maxLength = Math.min(258, src.length - at);
      while (candidate >= 0 && at - candidate <= WINDOW && chain++ < 24) {
        let length = 0;
        while (length < maxLength && src[candidate + length] === src[at + length]) length++;
        if (length > bestLength) {
          bestLength = length;
          bestDistance = at - candidate;
          if (length === maxLength) break;
        }
        candidate = prev[candidate % WINDOW];
      }
    }
    if (bestLength >= 3) {
      writeMatch(bw, bestLength, bestDistance);
      for (let i = 0; i < bestLength; i++) remember(at + i);
      at += bestLength;
    } else {
      writeLiteral(bw, src[at]);
      remember(at);
      at++;
    }
  }
  writeLiteral(bw, 256);
  const body = bw.finish();
  const out = new Uint8Array(2 + body.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  out.set(body, 2);
  const check = adler32(src);
  out[body.length + 2] = (check >>> 24) & 0xff;
  out[body.length + 3] = (check >>> 16) & 0xff;
  out[body.length + 4] = (check >>> 8) & 0xff;
  out[body.length + 5] = check & 0xff;
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
