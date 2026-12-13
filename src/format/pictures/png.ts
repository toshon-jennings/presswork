/**
 * Writes pixels as a PNG. A rendered picture becomes an ordinary image source,
 * so the editor, the PNG export and the PDF all take it the same way they take
 * a JPEG that came out of the file.
 */

import type { Raster } from "./raster";
import { crc32, deflateFixed } from "./zlib";

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

export function encodePng(raster: Raster): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, raster.width);
  view.setUint32(4, raster.height);
  header[8] = 8; // bits per channel
  header[9] = 6; // truecolour with alpha
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const stride = raster.width * 4;
  const raw = new Uint8Array((stride + 1) * raster.height);
  for (let y = 0; y < raster.height; y++) {
    // Filter 1 (Sub) leaves flat artwork almost entirely at zero.
    const rowStart = y * (stride + 1);
    const sourceStart = y * stride;
    raw[rowStart] = 1;
    for (let i = 0; i < stride; i++) {
      const value = raster.data[sourceStart + i];
      const left = i >= 4 ? raster.data[sourceStart + i - 4] : 0;
      raw[rowStart + 1 + i] = (value - left) & 0xff;
    }
  }

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [
    signature,
    chunk("IHDR", header),
    chunk("IDAT", deflateFixed(raw)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
