/**
 * Reads an Enhanced Metafile. The records differ from a WMF's but the drawing
 * does not, so this file only translates records into calls on the same
 * painter.
 */

import {
  deviceSize,
  MetafilePainter,
  SUPERSAMPLE,
  type DrawnPicture,
  type Window,
} from "./metafile";

const RECORD = {
  HEADER: 1,
  POLYGON: 3,
  POLYLINE: 4,
  POLYLINETO: 6,
  SETWINDOWEXTEX: 9,
  SETWINDOWORGEX: 10,
  EOF: 14,
  SETBKMODE: 18,
  SETPOLYFILLMODE: 19,
  SETBKCOLOR: 25,
  MOVETOEX: 27,
  SAVEDC: 34,
  RESTOREDC: 35,
  SELECTOBJECT: 37,
  CREATEPEN: 38,
  CREATEBRUSHINDIRECT: 39,
  DELETEOBJECT: 40,
  ELLIPSE: 44,
  RECTANGLE: 45,
  ROUNDRECT: 46,
  LINETO: 54,
  EXTCREATEFONTINDIRECTW: 86,
  EXTTEXTOUTA: 87,
  EXTTEXTOUTW: 88,
  POLYBEZIER16: 89,
  POLYGON16: 90,
  POLYLINE16: 91,
  POLYLINETO16: 93,
  BITBLT: 80,
  STRETCHBLT: 81,
  STRETCHDIBITS: 85,
};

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

  let at = 88;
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
        // Handle at 8, then LOGPEN: style, width, colour.
        painter.createPen(i32(20), u32(28), u32(8));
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
      case RECORD.POLYGON:
        painter.polygon(readPoints(view, at + 24, u32(20), 4, length));
        break;
      case RECORD.POLYLINE:
        painter.polyline(readPoints(view, at + 24, u32(20), 4, length));
        break;
      case RECORD.POLYLINETO:
        painter.polyline(readPoints(view, at + 24, u32(20), 4, length));
        break;
      case RECORD.POLYGON16:
        painter.polygon(readPoints(view, at + 24, u32(20), 2, length));
        break;
      case RECORD.POLYLINE16:
      case RECORD.POLYLINETO16:
      case RECORD.POLYBEZIER16:
        painter.polyline(readPoints(view, at + 24, u32(20), 2, length));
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
      case RECORD.EXTCREATEFONTINDIRECTW:
      case RECORD.EXTTEXTOUTA:
      case RECORD.EXTTEXTOUTW:
        painter.text();
        break;
      case RECORD.BITBLT:
      case RECORD.STRETCHBLT:
      case RECORD.STRETCHDIBITS:
        painter.note("a bitmap inside the picture was not drawn.");
        break;
      default:
        break;
    }
    at += length;
  }

  return { raster: painter.raster.resample(SUPERSAMPLE), notes: painter.notes };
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
  let at = 88;
  let guard = 0;
  while (at + 8 <= length && guard++ < 400) {
    const type = view.getUint32(at, true);
    const size = view.getUint32(at + 4, true);
    if (size < 8 || at + size > length) break;
    if (type === RECORD.SETWINDOWEXTEX) {
      const width = view.getInt32(at + 8, true);
      const height = view.getInt32(at + 12, true);
      if (width && height) return { left: 0, top: 0, right: width, bottom: height };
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
