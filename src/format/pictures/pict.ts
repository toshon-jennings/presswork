/**
 * Reads a Mac PICT (version 2) picture: vector fills and lines, text, and
 * indexed or direct-colour bitmaps. PICT is a classic Mac metafile format and
 * Publisher stores some clip-art and logos in it; browsers cannot open it.
 */
import {
  deviceSize,
  MetafilePainter,
  SUPERSAMPLE,
  type DecodedDib,
  type DrawnPicture,
  type Window,
} from "./metafile";

/** True when the bytes look like a PICT v2 file, with or without the 512-byte header. */
export function looksLikePict(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 524 && view.getUint16(522, false) === 0x11fe) {
    const left = view.getInt16(516, false);
    const top = view.getInt16(514, false);
    const right = view.getInt16(520, false);
    const bottom = view.getInt16(518, false);
    return right > left && bottom > top && right - left <= 20000 && bottom - top <= 20000;
  }
  // Clipboard PICTs often omit the 512-byte header.
  if (bytes.length >= 14 && view.getUint16(10, false) === 0x11fe) {
    const left = view.getInt16(4, false);
    const top = view.getInt16(2, false);
    const right = view.getInt16(8, false);
    const bottom = view.getInt16(6, false);
    return right > left && bottom > top && right - left <= 20000 && bottom - top <= 20000;
  }
  return false;
}

function quickColor(index: number): [number, number, number] {
  switch (index) {
    case 33:
      return [0, 0, 0];
    case 30:
      return [255, 255, 255];
    case 205:
      return [255, 0, 0];
    case 341:
      return [0, 255, 0];
    case 409:
      return [0, 0, 255];
    case 273:
      return [0, 255, 255];
    case 137:
      return [255, 0, 255];
    case 69:
      return [255, 255, 0];
    default:
      return [128, 128, 128];
  }
}

function readRect(view: DataView, at: number): { top: number; left: number; bottom: number; right: number } {
  return {
    top: view.getInt16(at, false),
    left: view.getInt16(at + 2, false),
    bottom: view.getInt16(at + 4, false),
    right: view.getInt16(at + 6, false),
  };
}

function unpackBits(row: Uint8Array, width: number): Uint8Array {
  const out: Uint8Array = new Uint8Array(row.length);
  let read = 0;
  let write = 0;
  const end = Math.min(row.length, width);
  while (read < end && write < out.length) {
    const flag = (row[read++] << 24) >> 24;
    if (flag >= 0) {
      const count = Math.min(flag + 1, end - read, out.length - write);
      for (let i = 0; i < count; i++) out[write++] = row[read + i];
      read += count;
    } else if (flag !== -128) {
      const count = Math.min(1 - flag, out.length - write);
      const value = row[read++] ?? 255;
      for (let i = 0; i < count; i++) out[write++] = value;
    }
  }
  return out;
}

function readPixMap(
  view: DataView,
  at: number,
  end: number,
  withBaseAddr: boolean,
  withPalette: boolean,
): { image: DecodedDib; dest: { top: number; left: number; bottom: number; right: number }; next: number } | null {
  let p = at;
  if (withBaseAddr) p += 4;
  if (p + 2 > end) return null;
  const rowBytesRaw = view.getUint16(p, false);
  p += 2;
  const bounds = readRect(view, p);
  p += 8;
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (width <= 0 || height <= 0 || width > 20000 || height > 20000) return null;
  const indexed = (rowBytesRaw & 0x8000) !== 0;
  let rowBytes = rowBytesRaw & 0x3fff;
  let pixelSize = 1;
  let packType = 0;
  let palette: Array<[number, number, number]> = [
    [255, 255, 255],
    [0, 0, 0],
  ];
  if (indexed) {
    if (p + 36 > end) return null;
    p += 2; // pmVersion
    packType = view.getUint16(p, false);
    p += 2 + 4 + 4 + 4; // packSize, hRes, vRes
    p += 2 + 2 + 2 + 2 + 4 + 4 + 4; // pixelType..pmReserved
    if (withPalette) {
      if (p + 8 > end) return null;
      p += 6;
      const entries = view.getUint16(p, false) + 1;
      p += 2;
      if (entries > 256 || p + entries * 8 > end) return null;
      palette = [];
      for (let i = 0; i < entries; i++) {
        const red = view.getUint8(p + 2);
        const green = view.getUint8(p + 4);
        const blue = view.getUint8(p + 6);
        palette.push([red, green, blue]);
        p += 8;
      }
      const pixelSizeAt = at + (withBaseAddr ? 4 : 0) + 2 + 8 + 18; // pixelSize field in PixMap
      pixelSize = view.getUint16(pixelSizeAt, false) || 8;
    } else {
      pixelSize = 32;
    }
  } else {
    packType = 1;
    pixelSize = 1;
  }
  const src = readRect(view, p);
  p += 8;
  const dest = readRect(view, p);
  p += 8;
  p += 2; // transfer mode
  if (p > end) return null;

  const pixels = new Uint8ClampedArray(width * height * 4);
  const direct = !indexed && (pixelSize === 16 || pixelSize === 32);
  const bytesPerPixel = direct ? pixelSize / 8 : 1;
  for (let y = 0; y < height; y++) {
    let rowData: Uint8Array;
    if (rowBytes >= 8 || packType === 1) {
      let byteCount = 0;
      if (rowBytes > 250) {
        if (p + 2 > end) break;
        byteCount = view.getUint16(p, false);
        p += 2;
      } else {
        if (p + 1 > end) break;
        byteCount = view.getUint8(p);
        p += 1;
      }
      if (p + byteCount > end) break;
      rowData = new Uint8Array(view.buffer, view.byteOffset + p, byteCount);
      p += byteCount;
    } else {
      const simpleLen = Math.min(rowBytes, end - p);
      rowData = new Uint8Array(view.buffer, view.byteOffset + p, simpleLen);
      p += simpleLen;
    }
    const expanded = packType === 0 ? unpackBits(rowData, Math.max(rowBytes, width * bytesPerPixel)) : rowData;
    if (direct) {
      for (let x = 0; x < width; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        if (pixelSize === 16) {
          const v = ((expanded[x * 2] ?? 0) << 8) | (expanded[x * 2 + 1] ?? 0);
          r = ((v >> 10) & 31) * 255 / 31;
          g = ((v >> 5) & 31) * 255 / 31;
          b = (v & 31) * 255 / 31;
        } else {
          r = expanded[x * 4] ?? 0;
          g = expanded[x * 4 + 1] ?? 0;
          b = expanded[x * 4 + 2] ?? 0;
        }
        const out = (y * width + x) * 4;
        pixels[out] = r;
        pixels[out + 1] = g;
        pixels[out + 2] = b;
        pixels[out + 3] = 255;
      }
    } else {
      for (let x = 0; x < width; x++) {
        const bit = x * pixelSize;
        const byte = expanded[bit >> 3] ?? 0;
        const shift = 8 - pixelSize - (bit & 7);
        const index = (byte >> shift) & ((1 << pixelSize) - 1);
        const color = palette[index] ?? [0, 0, 0];
        const out = (y * width + x) * 4;
        pixels[out] = color[0];
        pixels[out + 1] = color[1];
        pixels[out + 2] = color[2];
        pixels[out + 3] = 255;
      }
    }
  }
  return { image: { width, height, pixels }, dest, next: p };
}

export function drawPict(bytes: Uint8Array, longest = 1280): DrawnPicture | null {
  if (!looksLikePict(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headed = bytes.length >= 524 && view.getUint16(522, false) === 0x11fe;
  const frameAt = headed ? 514 : 2;
  const frame = readRect(view, frameAt);
  let at = headed ? 524 : 12;
  const window: Window = {
    left: frame.left,
    top: frame.top,
    right: frame.right || frame.left + 100,
    bottom: frame.bottom || frame.top + 100,
  };
  const size = deviceSize(window, Math.max(16, Math.round(longest)));
  const painter = new MetafilePainter(window, size.width, size.height);
  const notes: string[] = [];
  let fg: [number, number, number] = [0, 0, 0];
  let bg: [number, number, number] = [255, 255, 255];
  let penWidth = 1;
  let fontSize = 12;
  let textPos = { x: 0, y: 0 };
  let penPos = { x: 0, y: 0 };
  let lastRect = { top: 0, left: 0, bottom: 0, right: 0 };
  const color = (c: [number, number, number], a = 255): [number, number, number, number] => [c[0], c[1], c[2], a];
  const point = (x: number, y: number): [number, number] => painter.point(x, y);
  const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
    const [ax, ay] = point(x1, y1);
    const [bx, by] = point(x2, y2);
    painter.raster.strokePolyline([ax, ay, bx, by], color(fg), Math.max(1, penWidth));
  };
  const drawRectFill = (r: typeof lastRect, mode: string) => {
    const [x1, y1] = point(r.left, r.top);
    const [x2, y2] = point(r.right, r.bottom);
    const left = Math.min(x1, x2);
    const right = Math.max(x1, x2);
    const top = Math.min(y1, y2);
    const bottom = Math.max(y1, y2);
    if (mode === "frame" || mode === "paint") {
      painter.raster.strokePolyline([left, top, right, top, right, bottom, left, bottom], color(fg), Math.max(1, penWidth), true);
    }
    if (mode === "paint" || mode === "fill" || mode === "erase") {
      painter.raster.fillRect(left, top, right, bottom, color(mode === "erase" ? bg : fg));
    }
  };

  let guard = 0;
  while (at + 2 <= bytes.length && guard++ < 200000) {
    const op = view.getUint16(at, false);
    at += 2;
    if (op === 0x00ff) break;
    switch (op) {
      case 0x0000:
        break;
      case 0x0001: {
        if (at + 2 > bytes.length) return finish();
        const sizeWords = view.getUint16(at, false);
        at += Math.max(0, (sizeWords - 1) * 2);
        break;
      }
      case 0x0002:
      case 0x0009:
      case 0x000a:
        at += 8;
        break;
      case 0x0003:
      case 0x000d:
        at += 2;
        break;
      case 0x0004:
        at += 1;
        break;
      case 0x0005:
      case 0x0008:
      case 0x0015:
      case 0x0016:
        at += 2;
        break;
      case 0x0006:
      case 0x0007:
      case 0x000b:
      case 0x000c:
      case 0x000e:
      case 0x000f:
        if ((op === 0x000e || op === 0x000f) && at + 4 <= bytes.length) {
          const index = view.getUint32(at, false);
          if (op === 0x000e) fg = quickColor(index);
          else bg = quickColor(index);
        }
        at += 4;
        break;
      case 0x0010:
        at += 8;
        break;
      case 0x0011:
        at += 1;
        break;
      case 0x001a:
        if (at + 6 <= bytes.length) {
          fg = [view.getUint16(at, false) >> 8, view.getUint16(at + 2, false) >> 8, view.getUint16(at + 4, false) >> 8];
        }
        at += 6;
        break;
      case 0x001b:
        if (at + 6 <= bytes.length) {
          bg = [view.getUint16(at, false) >> 8, view.getUint16(at + 2, false) >> 8, view.getUint16(at + 4, false) >> 8];
        }
        at += 6;
        break;
      case 0x001c:
      case 0x001e:
        break;
      case 0x001d:
      case 0x001f:
        at += 6;
        break;
      case 0x0020: {
        if (at + 4 > bytes.length) break;
        const y1 = view.getInt16(at, false);
        const x1 = view.getInt16(at + 2, false);
        drawLine(penPos.x, penPos.y, x1, y1);
        penPos = { x: x1, y: y1 };
        at += 4;
        break;
      }
      case 0x0021: {
        if (at + 2 > bytes.length) break;
        const y = view.getInt16(at, false);
        const x = view.getInt16(at + 2, false);
        penPos = { x, y };
        at += 2;
        break;
      }
      case 0x0022: {
        if (at + 4 > bytes.length) break;
        const ay = view.getInt16(at, false);
        const ax = view.getInt16(at + 2, false);
        const dh = view.getInt8(at + 4);
        const dv = view.getInt8(at + 5);
        drawLine(ax, ay, ax + dh, ay + dv);
        penPos = { x: ax + dh, y: ay + dv };
        at += 6;
        break;
      }
      case 0x0023: {
        if (at + 2 > bytes.length) break;
        const dh = view.getInt8(at);
        const dv = view.getInt8(at + 1);
        drawLine(penPos.x, penPos.y, penPos.x + dh, penPos.y + dv);
        penPos = { x: penPos.x + dh, y: penPos.y + dv };
        at += 2;
        break;
      }
      case 0x0028:
      case 0x0029:
      case 0x002a:
      case 0x002b: {
        const delta = op === 0x0028 ? 4 : op === 0x002b ? 2 : 1;
        if (op === 0x0028) {
          textPos = { y: view.getInt16(at, false), x: view.getInt16(at + 2, false) };
        } else if (op === 0x0029) {
          textPos = { ...textPos, x: textPos.x + view.getUint8(at) };
        } else if (op === 0x002a) {
          textPos = { ...textPos, y: textPos.y + view.getUint8(at) };
        } else {
          textPos = { ...textPos, x: textPos.x + view.getUint8(at), y: textPos.y + view.getUint8(at + 1) };
        }
        at += delta;
        if (at < bytes.length) {
          const len = Math.min(255, view.getUint8(at));
          at += 1;
          let text = "";
          for (let i = 0; i < len && at + i < bytes.length; i++) text += String.fromCharCode(view.getUint8(at + i));
          at += len;
          painter.createFont(fontSize);
          painter.selectObject(0);
          painter.text(textPos.x, textPos.y, text);
        }
        break;
      }
      case 0x002c: {
        if (at >= bytes.length) break;
        const len = view.getUint8(at);
        at += 1 + len + (len & 1);
        break;
      }
      case 0x002d:
      case 0x002e:
        at += 2;
        break;
      case 0x0030:
      case 0x0031:
      case 0x0032:
      case 0x0033:
      case 0x0034: {
        if (at + 8 > bytes.length) return finish();
        lastRect = readRect(view, at);
        at += 8;
        const mode = op === 0x0030 ? "frame" : op === 0x0031 ? "paint" : op === 0x0032 ? "erase" : op === 0x0033 ? "invert" : "fill";
        if (mode !== "invert") drawRectFill(lastRect, mode);
        break;
      }
      case 0x0038:
      case 0x0039:
      case 0x003a:
      case 0x003b:
      case 0x003c: {
        const mode = op === 0x0038 ? "frame" : op === 0x0039 ? "paint" : op === 0x003a ? "erase" : op === 0x003b ? "invert" : "fill";
        if (mode !== "invert") drawRectFill(lastRect, mode);
        break;
      }
      case 0x0040:
      case 0x0041:
      case 0x0042:
      case 0x0043:
      case 0x0044:
      case 0x0050:
      case 0x0051:
      case 0x0052:
      case 0x0053:
      case 0x0054: {
        if (at + 8 > bytes.length) return finish();
        lastRect = readRect(view, at);
        at += 8;
        const mode = op & 7;
        const [x1, y1] = point(lastRect.left, lastRect.top);
        const [x2, y2] = point(lastRect.right, lastRect.bottom);
        if ((op & 0x0070) === 0x0050) {
          if (mode <= 4) painter.raster.fillEllipse(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2), color(fg));
        } else if (mode <= 4) {
          drawRectFill(lastRect, mode === 0 ? "frame" : mode === 1 ? "paint" : mode === 2 ? "erase" : mode === 3 ? "invert" : "fill");
        }
        if (op >= 0x0040 && op <= 0x0044) at += 4;
        break;
      }
      case 0x0058:
      case 0x0059:
      case 0x005a:
      case 0x005b:
      case 0x005c:
        break;
      case 0x0070:
      case 0x0071:
      case 0x0072:
      case 0x0073:
      case 0x0074: {
        if (at + 2 > bytes.length) return finish();
        const sizeWords = view.getUint16(at, false);
        at += Math.max(0, (sizeWords - 1) * 2);
        notes.push("a polygon or region in the PICT picture was not drawn.");
        break;
      }
      case 0x0080:
      case 0x0081:
      case 0x0082:
      case 0x0083:
      case 0x0084:
      case 0x0085:
      case 0x0086:
      case 0x0087: {
        if (at + 2 > bytes.length) return finish();
        const sizeWords = view.getUint16(at, false);
        at += Math.max(0, (sizeWords - 1) * 2);
        break;
      }
      case 0x0088:
      case 0x0089:
      case 0x008a:
      case 0x008b:
      case 0x008c:
        break;
      case 0x0090:
      case 0x0091:
      case 0x0098:
      case 0x0099:
      case 0x009a:
      case 0x009b: {
        const opNum: number = op;
        const withRgn = opNum === 0x0091 || opNum === 0x0099 || opNum === 0x009b;
        const direct = opNum === 0x009a || opNum === 0x009b;
        const decoded = readPixMap(view, at, bytes.length, direct, opNum === 0x0090 || opNum === 0x0098 || withRgn);
        if (!decoded) return finish();
        at = decoded.next;
        if (withRgn && at + 2 <= bytes.length) {
          const rgn = view.getUint16(at, false);
          at += Math.max(2, rgn);
        }
        const dest = decoded.dest;
        const src = { left: 0, top: 0, right: decoded.image.width, bottom: decoded.image.height };
        // Destination rect in readPixMap is a local rect; map through the frame.
        painter.drawDib(
          decoded.image,
          frame.left + dest.left,
          frame.top + dest.top,
          frame.left + dest.right,
          frame.top + dest.bottom,
          0,
          0,
          src.right,
          src.bottom,
        );
        break;
      }
      case 0x00a0:
        at += 2;
        break;
      case 0x00a1: {
        if (at + 2 > bytes.length) return finish();
        const len = view.getUint16(at, false);
        at += 2 + len;
        break;
      }
      default:
        if (op <= 0x00fe) {
          if (at + 4 > bytes.length) return finish();
          at += 4 + view.getUint32(at, false);
        } else if (op <= 0x01ff) at += 2;
        else if (op <= 0x0bfe) at += 4;
        else if (op <= 0x0bff) at += 22;
        else if (op === 0x0c00) at += 24;
        else if (op <= 0x7eff) at += 24;
        else if (op <= 0x7fff) at += 254;
        else if (op <= 0x80ff) break;
        else {
          if (at + 4 > bytes.length) return finish();
          at += 4 + view.getUint32(at, false);
        }
        break;
    }
    if (at < 0 || at > bytes.length) break;
  }

  function finish(): DrawnPicture {
    return { raster: painter.raster.resample(SUPERSAMPLE), notes: [...new Set(notes)] };
  }
  return finish();
}
