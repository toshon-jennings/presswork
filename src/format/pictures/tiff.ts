/**
 * Reads a TIFF picture. Browsers do not open TIFF, so a Publisher file that
 * stores one has always been a placeholder; this turns the common kinds into
 * pixels. A kind it cannot read fails with a sentence that names it, and the
 * importer keeps the placeholder.
 */

import { Raster } from "./raster";
import { inflateZlib } from "./zlib";

export class TiffError extends Error {}

export function looksLikeTiff(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  // "II" then 42 written little-endian, or "MM" then 42 written big-endian.
  const little = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 42 && bytes[3] === 0;
  const big = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 42;
  return little || big;
}

interface Entry {
  type: number;
  count: number;
  /** Where the value starts: inside the entry when it fits in four bytes. */
  at: number;
}

export function decodeTiff(bytes: Uint8Array): Raster {
  if (!looksLikeTiff(bytes)) throw new TiffError("these bytes are not a TIFF picture");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = bytes[0] === 0x49;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);

  const ifd = u32(4);
  if (ifd + 2 > bytes.length) throw new TiffError("its directory is past the end of the file");
  const count = u16(ifd);
  if (ifd + 2 + count * 12 > bytes.length) throw new TiffError("its directory is cut short");
  const entries = new Map<number, Entry>();
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12;
    const tag = u16(at);
    const type = u16(at + 2);
    const length = u32(at + 4);
    const valueAt = at + 8;
    const size = typeSize(type) * length;
    entries.set(tag, { type, count: length, at: size <= 4 ? valueAt : u32(valueAt) });
  }

  const values = (tag: number): number[] => {
    const entry = entries.get(tag);
    if (!entry) return [];
    const size = typeSize(entry.type);
    const total = size * entry.count;
    if (entry.at + total > bytes.length) {
      throw new TiffError("a value in its directory is past the end of the file");
    }
    const out: number[] = [];
    for (let i = 0; i < entry.count; i++) {
      const at = entry.at + i * size;
      if (entry.type === 3) out.push(view.getUint16(at, little));
      else if (entry.type === 4) out.push(view.getUint32(at, little));
      else if (entry.type === 5) {
        out.push(view.getUint32(at, little) / Math.max(1, view.getUint32(at + 4, little)));
      } else out.push(bytes[at]);
    }
    return out;
  };

  const number = (tag: number, fallback: number): number => {
    const list = values(tag);
    return list.length ? list[0] : fallback;
  };

  const width = number(256, 0);
  const height = number(257, 0);
  if (!width || !height) throw new TiffError("its directory does not give a picture size");
  if (width * height > 40_000_000) throw new TiffError("it is larger than this reader allows");

  const compression = number(259, 1);
  const photometric = number(262, 2);
  const samples = number(277, photometric === 2 || photometric === 5 ? 3 : 1);
  const bitsPerSample = values(258);
  const bits = bitsPerSample.length ? bitsPerSample[0] : 1;
  const planar = number(284, 1);
  const predictor = number(317, 1);

  if (entries.has(322)) throw new TiffError("its pixels are stored in tiles, which only a newer reader can open");
  if (planar !== 1) throw new TiffError("its colour planes are stored apart, which only a newer reader can open");
  if (![1, 2, 4, 8, 16].includes(bits)) {
    throw new TiffError(`it uses ${bits}-bit samples, which only a newer reader can open`);
  }
  if (bitsPerSample.length > 1 && new Set(bitsPerSample).size > 1) {
    throw new TiffError("it mixes sample sizes, which only a newer reader can open");
  }
  const known = [0, 1, 2, 3, 5];
  if (!known.includes(photometric)) {
    throw new TiffError(`its colour model (${photometric}) is not supported`);
  }

  const rowsPerStrip = Math.max(1, Math.min(number(278, height), height));
  const rowBytes = Math.ceil((width * samples * bits) / 8);
  const strips = values(273);
  const stripBytes = values(279);
  if (!strips.length) throw new TiffError("it names no strips of pixels");
  if (rowBytes * height > 64_000_000) throw new TiffError("it is larger than this reader allows");

  const raw = new Uint8Array(rowBytes * height);
  for (let index = 0; index < strips.length; index++) {
    const start = strips[index];
    const limit = stripBytes[index] ?? rowBytes * rowsPerStrip;
    if (start < 0 || start + limit > bytes.length) {
      throw new TiffError("a strip of pixels is past the end of the file");
    }
    const chunk = decompress(bytes.subarray(start, start + limit), compression);
    const firstRow = index * rowsPerStrip;
    if (firstRow >= height) break;
    const rows = Math.min(rowsPerStrip, height - firstRow);
    const want = rows * rowBytes;
    raw.set(chunk.subarray(0, Math.min(want, chunk.length)), firstRow * rowBytes);
  }

  if (predictor === 2) {
    for (let y = 0; y < height; y++) {
      const row = y * rowBytes;
      if (bits === 8) {
        for (let x = samples; x < width * samples; x++) {
          raw[row + x] = (raw[row + x] + raw[row + x - samples]) & 0xff;
        }
      } else if (bits === 16) {
        // Samples follow the file's own byte order.
        for (let x = samples; x < width * samples; x++) {
          const here = row + x * 2;
          const left = row + (x - samples) * 2;
          const sum = read16(raw, here, little) + read16(raw, left, little);
          if (little) {
            raw[here] = sum & 0xff;
            raw[here + 1] = (sum >> 8) & 0xff;
          } else {
            raw[here] = (sum >> 8) & 0xff;
            raw[here + 1] = sum & 0xff;
          }
        }
      }
    }
  }

  const colorMap = values(320);
  const paletteSize = Math.max(1, Math.min(1 << bits, colorMap.length / 3 || 1));
  const maximum = (1 << bits) - 1;
  const sampleAt = (pixelIndex: number, channel: number): number => {
    const bitOffset = (pixelIndex * samples + channel) * bits;
    if (bits === 8) return raw[bitOffset >> 3] ?? 0;
    if (bits === 16) return read16(raw, bitOffset >> 3, little);
    const at = bitOffset >> 3;
    const shift = 8 - bits - (bitOffset % 8);
    return ((raw[at] ?? 0) >> shift) & maximum;
  };
  const toByte = (value: number): number => (bits === 8 ? value : Math.round((value / maximum) * 255));

  const extra = values(338);
  const hasAlpha =
    (samples === 4 && photometric === 2) || (samples === 2 && (photometric === 0 || photometric === 1));

  const raster = new Raster(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const first = sampleAt(index, 0);
      let r = 0;
      let g = 0;
      let b = 0;
      if (photometric === 2) {
        r = toByte(first);
        g = toByte(sampleAt(index, 1));
        b = toByte(sampleAt(index, 2));
      } else if (photometric === 3) {
        const slot = Math.min(paletteSize - 1, Math.max(0, first));
        r = (colorMap[slot] ?? 0) >> 8;
        g = (colorMap[paletteSize + slot] ?? 0) >> 8;
        b = (colorMap[2 * paletteSize + slot] ?? 0) >> 8;
      } else if (photometric === 5) {
        const k = sampleAt(index, 3);
        r = ((maximum - first) * (maximum - k)) / maximum;
        g = ((maximum - sampleAt(index, 1)) * (maximum - k)) / maximum;
        b = ((maximum - sampleAt(index, 2)) * (maximum - k)) / maximum;
      } else {
        const grey = photometric === 0 ? maximum - first : first;
        r = toByte(grey);
        g = r;
        b = r;
      }
      let alpha = 255;
      if (hasAlpha) alpha = toByte(sampleAt(index, samples - 1));
      if (extra.length && extra[extra.length - 1] === 1 && alpha > 0) {
        // Associated alpha: the colour was already multiplied by it.
        r = Math.min(255, (r * 255) / alpha);
        g = Math.min(255, (g * 255) / alpha);
        b = Math.min(255, (b * 255) / alpha);
      }
      raster.blend(x, y, [r, g, b, alpha]);
    }
  }
  return raster;
}

/** A 16-bit sample, in the byte order the file's header declares. */
function read16(bytes: Uint8Array, at: number, little: boolean): number {
  const low = bytes[at] ?? 0;
  const high = bytes[at + 1] ?? 0;
  return little ? low | (high << 8) : (low << 8) | high;
}

function typeSize(type: number): number {
  switch (type) {
    case 1:
    case 2:
    case 6:
    case 7:
      return 1;
    case 3:
    case 8:
      return 2;
    case 4:
    case 9:
    case 11:
      return 4;
    case 5:
    case 10:
    case 12:
      return 8;
    default:
      return 1;
  }
}

function decompress(bytes: Uint8Array, compression: number): Uint8Array {
  switch (compression) {
    case 1:
      return bytes;
    case 5:
      return decodeLzw(bytes);
    case 8:
    case 32946:
      return inflateZlib(bytes);
    case 32773:
      return decodePackBits(bytes);
    case 2:
    case 3:
    case 4:
      throw new TiffError("it uses fax compression, which only a newer reader can open");
    case 6:
    case 7:
      throw new TiffError("it uses JPEG compression, which only a newer reader can open");
    case 34712:
      throw new TiffError("it uses JPEG 2000 compression, which only a newer reader can open");
    default:
      throw new TiffError(`its compression (${compression}) needs a newer reader`);
  }
}

/** TIFF's LZW: most significant bit first, and the code width grows early. */
function decodeLzw(bytes: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(1024, bytes.length * 3));
  let written = 0;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  let bitAt = 0;
  const read = (bits: number): number => {
    let value = 0;
    for (let i = 0; i < bits; i++) {
      const byte = bytes[bitAt >> 3];
      if (byte === undefined) return -1;
      value = (value << 1) | ((byte >> (7 - (bitAt & 7))) & 1);
      bitAt++;
    }
    return value;
  };
  const emit = (byte: number): void => {
    if (written >= out.length) {
      const bigger = new Uint8Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    out[written++] = byte;
  };
  let width = 9;
  let next = 258;
  let previous = -1;
  for (;;) {
    const code = read(width);
    if (code < 0) break;
    if (code === 256) {
      width = 9;
      next = 258;
      previous = -1;
      continue;
    }
    if (code === 257) break;
    if (previous < 0) {
      if (code > 255) throw new TiffError("its LZW data starts with a code it cannot use");
      emit(code);
      previous = code;
      continue;
    }
    if (code > next) throw new TiffError("its LZW data holds a code it never defined");
    let top = 0;
    let extra = -1;
    let walk = code === next ? previous : code;
    if (code === next) {
      // The code names the entry being defined: previous, plus its own first byte.
      while (walk >= 258) {
        stack[top++] = suffix[walk];
        walk = prefix[walk];
      }
      stack[top++] = walk;
      extra = stack[top - 1];
      top = 0;
      walk = previous;
    }
    while (walk >= 258) {
      stack[top++] = suffix[walk];
      walk = prefix[walk];
    }
    stack[top++] = walk;
    const first = stack[top - 1];
    for (let i = top - 1; i >= 0; i--) emit(stack[i]);
    if (extra >= 0) emit(extra);
    if (next < 4096) {
      prefix[next] = previous;
      suffix[next] = first;
      next++;
      if (next === 511 || next === 1023 || next === 2047) width++;
    }
    previous = code;
  }
  return out.subarray(0, written);
}

function decodePackBits(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  let at = 0;
  while (at < bytes.length) {
    const header = (bytes[at++] << 24) >> 24;
    if (header >= 0) {
      for (let i = 0; i <= header && at < bytes.length; i++) out.push(bytes[at++]);
    } else if (header !== -128) {
      const value = bytes[at++];
      for (let i = 0; i < 1 - header; i++) out.push(value);
    }
  }
  return Uint8Array.from(out);
}
