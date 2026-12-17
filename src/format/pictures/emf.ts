/**
 * Reads an Enhanced Metafile. The records differ from a WMF's but the drawing
 * does not, so this file only translates records into calls on the same
 * painter.
 */

import {
  decodeDib,
  deviceSize,
  MetafilePainter,
  SUPERSAMPLE,
  type DrawnPicture,
  type Window,
} from "./metafile";

/** The record types of [MS-EMF], as wingdi.h numbers them. */
const RECORD = {
  HEADER: 1,
  POLYGON: 3,
  POLYLINE: 4,
  POLYLINETO: 6,
  POLYPOLYLINE: 7,
  POLYPOLYGON: 8,
  SETWINDOWEXTEX: 9,
  SETWINDOWORGEX: 10,
  SETVIEWPORTEXTEX: 11,
  SETVIEWPORTORGEX: 12,
  EOF: 14,
  SETMAPMODE: 17,
  SETBKMODE: 18,
  SETPOLYFILLMODE: 19,
  SETTEXTCOLOR: 24,
  SETBKCOLOR: 25,
  MOVETOEX: 27,
  SAVEDC: 33,
  RESTOREDC: 34,
  SELECTOBJECT: 37,
  CREATEPEN: 38,
  CREATEBRUSHINDIRECT: 39,
  DELETEOBJECT: 40,
  ELLIPSE: 42,
  RECTANGLE: 43,
  ROUNDRECT: 44,
  LINETO: 54,
  BITBLT: 76,
  STRETCHBLT: 77,
  STRETCHDIBITS: 81,
  EXTCREATEFONTINDIRECTW: 82,
  EXTTEXTOUTA: 83,
  EXTTEXTOUTW: 84,
  POLYBEZIER16: 85,
  POLYGON16: 86,
  POLYLINE16: 87,
  POLYLINETO16: 89,
  POLYPOLYLINE16: 90,
  POLYPOLYGON16: 91,
};

/**
 * Where the records start. The header record is usually 88 bytes, but it can
 * carry a description and a pixel format, so its own size is the truth.
 */
function recordsStart(bytes: Uint8Array): number {
  if (bytes.length < 8) return 88;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  return size >= 88 && size <= bytes.length ? size : 88;
}

export function looksLikeEmf(bytes: Uint8Array): boolean {
  if (bytes.length < 88) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 1) return false;
  return view.getUint32(40, true) === 0x464d4520; // " EMF"
}

export function drawEmf(bytes: Uint8Array, longest = 1280): DrawnPicture | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!looksLikeEmf(bytes)) return null;
  const window = readWindow(view, bytes.length);
  if (!window) return null;
  const size = deviceSize(window, Math.max(16, Math.round(longest)));
  const painter = new MetafilePainter(window, size.width, size.height);
  let current = window;

  let at = recordsStart(bytes);
  let guard = 0;
  while (at + 8 <= bytes.length && guard++ < 100000) {
    const type = view.getUint32(at, true);
    const length = view.getUint32(at + 4, true);
    if (type === RECORD.EOF) break;
    if (length < 8 || at + length > bytes.length) break;
    const i32 = (offset: number) => view.getInt32(at + offset, true);
    const u32 = (offset: number) => view.getUint32(at + offset, true);

    switch (type) {
      case RECORD.SAVEDC:
        painter.save();
        break;
      case RECORD.RESTOREDC:
        painter.restore();
        break;
      case RECORD.SETBKMODE:
        painter.setBackgroundMode(u32(8));
        break;
      case RECORD.SETBKCOLOR:
        painter.setBackgroundColor(u32(8));
        break;
      case RECORD.SETPOLYFILLMODE:
        painter.setFillRule(u32(8));
        break;
      case RECORD.SETWINDOWEXTEX:
        current = { ...current, right: current.left + i32(8), bottom: current.top + i32(12) };
        painter.setWindow(current);
        break;
      case RECORD.SETWINDOWORGEX: {
        // The picture's drawing moves with its origin; its size does not.
        const dx = i32(8) - current.left;
        const dy = i32(12) - current.top;
        current = {
          left: current.left + dx,
          top: current.top + dy,
          right: current.right + dx,
          bottom: current.bottom + dy,
        };
        painter.setWindow(current);
        break;
      }
      case RECORD.CREATEPEN:
        // Handle at 8, then LOGPEN: style at 12, width at 16, colour at 24.
        painter.createPen(i32(16), u32(24), u32(8));
        break;
      case RECORD.CREATEBRUSHINDIRECT:
        // Handle at 8, then LOGBRUSH: style at 12, colour at 16, hatch at 20.
        painter.createBrush(u32(12), u32(16), u32(8));
        break;
      case RECORD.SELECTOBJECT:
        painter.selectObject(u32(8));
        break;
      case RECORD.DELETEOBJECT:
        painter.deleteObject(u32(8));
        break;
      case RECORD.MOVETOEX:
        painter.moveTo(i32(8), i32(12));
        break;
      case RECORD.LINETO:
        painter.lineTo(i32(8), i32(12));
        break;
      // Every point list follows the same layout: bounds, then the count at 24,
      // then the points at 28; only the point size tells the records apart.
      case RECORD.POLYGON:
        painter.polygon(readPoints(view, at + 28, u32(24), 4, length));
        break;
      case RECORD.POLYLINE:
        painter.polyline(readPoints(view, at + 28, u32(24), 4, length));
        break;
      case RECORD.POLYLINETO:
        painter.polyline(readPoints(view, at + 28, u32(24), 4, length));
        break;
      case RECORD.POLYGON16:
        painter.polygon(readPoints(view, at + 28, u32(24), 2, length));
        break;
      case RECORD.POLYLINE16:
      case RECORD.POLYLINETO16:
      case RECORD.POLYBEZIER16:
        painter.polyline(readPoints(view, at + 28, u32(24), 2, length));
        break;
      case RECORD.POLYPOLYGON:
      case RECORD.POLYPOLYLINE:
        for (const group of readPointGroups(view, at, 4, length)) {
          if (type === RECORD.POLYPOLYGON) painter.polygon(group);
          else painter.polyline(group);
        }
        break;
      case RECORD.POLYPOLYGON16:
      case RECORD.POLYPOLYLINE16:
        for (const group of readPointGroups(view, at, 2, length)) {
          if (type === RECORD.POLYPOLYGON16) painter.polygon(group);
          else painter.polyline(group);
        }
        break;
      case RECORD.RECTANGLE:
        painter.rectangle(i32(8), i32(12), i32(16), i32(20));
        break;
      case RECORD.ELLIPSE:
        painter.ellipse(i32(8), i32(12), i32(16), i32(20));
        break;
      case RECORD.ROUNDRECT:
        painter.roundRectangle(i32(8), i32(12), i32(16), i32(20), i32(24), i32(28));
        break;
      case RECORD.SETTEXTCOLOR:
        painter.setTextColor(u32(8));
        break;
      case RECORD.EXTCREATEFONTINDIRECTW:
        // Handle at 8, then LOGFONTW.lfHeight at 12.
        painter.createFont(i32(12), u32(8));
        break;
      case RECORD.EXTTEXTOUTA:
      case RECORD.EXTTEXTOUTW: {
        // EMRTEXT: reference point at 36, character count at 44, string offset
        // at 48; the string is UTF-16 for the W record and bytes for the A one.
        const x = i32(36);
        const y = i32(40);
        const count = Math.min(10000, u32(44));
        const offString = u32(48);
        if (offString && count) {
          if (type === RECORD.EXTTEXTOUTW) {
            let text = "";
            for (let i = 0; i < count; i++) {
              const p = at + offString + i * 2;
              if (p + 2 > at + length) break;
              const code = view.getUint16(p, true);
              if (code === 0) break;
              text += String.fromCharCode(code);
            }
            painter.text(x, y, text);
          } else {
            let text = "";
            for (let i = 0; i < count; i++) {
              const p = at + offString + i;
              if (p >= at + length) break;
              const code = view.getUint8(p);
              if (code === 0) break;
              text += String.fromCharCode(code);
            }
            painter.text(x, y, text);
          }
        }
        break;
      }
      case RECORD.BITBLT:
      case RECORD.STRETCHBLT:
      case RECORD.STRETCHDIBITS: {
        const xDest = i32(24);
        const yDest = i32(28);
        let destW = 0;
        let destH = 0;
        let offBmi = 0;
        let offBits = 0;
        let srcX = 0;
        let srcY = 0;
        let srcW = 0;
        let srcH = 0;
        if (type === RECORD.STRETCHDIBITS) {
          srcX = i32(32);
          srcY = i32(36);
          srcW = i32(40);
          srcH = i32(44);
          offBmi = u32(48);
          offBits = u32(56);
          destW = Math.abs(srcW);
          destH = Math.abs(srcH);
        } else {
          destW = i32(32);
          destH = i32(36);
          srcX = i32(44);
          srcY = i32(48);
          offBmi = u32(52);
          offBits = u32(60);
          srcW = Math.abs(destW);
          srcH = Math.abs(destH);
        }
        if (!offBmi || !offBits) {
          painter.note("a bitmap reference without inline pixels was not drawn.");
          break;
        }
        const image = decodeDib(view, at + offBmi, at + length);
        if (!image) {
          painter.note("a bitmap inside the picture had a DIB header this reader could not decode.");
          break;
        }
        // Use the DIB header's own size when the record omits a destination box.
        const dw = Math.abs(destW) || image.width;
        const dh = Math.abs(destH) || image.height;
        const sw = Math.abs(srcW) || image.width;
        const sh = Math.abs(srcH) || image.height;
        painter.drawDib(
          image,
          xDest,
          yDest,
          xDest + dw,
          yDest + dh,
          Math.max(0, srcX),
          Math.max(0, srcY),
          Math.min(image.width, sw),
          Math.min(image.height, sh),
        );
        break;
      }
      default:
        break;
    }
    at += length;
  }

  return { raster: painter.raster.resample(SUPERSAMPLE), notes: painter.notes };
}

/**
 * The several paths of a polypolygon or polypolyline: the group count at 24,
 * the total point count at 28, one count per group at 32, then the points.
 */
function readPointGroups(view: DataView, recordAt: number, stride: number, available: number): number[][] {
  const groups = view.getUint32(recordAt + 24, true);
  if (!groups || groups > 5000) return [];
  const groupsAt = recordAt + 32;
  if (groupsAt + groups * 4 > recordAt + available) return [];
  let cursor = groupsAt + groups * 4;
  const out: number[][] = [];
  for (let i = 0; i < groups; i++) {
    const count = Math.min(view.getUint32(groupsAt + i * 4, true), 20000);
    if (cursor + count * stride > recordAt + available) break;
    const points: number[] = [];
    for (let p = 0; p < count; p++) {
      if (stride === 2) points.push(view.getInt16(cursor, true), view.getInt16(cursor + 2, true));
      else points.push(view.getInt32(cursor, true), view.getInt32(cursor + 4, true));
      cursor += stride * 2;
    }
    out.push(points);
  }
  return out;
}

function readPoints(view: DataView, at: number, count: number, stride: number, available: number): number[] {
  const points: number[] = [];
  const limit = Math.min(count, 20000);
  for (let i = 0; i < limit; i++) {
    const offset = at + i * stride;
    if (offset + stride > view.byteLength || offset + stride > at + available) break;
    points.push(
      stride === 2 ? view.getInt16(offset, true) : view.getInt32(offset, true),
      stride === 2 ? view.getInt16(offset + 2, true) : view.getInt32(offset + 4, true),
    );
  }
  return points;
}

function readWindow(view: DataView, length: number): Window | null {
  const headerSize = view.byteLength >= 8 ? view.getUint32(4, true) : 88;
  let at = headerSize >= 88 && headerSize <= length ? headerSize : 88;
  let left = 0;
  let top = 0;
  let guard = 0;
  while (at + 8 <= length && guard++ < 400) {
    const type = view.getUint32(at, true);
    const size = view.getUint32(at + 4, true);
    if (size < 8 || at + size > length) break;
    if (type === RECORD.SETWINDOWORGEX) {
      left = view.getInt32(at + 8, true);
      top = view.getInt32(at + 12, true);
    }
    if (type === RECORD.SETWINDOWEXTEX) {
      const width = view.getInt32(at + 8, true);
      const height = view.getInt32(at + 12, true);
      if (width && height) return { left, top, right: left + width, bottom: top + height };
    }
    if (type === RECORD.EOF) break;
    at += size;
  }
  // No window record: the frame box is in hundredths of a millimetre.
  const right = view.getInt32(32, true) - view.getInt32(24, true);
  const bottom = view.getInt32(36, true) - view.getInt32(28, true);
  if (right > 0 && bottom > 0) return { left: 0, top: 0, right, bottom };
  return null;
}
