/**
 * Reads a Windows Metafile and draws it: the vector pictures Publisher stores
 * as WMF. Browsers cannot open the format at all, so the records are walked
 * here and painted into pixels that every other part of the app understands.
 */

import {
  decodeDib,
  deviceSize,
  MetafilePainter,
  SUPERSAMPLE,
  type DrawnPicture,
  type Window,
} from "./metafile";

const RECORD = {
  EOF: 0x0000,
  SAVEDC: 0x001e,
  SETBKMODE: 0x0102,
  SETMAPMODE: 0x0103,
  SETPOLYFILLMODE: 0x0106,
  RESTOREDC: 0x0127,
  SELECTOBJECT: 0x012d,
  CREATEBRUSH: 0x00f8,
  CREATEFONTINDIRECT: 0x02fb,
  CREATEPENINDIRECT: 0x02fa,
  CREATEBRUSHINDIRECT: 0x02fc,
  DELETEOBJECT: 0x01f0,
  SETBKCOLOR: 0x0201,
  SETTEXTCOLOR: 0x0209,
  SETWINDOWORG: 0x020b,
  SETWINDOWEXT: 0x020c,
  LINETO: 0x0213,
  MOVETO: 0x0214,
  POLYLINE: 0x0324,
  POLYGON: 0x0325,
  RECTANGLE: 0x041b,
  ELLIPSE: 0x0418,
  ROUNDRECT: 0x061c,
  POLYPOLYGON: 0x0538,
  TEXTOUT: 0x0521,
  EXTTEXTOUT: 0x0a32,
  STRETCHDIB: 0x0f43,
  DIBSTRETCHBLT: 0x0b41,
  SETDIBTODEV: 0x0d33,
  DIBBITBLT: 0x0940,
  BITBLT: 0x0922,
  STRETCHBLT: 0x0b23,
};

/** True when these bytes start like a WMF, with or without a placeable header. */
export function looksLikeWmf(bytes: Uint8Array): boolean {
  if (bytes.length < 18) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) === 0xcdd7 && view.getUint16(2, true) === 0x9ac6) return true;
  const type = view.getUint16(0, true);
  const headerWords = view.getUint16(2, true);
  return (type === 1 || type === 2) && headerWords === 9;
}

export function drawWmf(bytes: Uint8Array, longest = 1280): DrawnPicture | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // A placeable header is always 22 bytes; the metafile follows it.
  const placeable =
    bytes.length >= 22 && view.getUint16(0, true) === 0xcdd7 && view.getUint16(2, true) === 0x9ac6;
  const start = placeable ? 22 : 0;
  if (start + 18 > bytes.length) return null;
  const headerWords = view.getUint16(start + 2, true);
  const headerBytes = headerWords * 2;
  if (headerWords < 9 || start + headerBytes > bytes.length) return null;

  // The window records say what the logical coordinates mean. They come first,
  // so one pass finds them before the pixels are chosen.
  const window = readWindow(view, start + headerBytes, bytes.length);
  if (!window) return null;

  const size = deviceSize(window, Math.max(16, Math.round(longest)));
  const painter = new MetafilePainter(window, size.width, size.height);
  let current = window;

  let at = start + headerBytes;
  let guard = 0;
  while (at + 6 <= bytes.length && guard++ < 100000) {
    const words = view.getUint32(at, true);
    const fn = view.getUint16(at + 4, true);
    if (fn === RECORD.EOF) break;
    const recordBytes = words * 2;
    if (recordBytes < 6 || at + recordBytes > bytes.length) break;
    const params = at + 6;
    const i16 = (offset: number) => view.getInt16(params + offset, true);
    const u16 = (offset: number) => view.getUint16(params + offset, true);
    const u32 = (offset: number) => view.getUint32(params + offset, true);

    switch (fn) {
      case RECORD.SAVEDC:
        painter.save();
        break;
      case RECORD.RESTOREDC:
        painter.restore();
        break;
      case RECORD.SETBKMODE:
        painter.setBackgroundMode(u16(0));
        break;
      case RECORD.SETBKCOLOR:
        painter.setBackgroundColor(u32(0));
        break;
      case RECORD.SETPOLYFILLMODE:
        painter.setFillRule(u16(0));
        break;
      case RECORD.SETWINDOWORG: {
        const y = i16(0);
        const x = i16(2);
        const width = current.right - current.left;
        const height = current.bottom - current.top;
        current = { left: x, top: y, right: x + width, bottom: y + height };
        painter.setWindow(current);
        break;
      }
      case RECORD.SETWINDOWEXT: {
        const height = i16(0);
        const width = i16(2);
        if (width && height) {
          current = { ...current, right: current.left + width, bottom: current.top + height };
          painter.setWindow(current);
        }
        break;
      }
      case RECORD.CREATEBRUSHINDIRECT:
        // LOGBRUSH: style, colour, hatch (the hatch is the pattern, not a colour).
        painter.createBrush(u16(0), u32(2));
        break;
      case RECORD.CREATEBRUSH:
        // A pattern brush carries its style in the same first word, and no colour.
        painter.createBrush(u16(0), u32(0));
        break;
      case RECORD.CREATEPENINDIRECT:
        painter.createPen(i16(2), u32(6));
        break;
      case RECORD.SELECTOBJECT:
        painter.selectObject(u16(0));
        break;
      case RECORD.DELETEOBJECT:
        painter.deleteObject(u16(0));
        break;
      case RECORD.MOVETO:
        painter.moveTo(i16(2), i16(0));
        break;
      case RECORD.LINETO:
        painter.lineTo(i16(2), i16(0));
        break;
      case RECORD.POLYLINE:
        painter.polyline(readPoints(view, params, u16(0), at + recordBytes));
        break;
      case RECORD.POLYGON:
        painter.polygon(readPoints(view, params, u16(0), at + recordBytes));
        break;
      case RECORD.POLYPOLYGON:
        drawPolyPolygon(painter, view, params, u16(0), recordBytes - 6);
        break;
      case RECORD.RECTANGLE:
        painter.rectangle(i16(6), i16(4), i16(2) + 1, i16(0) + 1);
        break;
      case RECORD.ELLIPSE:
        painter.ellipse(i16(6), i16(4), i16(2) + 1, i16(0) + 1);
        break;
      case RECORD.ROUNDRECT:
        painter.roundRectangle(i16(6), i16(4), i16(2) + 1, i16(0) + 1, i16(8), i16(10));
        break;
      case RECORD.SETTEXTCOLOR:
        painter.setTextColor(u32(0));
        break;
      case RECORD.CREATEFONTINDIRECT:
        painter.createFont(i16(0));
        break;
      case RECORD.TEXTOUT: {
        const count = Math.max(0, Math.min(10000, i16(0)));
        const padded = count + (count & 1);
        const y = i16(2 + padded);
        const x = i16(4 + padded);
        painter.text(x, y, readAnsi(view, params + 2, count));
        break;
      }
      case RECORD.EXTTEXTOUT: {
        const y = i16(0);
        const x = i16(2);
        const count = Math.max(0, Math.min(10000, i16(4)));
        painter.text(x, y, readAnsi(view, params + 16, count));
        break;
      }
      case RECORD.STRETCHDIB:
      case RECORD.DIBSTRETCHBLT:
      case RECORD.DIBBITBLT:
        drawWmfBitmap(painter, view, params, at + recordBytes, fn);
        break;
      case RECORD.SETDIBTODEV:
        // SETDIBTODEV carries scan lines rather than a full DIB header.
        painter.note("a scan-line bitmap inside the picture was not drawn.");
        break;
      case RECORD.BITBLT:
      case RECORD.STRETCHBLT:
        painter.note("a bitmap reference without inline pixels was not drawn.");
        break;
      default:
        break;
    }
    at += recordBytes;
  }

  return { raster: painter.raster.resample(SUPERSAMPLE), notes: painter.notes };
}

/** Latin-1 text from a record, bounded by the record's own end. */
function readAnsi(view: DataView, at: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) {
    const offset = at + i;
    if (offset < 0 || offset >= view.byteLength) break;
    const code = view.getUint8(offset);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function findDib(view: DataView, from: number, end: number): number | null {
  for (let at = from; at + 40 <= end; at += 2) {
    const header = view.getUint32(at, true);
    if (header === 12 || header === 40 || header === 52 || header === 56 || header === 108 || header === 124) {
      return at;
    }
  }
  return null;
}

function drawWmfBitmap(painter: MetafilePainter, view: DataView, params: number, end: number, fn: number): void {
  if (end - params <= 24) return; // an empty blit draws nothing
  const i16 = (offset: number) => (params + offset + 2 <= end ? view.getInt16(params + offset, true) : 0);
  const stretch = fn === RECORD.STRETCHDIB;
  // META_STRETCHDIB puts the DIB immediately after ten 16-bit fields; the
  // older blit records hold offsets and a DIB further into the record.
  let dibAt = params + (stretch ? 22 : 22);
  let image = decodeDib(view, dibAt, end);
  if (!image) {
    const found = findDib(view, params + 14, end);
    if (found != null) {
      dibAt = found;
      image = decodeDib(view, dibAt, end);
    }
  }
  if (!image) {
    painter.note("a bitmap inside the picture had a DIB header this reader could not decode.");
    return;
  }
  const destY = stretch ? i16(14) : i16(12);
  const destX = stretch ? i16(16) : i16(14);
  const destWidth = stretch ? i16(18) : i16(16);
  const destHeight = stretch ? i16(20) : i16(18);
  const srcWidth = image.width;
  const srcHeight = image.height;
  painter.drawDib(
    image,
    destX,
    destY,
    destX + (destWidth || srcWidth),
    destY + (destHeight || srcHeight),
    0,
    0,
    srcWidth,
    srcHeight,
  );
}

/** A record that overstates its count must stop at its own end, not read on. */
function readPoints(view: DataView, at: number, count: number, end: number): number[] {
  const points: number[] = [];
  const limit = Math.min(count, 20000);
  for (let i = 0; i < limit; i++) {
    const offset = at + 2 + i * 4;
    if (offset + 4 > view.byteLength || offset + 4 > end) break;
    points.push(view.getInt16(offset, true), view.getInt16(offset + 2, true));
  }
  return points;
}

function drawPolyPolygon(
  painter: MetafilePainter,
  view: DataView,
  params: number,
  count: number,
  available: number,
): void {
  if (count < 1 || count > 5000) return;
  const counts: number[] = [];
  for (let i = 0; i < count; i++) {
    const offset = params + 2 + i * 2;
    if (offset + 2 > view.byteLength) return;
    counts.push(view.getUint16(offset, true));
  }
  let cursor = params + 2 + count * 2;
  const end = params + available;
  for (const pointCount of counts) {
    if (cursor + pointCount * 4 > end) return;
    const points: number[] = [];
    for (let i = 0; i < pointCount; i++) {
      points.push(view.getInt16(cursor, true), view.getInt16(cursor + 2, true));
      cursor += 4;
    }
    painter.polygon(points);
  }
}

/** The window origin and size, read before any drawing so pixels can be sized. */
function readWindow(view: DataView, at: number, length: number): Window | null {
  let left = 0;
  let top = 0;
  let width = 0;
  let height = 0;
  let cursor = at;
  let guard = 0;
  while (cursor + 6 <= length && guard++ < 400) {
    const words = view.getUint32(cursor, true);
    const fn = view.getUint16(cursor + 4, true);
    const recordBytes = words * 2;
    if (recordBytes < 6 || cursor + recordBytes > length) break;
    if (fn === RECORD.SETWINDOWORG) {
      top = view.getInt16(cursor + 6, true);
      left = view.getInt16(cursor + 8, true);
    } else if (fn === RECORD.SETWINDOWEXT) {
      const h = view.getInt16(cursor + 6, true);
      const w = view.getInt16(cursor + 8, true);
      if (w && h) {
        width = w;
        height = h;
        break;
      }
    }
    cursor += recordBytes;
  }
  if (!width || !height) return null;
  return { left, top, right: left + width, bottom: top + height };
}
