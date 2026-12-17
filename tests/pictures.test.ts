import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { parseEscherDelayStm } from "../src/format/pub/escher";
import { Bytes, concat } from "./format/synthetic";
import { crc32, deflateFixed, inflateZlib } from "../src/format/pictures/zlib";
import { encodePng } from "../src/format/pictures/png";
import { Raster } from "../src/format/pictures/raster";
import { drawEmf } from "../src/format/pictures/emf";
import { drawWmf } from "../src/format/pictures/wmf";
import { decodeTiff, TiffError } from "../src/format/pictures/tiff";
import { pictureSource } from "../src/format/pictures";

// ---------------------------------------------------------------- deflate --

describe("zlib", () => {
  test("a stream this reader wrote reads back as the same bytes", () => {
    const source = new Uint8Array(9000);
    for (let i = 0; i < source.length; i++) source[i] = (i * 7 + (i >> 5)) & 0xff;
    const packed = deflateFixed(source);
    expect(inflateZlib(packed)).toEqual(source);
    expect(packed.length).toBeLessThan(source.length);
  });

  test("a stream another writer made reads back, matching and all", () => {
    const source = new Uint8Array(40000);
    for (let i = 0; i < source.length; i++) source[i] = 65 + ((i * 13) % 7);
    const packed = new Uint8Array(deflateSync(Buffer.from(source)));
    expect(inflateZlib(packed)).toEqual(source);
  });

  test("a stream that is not zlib is refused", () => {
    expect(() => inflateZlib(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });

  test("the PNG checksum matches the known value", () => {
    expect(crc32(new Uint8Array([0x49, 0x45, 0x4e, 0x44]))).toBe(0xae426082);
  });
});

// -------------------------------------------------------------------- PNG --

function readPng(data: Uint8Array): { width: number; height: number; pixels: Uint8ClampedArray } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  let at = 8;
  let packed = new Uint8Array(0);
  while (at < data.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...data.subarray(at + 4, at + 8));
    if (type === "IDAT") packed = data.subarray(at + 8, at + 8 + length);
    at += 12 + length;
  }
  const raw = inflateZlib(packed);
  const stride = width * 4;
  const pixels = new Uint8ClampedArray(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    expect(raw[row]).toBe(1);
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? pixels[y * stride + i - 4] : 0;
      pixels[y * stride + i] = (raw[row + 1 + i] + left) & 0xff;
    }
  }
  return { width, height, pixels };
}

describe("PNG writer", () => {
  test("writes a picture whose pixels read back exactly", () => {
    const raster = new Raster(4, 3);
    raster.fillRect(0, 0, 4, 3, [10, 20, 30, 255]);
    raster.blend(1, 1, [200, 100, 50, 255]);
    const { width, height, pixels } = readPng(encodePng(raster));
    expect(width).toBe(4);
    expect(height).toBe(3);
    expect([...pixels.subarray(0, 4)]).toEqual([10, 20, 30, 255]);
    expect([...pixels.subarray((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]).toEqual([200, 100, 50, 255]);
  });
});

// -------------------------------------------------------------------- WMF --

function wmfRecord(fn: number, params: Uint8Array): Uint8Array {
  const words = (6 + params.length) / 2;
  return concat([new Bytes().u32(words).u16(fn).bytes(), params]);
}

/** Two-word records where Windows puts the y before the x. */
function pointRecord(fn: number, y: number, x: number): Uint8Array {
  return wmfRecord(fn, new Bytes().u16(y & 0xffff).u16(x & 0xffff).bytes());
}

function wmf(records: Uint8Array[], extraSize = 0): Uint8Array {
  const body = concat(records);
  const total = 18 + body.length + extraSize;
  const header = new Bytes()
    .u16(1) // memory metafile
    .u16(9) // header words
    .u16(0x0300)
    .u32(total / 2)
    .u16(0) // no objects yet
    .u32(0)
    .u16(0)
    .bytes();
  return concat([header, body, wmfRecord(0x0000, new Uint8Array(0))]);
}

function windowRecords(size = 100, origin = 0): Uint8Array[] {
  return [pointRecord(0x020b, origin, origin), pointRecord(0x020c, size, size)];
}

function brushRecord(style: number, color: number, hatch: number): Uint8Array {
  return wmfRecord(0x02fc, new Bytes().u16(style).u32(color).u16(hatch).bytes());
}

function penRecord(style: number, width: number, color: number): Uint8Array {
  return wmfRecord(0x02fa, new Bytes().u16(style).u16(width).u16(0).u32(color).bytes());
}

describe("WMF painter", () => {
  test("fills a polygon with the brush the file selects, at the picture's own size", () => {
    const bytes = wmf([
      ...windowRecords(100),
      brushRecord(0, 0x000000ff, 0), // red: 0x00BBGGRR
      wmfRecord(0x012d, new Bytes().u16(0).bytes()), // select object 0
      wmfRecord(0x0325, new Bytes().u16(4).u16(10).u16(10).u16(90).u16(10).u16(90).u16(90).u16(10).u16(90).bytes()),
    ]);
    const drawn = drawWmf(bytes, 200);
    expect(drawn).not.toBeNull();
    expect(drawn!.raster.width).toBe(100);
    const centre = (25 * drawn!.raster.width + 25) * 4;
    expect([...drawn!.raster.data.subarray(centre, centre + 4)]).toEqual([255, 0, 0, 255]);
    const corner = 0;
    expect(drawn!.raster.data[corner + 3]).toBe(0);
  });

  test("a hollow brush fills nothing, as Windows draws it", () => {
    const bytes = wmf([
      ...windowRecords(100),
      brushRecord(1, 0x000000ff, 0), // BS_HOLLOW: an outline with no fill
      wmfRecord(0x012d, new Bytes().u16(0).bytes()),
      wmfRecord(0x0325, new Bytes().u16(4).u16(10).u16(10).u16(90).u16(10).u16(90).u16(90).u16(10).u16(90).bytes()),
    ]);
    const drawn = drawWmf(bytes, 200)!;
    expect(pixel(drawn.raster, 25, 25)[3]).toBe(0);
    expect(drawn.notes).toEqual([]);
  });

  test("a hatched brush fills nothing and says the pattern is lost", () => {
    const bytes = wmf([
      ...windowRecords(100),
      brushRecord(2, 0x000000ff, 1), // BS_HATCHED: the fill is a pattern
      wmfRecord(0x012d, new Bytes().u16(0).bytes()),
      wmfRecord(0x0325, new Bytes().u16(4).u16(10).u16(10).u16(90).u16(10).u16(90).u16(90).u16(10).u16(90).bytes()),
    ]);
    const drawn = drawWmf(bytes, 200)!;
    expect(pixel(drawn.raster, 25, 25)[3]).toBe(0);
    expect(drawn.notes.join(" ")).toContain("pattern");
  });

  test("draws a hairline in the pen colour", () => {
    const bytes = wmf([
      ...windowRecords(100),
      penRecord(0, 0, 0x0000ff00), // green
      wmfRecord(0x012d, new Bytes().u16(0).bytes()),
      pointRecord(0x0214, 0, 0),
      pointRecord(0x0213, 0, 100),
    ]);
    const drawn = drawWmf(bytes, 200)!;
    const middle = (0 * drawn.raster.width + 50) * 4;
    const pixel = [...drawn.raster.data.subarray(middle, middle + 4)];
    expect(pixel[1]).toBeGreaterThan(100);
    expect(pixel[3]).toBeGreaterThan(0);
  });

  test("draws text with its built-in bitmap font instead of dropping it", () => {
    const bytes = wmf([
      ...windowRecords(100),
      wmfRecord(0x0521, new Bytes().u16(2).ascii("Hi").u16(0).u16(0).u16(0).u16(0).bytes()),
    ]);
    const drawn = drawWmf(bytes, 200)!;
    expect(drawn.notes.join(" ")).not.toContain("text");
    expect(drawn.raster.data.some((value, index) => index % 4 === 3 && value > 0)).toBe(true);
  });

  test("steps over a placeable header, wherever its box starts", () => {
    const inner = wmf([
      ...windowRecords(100),
      brushRecord(0, 0x000000ff, 0),
      wmfRecord(0x012d, new Bytes().u16(0).bytes()),
      wmfRecord(0x0325, new Bytes().u16(4).u16(10).u16(10).u16(90).u16(10).u16(90).u16(90).u16(10).u16(90).bytes()),
    ]);
    const placeable = new Bytes()
      .u16(0xcdd7).u16(0x9ac6) // key
      .u16(0) // handle
      .u16(100).u16(100).u16(100).u16(100) // a box that does not start at zero
      .u16(1440)
      .u32(0).u16(0)
      .bytes();
    expect(placeable.length).toBe(22);
    const drawn = drawWmf(concat([placeable, inner]), 200);
    expect(drawn).not.toBeNull();
    const centre = (25 * drawn!.raster.width + 25) * 4;
    expect([...drawn!.raster.data.subarray(centre, centre + 4)]).toEqual([255, 0, 0, 255]);
  });

  test("a record that overstates its point count stops at its own end", () => {
    const bytes = wmf([
      ...windowRecords(100),
      wmfRecord(0x0324, new Bytes().u16(4000).u16(0).u16(0).u16(50).u16(50).bytes()),
    ]);
    expect(() => drawWmf(bytes, 200)).not.toThrow();
  });

  test("a metafile with no window size is refused instead of guessed", () => {
    expect(drawWmf(wmf([brushRecord(0, 0x000000ff, 0)]), 200)).toBeNull();
  });

  test("the importer turns it into an image source", () => {
    const bytes = wmf([...windowRecords(100), brushRecord(0, 0x000000ff, 0)]);
    const decoded = pictureSource({ type: "wmf", data: bytes });
    expect(decoded.url).toStartWith("data:image/png;base64,");
    expect(decoded.note).toBeNull();
  });
});

// -------------------------------------------------------------------- EMF --

function emfRecord(type: number, body: Uint8Array): Uint8Array {
  return concat([new Bytes().u32(type).u32(8 + body.length).bytes(), body]);
}

function emf(records: Uint8Array[], headerBytes = 88): Uint8Array {
  const body = concat(records);
  const header = new Bytes()
    .u32(1)
    .u32(headerBytes)
    .push(new Uint8Array(32)) // bounds then frame
    .u32(0x464d4520) // " EMF"
    .u32(0x10000)
    .u32(headerBytes + body.length)
    .zeros(headerBytes - 52) // description, device size and the rest
    .bytes();
  expect(header.length).toBe(headerBytes);
  return concat([header, body, emfRecord(14, new Bytes().zeros(12).bytes())]);
}

describe("EMF painter", () => {
  test("fills a rectangle with the brush named by its handle", () => {
    const bytes = emf([
      emfRecord(9, new Bytes().u32(100).u32(100).bytes()), // set window extent
      emfRecord(39, new Bytes().u32(7).u32(0).u32(0x00ff0000).u32(0).bytes()), // blue brush at handle 7
      emfRecord(37, new Bytes().u32(7).bytes()), // select it
      emfRecord(43, new Bytes().u32(10).u32(10).u32(90).u32(90).bytes()), // rectangle
    ]);
    const drawn = drawEmf(bytes, 200);
    expect(drawn).not.toBeNull();
    const centre = (25 * drawn!.raster.width + 25) * 4;
    expect([...drawn!.raster.data.subarray(centre, centre + 4)]).toEqual([0, 0, 255, 255]);
  });

  test("finds the records after a header longer than 88 bytes", () => {
    // A header with a description or a pixel format is longer, and its own size
    // says where the records start.
    const bytes = emf(
      [
        emfRecord(9, new Bytes().u32(100).u32(100).bytes()),
        emfRecord(39, new Bytes().u32(7).u32(0).u32(0x00ff0000).u32(0).bytes()),
        emfRecord(37, new Bytes().u32(7).bytes()),
        emfRecord(43, new Bytes().u32(10).u32(10).u32(90).u32(90).bytes()),
      ],
      112,
    );
    const centre = (25 * 100 + 25) * 4;
    const drawn = drawEmf(bytes, 200)!;
    expect([...drawn.raster.data.subarray(centre, centre + 4)]).toEqual([0, 0, 255, 255]);
  });

  test("a hollow brush leaves the rectangle empty", () => {
    const bytes = emf([
      emfRecord(9, new Bytes().u32(100).u32(100).bytes()),
      emfRecord(39, new Bytes().u32(7).u32(1).u32(0x00ff0000).u32(0).bytes()), // hollow
      emfRecord(37, new Bytes().u32(7).bytes()),
      emfRecord(43, new Bytes().u32(10).u32(10).u32(90).u32(90).bytes()),
    ]);
    const drawn = drawEmf(bytes, 200)!;
    expect(pixel(drawn.raster, 25, 25)[3]).toBe(0);
    expect(drawn.notes).toEqual([]);
  });
});

// ------------------------------------------------------------------- TIFF --

interface TiffFields {
  width: number;
  height: number;
  bits?: number;
  samples?: number;
  photometric?: number;
  compression?: number;
  rowsPerStrip?: number;
  colorMap?: number[];
}

function buildTiff(strip: Uint8Array, fields: TiffFields): Uint8Array {
  const tags: { tag: number; type: number; values: number[] }[] = [
    { tag: 256, type: 4, values: [fields.width] },
    { tag: 257, type: 4, values: [fields.height] },
    { tag: 258, type: 3, values: [fields.bits ?? 8] },
    { tag: 259, type: 3, values: [fields.compression ?? 1] },
    { tag: 262, type: 3, values: [fields.photometric ?? 2] },
    { tag: 273, type: 4, values: [0] },
    { tag: 277, type: 3, values: [fields.samples ?? 3] },
    { tag: 278, type: 4, values: [fields.rowsPerStrip ?? fields.height] },
    { tag: 279, type: 4, values: [strip.length] },
  ];
  if (fields.colorMap) tags.push({ tag: 320, type: 3, values: fields.colorMap });
  tags.sort((a, b) => a.tag - b.tag);

  const ifdSize = 2 + tags.length * 12 + 4;
  const extrasAt = 8 + ifdSize;
  let cursor = extrasAt;
  const out = new Bytes().ascii("II").u16(42).u32(8);
  out.u16(tags.length);
  let valueCursor = cursor;
  const pending: { at: number; values: number[]; type: number }[] = [];
  for (const entry of tags) {
    out.u16(entry.tag).u16(entry.type).u32(entry.values.length);
    if (entry.values.length === 1) {
      out.u32(entry.values[0]);
    } else {
      out.u32(valueCursor);
      pending.push({ at: valueCursor, values: entry.values, type: entry.type });
      valueCursor += entry.values.length * (entry.type === 3 ? 2 : 4);
    }
  }
  out.u32(0);
  for (const block of pending) {
    const base = out.length;
    expect(base).toBe(block.at);
    for (const value of block.values) {
      if (block.type === 3) out.u16(value);
      else out.u32(value);
    }
  }
  const stripAt = out.length;
  out.push(strip);
  const bytes = out.bytes();
  // Point the strip offset at the pixels, now that their place is known.
  const stripEntry = 8 + 2 + tags.findIndex((entry) => entry.tag === 273) * 12;
  bytes[stripEntry + 8] = stripAt & 0xff;
  bytes[stripEntry + 9] = (stripAt >>> 8) & 0xff;
  bytes[stripEntry + 10] = (stripAt >>> 16) & 0xff;
  bytes[stripEntry + 11] = (stripAt >>> 24) & 0xff;
  return bytes;
}

function pixel(raster: Raster, x: number, y: number): number[] {
  const at = (y * raster.width + x) * 4;
  return [...raster.data.subarray(at, at + 4)];
}

describe("TIFF reader", () => {
  test("reads an uncompressed picture", () => {
    const strip = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]);
    const raster = decodeTiff(buildTiff(strip, { width: 2, height: 2 }));
    expect(raster.width).toBe(2);
    expect(pixel(raster, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(raster, 1, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(raster, 0, 1)).toEqual([0, 0, 255, 255]);
  });

  test("reads 16-bit samples in the file's own byte order", () => {
    // Little-endian samples 0x1234, 0x5678, 0x9abc: their high bytes are the colour.
    const strip = new Uint8Array([0x34, 0x12, 0x78, 0x56, 0xbc, 0x9a]);
    const raster = decodeTiff(buildTiff(strip, { width: 1, height: 1, bits: 16, samples: 3 }));
    expect(pixel(raster, 0, 0)).toEqual([0x12, 0x56, 0x9a, 255]);
  });

  test("reads PackBits compression", () => {
    // Nine black bytes for the first row, then nine white ones.
    const strip = new Uint8Array([0xf8, 0x00, 0xf8, 0xff]);
    const raster = decodeTiff(buildTiff(strip, { width: 3, height: 2, compression: 32773 }));
    expect(pixel(raster, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(raster, 2, 1)).toEqual([255, 255, 255, 255]);
  });

  test("reads LZW compression, including the width change", () => {
    const width = 40;
    const height = 40;
    const strip = new Uint8Array(width * height * 3);
    for (let i = 0; i < strip.length; i++) strip[i] = (i * 5) & 0xff;
    const packed = lzwEncode(strip);
    const raster = decodeTiff(buildTiff(packed, { width, height, compression: 5 }));
    expect(pixel(raster, 3, 7)).toEqual([strip[(7 * width + 3) * 3], strip[(7 * width + 3) * 3 + 1], strip[(7 * width + 3) * 3 + 2], 255]);
  });

  test("reads a palette picture", () => {
    const strip = new Uint8Array([0, 1, 1, 0]);
    const colorMap = [
      65535, 0, // red entries
      0, 65535, // green entries
      0, 0,
    ];
    const raster = decodeTiff(
      buildTiff(strip, { width: 2, height: 2, samples: 1, photometric: 3, colorMap }),
    );
    expect(pixel(raster, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(raster, 1, 0)).toEqual([0, 255, 0, 255]);
  });

  test("names a compression it cannot read", () => {
    expect(() => decodeTiff(buildTiff(new Uint8Array(4), { width: 1, height: 1, compression: 6 }))).toThrow(
      TiffError,
    );
    expect(() => decodeTiff(buildTiff(new Uint8Array(4), { width: 1, height: 1, compression: 6 }))).toThrow(
      "JPEG",
    );
  });

  test("the importer still gives the editor an image source", () => {
    const strip = new Uint8Array([1, 2, 3]);
    const decoded = pictureSource({ type: "tiff", data: buildTiff(strip, { width: 1, height: 1 }) });
    expect(decoded.url).toStartWith("data:image/png;base64,");
  });
});

/** A literal-only LZW encoder, with the same early width change as TIFF. */
function lzwEncode(source: Uint8Array): Uint8Array {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  const write = (code: number, width: number) => {
    for (let i = width - 1; i >= 0; i--) {
      buffer = (buffer << 1) | ((code >> i) & 1);
      bits++;
      if (bits === 8) {
        out.push(buffer & 0xff);
        buffer = 0;
        bits = 0;
      }
    }
  };
  let width = 9;
  let next = 258;
  write(256, width);
  for (let i = 0; i < source.length; i++) {
    write(source[i], width);
    if (i > 0 && next < 4096) {
      next++;
      if (next === 511 || next === 1023 || next === 2047) width++;
    }
  }
  write(257, width);
  if (bits) out.push((buffer << (8 - bits)) & 0xff);
  return Uint8Array.from(out);
}

// ------------------------------------------------ files another writer made --

/** Small files kept in `tests/fixtures`; see the note there for their origin. */
function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(import.meta.dir, "fixtures", name)));
}

function everyPixel(raster: Raster): number[][] {
  const out: number[][] = [];
  for (let y = 0; y < raster.height; y++) {
    for (let x = 0; x < raster.width; x++) out.push(pixel(raster, x, y));
  }
  return out;
}

describe("TIFF reader on files libtiff wrote", () => {
  // One 4 x 3 picture of twelve known colours, written by ImageMagick on top of
  // libtiff 4.7.2. The colours come from the picture, not from this reader.
  const colors = [
    [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255],
    [0, 0, 0], [128, 128, 128], [255, 255, 0], [0, 255, 255],
    [10, 20, 30], [40, 50, 60], [70, 80, 90], [200, 150, 100],
  ].map(([r, g, b]) => [r, g, b, 255]);

  test("reads the LZW stream, predictor and all", () => {
    const raster = decodeTiff(fixture("libtiff-rgb-lzw.tif"));
    expect(raster.width).toBe(4);
    expect(raster.height).toBe(3);
    expect(everyPixel(raster)).toEqual(colors);
  });

  test("reads a big-endian file", () => {
    const bytes = fixture("libtiff-rgb-msb.tif");
    expect(bytes[0]).toBe(0x4d); // "MM": the file lists its values high byte first
    const raster = decodeTiff(bytes);
    expect(raster.width).toBe(4);
    expect(raster.height).toBe(3);
    expect(everyPixel(raster)).toEqual(colors);
  });

  test("reads the 2-bit palette and its colour map", () => {
    // The file's own 16-bit colour map, shifted down to eight bits per channel:
    // red 7710, 9638, 11565 and 58468, and so on for green and blue.
    expect(everyPixel(decodeTiff(fixture("libtiff-palette.tif")))).toEqual([
      [228, 203, 50, 255], [64, 128, 128, 255], [64, 128, 128, 255], [192, 192, 192, 255],
      [30, 37, 45, 255], [64, 128, 128, 255], [228, 203, 50, 255], [64, 128, 128, 255],
      [30, 37, 45, 255], [30, 37, 45, 255], [64, 128, 128, 255], [228, 203, 50, 255],
    ]);
  });
});

describe("WMF painter on a file another program made", () => {
  // `poi-file-45.wmf` is a drawing taken from a PowerPoint file (Apache POI
  // test data). Its window is 576 x 552 units. One record fills a 110-unit
  // disc of solid black at the centre, so a 200-pixel draw puts that disc's
  // centre at (53, 47) in the 100 x 96 picture that comes out. The same file
  // draws 30 further ellipses with a hollow brush, which leave no fill.
  test("fills the black disc its records name and draws its text inside it", () => {
    const picture = drawWmf(fixture("poi-file-45.wmf"), 200)!;
    expect(picture.raster.width).toBe(100);
    expect(picture.raster.height).toBe(96);
    const all = everyPixel(picture.raster);
    expect(all.filter(([r, g, b, a]) => a === 255 && r === 0 && g === 0 && b === 0).length).toBeGreaterThan(100);
    // The text sits in the middle of the disc and paints a second colour.
    expect(pixel(picture.raster, 53, 47)).not.toEqual([0, 0, 0, 255]);
    expect(pixel(picture.raster, 0, 0)[3]).toBe(0);
  });

  test("draws its text and steps over an empty bitmap blit without a note", () => {
    const notes = drawWmf(fixture("poi-file-45.wmf"), 200)!.notes.join(" ");
    expect(notes).not.toContain("text");
    expect(notes).not.toContain("bitmap");
  });

  test("the importer turns it into an image source with no loss note", () => {
    const decoded = pictureSource({ type: "wmf", data: fixture("poi-file-45.wmf") });
    expect(decoded.url).toStartWith("data:image/png;base64,");
    expect(decoded.note).toBeNull();
  });
});

describe("EMF painter on a file another program made", () => {
  // `poi-vector-image.emf` is a drawing stored in a Word file (Apache POI test
  // data). Its window is 706 x 578 units starting at (112, 64). It creates one
  // black pen and four solid #b2b2b2 brushes, so every pixel it draws is a
  // grey tone, and its ellipses and rectangles are outlines in that pen.
  const drawn = () => drawEmf(fixture("poi-vector-image.emf"), 200)!;

  // The checks below count and spread out the ink instead of naming one pixel,
  // so a small change in rounding cannot fail them for the wrong reason.
  const inkOf = (raster: Raster) => {
    const black: number[][] = [];
    const grey: number[][] = [];
    const columns = new Set<number>();
    const rows = new Set<number>();
    for (let y = 0; y < raster.height; y++) {
      for (let x = 0; x < raster.width; x++) {
        const rgba = pixel(raster, x, y);
        if (rgba[0] === 255) continue;
        columns.add(x);
        rows.add(y);
        if (rgba[0] === 0) black.push(rgba);
        else grey.push(rgba);
      }
    }
    return { black, grey, columns: columns.size, rows: rows.size };
  };

  test("draws its shapes at the size its window names", () => {
    const picture = drawn();
    expect(picture.raster.width).toBe(100);
    expect(picture.raster.height).toBe(82);
    const all = everyPixel(picture.raster);
    expect(all.every(([r, g, b]) => r === g && g === b)).toBe(true); // one black pen, grey brushes
  });

  test("draws the pen's outline around the brush's grey fill", () => {
    const { black, grey, columns, rows } = inkOf(drawn().raster);
    expect(black.length).toBeGreaterThan(100); // the pen draws outlines, not one spot
    expect(grey.length).toBeGreaterThan(100); // the #b2b2b2 brush, blended by anti-aliasing
    // The shapes sit across the page, not in one corner: ink reaches past both halves.
    expect(columns).toBeGreaterThan(50);
    expect(rows).toBeGreaterThan(41);
  });

  test("draws its text and leaves no loss note", () => {
    expect(drawn().notes).toEqual([]);
  });

  test("the importer turns it into an image source with no loss note", () => {
    const decoded = pictureSource({ type: "emf", data: fixture("poi-vector-image.emf") });
    expect(decoded.url).toStartWith("data:image/png;base64,");
    expect(decoded.note).toBeNull();
  });
});

// ------------------------------------------------------- Escher delay stream --

describe("a metafile inside a picture record", () => {
  test("is unpacked from the record's compressed payload", () => {
    const inner = wmf([...windowRecords(100), brushRecord(0, 0x000000ff, 0)]);
    const packed = deflateFixed(inner);
    const body = concat([new Bytes().zeros(0x32).bytes(), packed]);
    const record = concat([new Bytes().u16(0x216 << 4).u16(0xf01b).u32(body.length).bytes(), body]);
    const images = parseEscherDelayStm(record);
    expect(images).toHaveLength(1);
    expect(images[0].type).toBe("wmf");
    expect(images[0].data!.subarray(0, 4)).toEqual(new Uint8Array([1, 0, 9, 0]));
  });
});
