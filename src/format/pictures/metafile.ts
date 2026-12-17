/**
 * The drawing half of a metafile, shared by WMF and EMF. Both formats are a
 * list of records that create pens and brushes, select them and draw paths, so
 * one painter draws both and only the record loop differs.
 */

import { Raster, type Color } from "./raster";

interface Brush {
  kind: "brush";
  /** Windows' LOGBRUSH style: 0 is a solid fill, 1 is hollow, 2 and up are patterns. */
  style: number;
  color: Color;
}

interface Pen {
  kind: "pen";
  color: Color;
  width: number;
}

interface Font {
  kind: "font";
  height: number;
}

type Handle = Brush | Pen | Font;

/** A compact 3 × 5 bitmap font for metafile text, enough for labels and captions. */
const GLYPHS: Record<string, string[]> = {
  A: ["010", "101", "111", "101", "101"],
  B: ["110", "101", "110", "101", "110"],
  C: ["011", "100", "100", "100", "011"],
  D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  F: ["111", "100", "110", "100", "100"],
  G: ["011", "100", "101", "101", "011"],
  H: ["101", "101", "111", "101", "101"],
  I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"],
  K: ["101", "101", "110", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  M: ["101", "111", "111", "101", "101"],
  N: ["101", "111", "111", "111", "101"],
  O: ["010", "101", "101", "101", "010"],
  P: ["110", "101", "110", "100", "100"],
  Q: ["010", "101", "101", "111", "011"],
  R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  U: ["101", "101", "101", "101", "111"],
  V: ["101", "101", "101", "101", "010"],
  W: ["101", "101", "111", "111", "101"],
  X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"],
  Z: ["111", "001", "010", "100", "111"],
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["110", "001", "010", "100", "111"],
  "3": ["110", "001", "010", "001", "110"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "110", "001", "110"],
  "6": ["011", "100", "110", "101", "010"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["010", "101", "010", "101", "010"],
  "9": ["010", "101", "011", "001", "110"],
  ".": ["000", "000", "000", "000", "010"],
  ",": ["000", "000", "000", "010", "100"],
  "!": ["010", "010", "010", "000", "010"],
  "?": ["110", "001", "010", "000", "010"],
  "-": ["000", "000", "111", "000", "000"],
  "_": ["000", "000", "000", "000", "111"],
  ":": ["000", "010", "000", "010", "000"],
  "/": ["001", "001", "010", "100", "100"],
  "(": ["010", "100", "100", "100", "010"],
  ")": ["010", "001", "001", "001", "010"],
  "'": ["010", "010", "000", "000", "000"],
  "\"": ["101", "101", "000", "000", "000"],
  "+": ["000", "010", "111", "010", "000"],
  "=": ["000", "111", "000", "111", "000"],
  "&": ["010", "101", "010", "101", "011"],
  "%": ["101", "001", "010", "100", "101"],
  "#": ["101", "111", "101", "111", "101"],
  "@": ["010", "101", "111", "100", "011"],
  "*": ["000", "101", "010", "101", "000"],
  "<": ["001", "010", "100", "010", "001"],
  ">": ["100", "010", "001", "010", "100"],
};

/**
 * Pictures are drawn at this many pixels per final pixel and averaged down, so
 * edges are smooth. The painter and the two record readers share this number.
 */
export const SUPERSAMPLE = 2;

export interface DrawnPicture {
  raster: Raster;
  notes: string[];
}

/** Windows' COLORREF is 0x00BBGGRR. */
function colorRefToColor(value: number, alpha = 255): Color {
  return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, alpha];
}

export interface Window {
  /** Logical coordinates of the picture's top-left and bottom-right. */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export class MetafilePainter {
  readonly raster: Raster;
  readonly notes: string[] = [];
  private objects = new Map<number, Handle>();
  private brush: Brush | null = null;
  private pen: Pen | null = null;
  private window: Window;
  private fillRule: "nonzero" | "evenodd" = "nonzero";
  private background: Color = [255, 255, 255, 255];
  private opaque = false;
  private position = { x: 0, y: 0 };
  private saved: { brush: Brush | null; pen: Pen | null; window: Window; position: { x: number; y: number }; textColor: Color; fontHeight: number }[] = [];
  private reported = new Set<string>();
  private textColor: Color = [0, 0, 0, 255];
  private fontHeight = 12;

  constructor(window: Window, width: number, height: number) {
    this.window = window;
    this.raster = new Raster(width, height);
  }

  /** A record this reader does not draw, counted once per kind. */
  note(kind: string): void {
    if (this.reported.has(kind)) return;
    this.reported.add(kind);
    this.notes.push(kind);
  }

  setWindow(next: Window): void {
    this.window = next;
  }

  setFillRule(mode: number): void {
    this.fillRule = mode === 2 ? "nonzero" : "evenodd";
  }

  /**
   * 1 keeps the paper, 2 paints it with the background colour. The records
   * that set this come before any drawing, which is the only place a whole
   * picture's background can be laid down.
   */
  setBackgroundMode(mode: number): void {
    this.opaque = mode === 2;
    if (this.opaque) this.raster.fillRect(0, 0, this.raster.width, this.raster.height, this.background);
  }

  setBackgroundColor(color: number): void {
    this.background = colorRefToColor(color);
    if (this.opaque) this.raster.fillRect(0, 0, this.raster.width, this.raster.height, this.background);
  }

  /**
   * A WMF does not store the handle a record returns, so it is the lowest free
   * slot, and Windows' slots start at zero. An EMF does store it, so the record
   * names its own handle.
   */
  create(handle: Handle, at?: number): number {
    let index = at ?? 0;
    if (at === undefined) {
      while (this.objects.has(index)) index++;
    }
    this.objects.set(index, handle);
    return index;
  }

  createBrush(style: number, color: number, at?: number): number {
    return this.create({ kind: "brush", style, color: colorRefToColor(color) }, at);
  }

  /**
   * The colour this brush fills with, or null when it fills nothing. A hollow
   * brush fills nothing by design; a hatched or patterned one fills nothing
   * here because its pattern is not read, which the report says.
   */
  private fillColor(): Color | null {
    const brush = this.brush;
    if (!brush) return null;
    if (brush.style === 0) return brush.color;
    if (brush.style !== 1) this.note("a hatched or patterned brush was not filled, because its pattern is not read.");
    return null;
  }

  createPen(width: number, color: number, at?: number): number {
    return this.create({ kind: "pen", color: colorRefToColor(color), width: Math.abs(width) }, at);
  }

  createFont(height: number, at?: number): number {
    const size = Math.max(1, Math.abs(height) || 12);
    return this.create({ kind: "font", height: size }, at);
  }

  setTextColor(color: number): void {
    this.textColor = colorRefToColor(color);
  }

  setFontSize(height: number): void {
    this.fontHeight = Math.max(1, Math.abs(height) || 12);
  }

  deleteObject(index: number): void {
    this.objects.delete(index);
  }

  selectObject(index: number): void {
    const object = this.objects.get(index);
    if (!object) return;
    if (object.kind === "pen") this.pen = object;
    else if (object.kind === "brush") this.brush = object;
    else this.fontHeight = object.height;
  }

  save(): void {
    this.saved.push({
      brush: this.brush,
      pen: this.pen,
      window: this.window,
      position: { ...this.position },
      textColor: this.textColor,
      fontHeight: this.fontHeight,
    });
  }

  restore(): void {
    const state = this.saved.pop();
    if (!state) return;
    this.brush = state.brush;
    this.pen = state.pen;
    this.window = state.window;
    this.position = state.position;
    this.textColor = state.textColor;
    this.fontHeight = state.fontHeight;
  }

  moveTo(x: number, y: number): void {
    this.position = { x, y };
  }

  lineTo(x: number, y: number): void {
    const from = this.point(this.position.x, this.position.y);
    const to = this.point(x, y);
    if (this.pen) this.raster.strokePolyline([from[0], from[1], to[0], to[1]], this.pen.color, this.penWidth());
    this.position = { x, y };
  }

  /** A closed path: filled with the current brush when it fills. */
  polygon(points: number[], filled = true, stroked = true): void {
    if (points.length < 6) return;
    const device = this.toDevice(points);
    const fill = filled ? this.fillColor() : null;
    if (fill) this.raster.fillPolygon(device, fill, this.fillRule);
    if (stroked && this.pen) this.raster.strokePolyline(device, this.pen.color, this.penWidth(), true);
  }

  polyline(points: number[]): void {
    if (points.length < 4) return;
    const device = this.toDevice(points);
    if (!this.pen) return;
    this.raster.strokePolyline(device, this.pen.color, this.penWidth(), false);
  }

  rectangle(left: number, top: number, right: number, bottom: number): void {
    this.polygon([left, top, right, top, right, bottom, left, bottom]);
  }

  roundRectangle(left: number, top: number, right: number, bottom: number, rx: number, ry: number): void {
    const device = this.toDevice([left, top, right, bottom]);
    const x0 = Math.min(device[0], device[2]);
    const x1 = Math.max(device[0], device[2]);
    const y0 = Math.min(device[1], device[3]);
    const y1 = Math.max(device[1], device[3]);
    const scaleX = this.scaleX();
    const scaleY = this.scaleY();
    const fill = this.fillColor();
    if (fill) this.raster.fillRoundRect(x0, y0, x1, y1, rx * scaleX, ry * scaleY, fill);
    if (this.pen) {
      // A stroke around a rounded box is not the fill's edge; draw the four
      // sides and the corner arcs as one path so the line reads as a border.
      const path = roundedOutline(left, top, right, bottom, rx, ry);
      this.raster.strokePolyline(this.toDevice(path), this.pen.color, this.penWidth(), true);
    }
  }

  ellipse(left: number, top: number, right: number, bottom: number): void {
    const device = this.toDevice([left, top, right, bottom]);
    const x0 = Math.min(device[0], device[2]);
    const x1 = Math.max(device[0], device[2]);
    const y0 = Math.min(device[1], device[3]);
    const y1 = Math.max(device[1], device[3]);
    const fill = this.fillColor();
    if (fill) this.raster.fillEllipse(x0, y0, x1, y1, fill);
    if (this.pen) {
      const steps = Math.max(16, Math.min(128, Math.ceil((x1 - x0 + (y1 - y0)) / 4)));
      const path: number[] = [];
      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        path.push((x0 + x1) / 2 + (Math.cos(angle) * (x1 - x0)) / 2, (y0 + y1) / 2 + (Math.sin(angle) * (y1 - y0)) / 2);
      }
      this.raster.strokePolyline(path, this.pen.color, this.penWidth(), true);
    }
  }

  /**
   * Draws a short text run with the built-in bitmap font. Metafiles name the
   * Windows fonts installed on the author's machine, which cannot travel with
   * the file, so a simple glyph set keeps the words in the right place.
   */
  text(x?: number, y?: number, value = ""): void {
    if (!value) return;
    const [deviceX, baseline] = this.point(x ?? this.position.x, y ?? this.position.y);
    const fontPixels = Math.max(5, Math.min(400, this.fontHeight * Math.min(this.scaleX(), this.scaleY())));
    const dot = Math.max(1, Math.round(fontPixels / 7));
    const advance = 4 * dot;
    const top = baseline - 5 * dot;
    let cursor = deviceX;
    for (const raw of value.replace(/\r/g, "").split("\n")) {
      for (const ch of raw) {
        const glyph = GLYPHS[ch.toUpperCase()] ?? (ch === " " ? null : GLYPHS["?"]);
        if (glyph) {
          for (let row = 0; row < 5; row++) {
            for (let col = 0; col < 3; col++) {
              if (glyph[row][col] === "1") {
                this.raster.fillRect(cursor + col * dot, top + row * dot, dot, dot, this.textColor);
              }
            }
          }
        }
        cursor += advance;
      }
      cursor = deviceX;
    }
  }

  /** Draws a decoded DIB into a logical destination rectangle. */
  drawDib(
    image: DecodedDib,
    destLeft: number,
    destTop: number,
    destRight: number,
    destBottom: number,
    srcLeft = 0,
    srcTop = 0,
    srcWidth = image.width,
    srcHeight = image.height,
  ): void {
    const [x1, y1] = this.point(destLeft, destTop);
    const [x2, y2] = this.point(destRight, destBottom);
    const left = Math.round(Math.min(x1, x2));
    const right = Math.round(Math.max(x1, x2));
    const top = Math.round(Math.min(y1, y2));
    const bottom = Math.round(Math.max(y1, y2));
    const dw = right - left;
    const dh = bottom - top;
    if (dw <= 0 || dh <= 0) return;
    const sx = srcWidth || image.width;
    const sy = srcHeight || image.height;
    for (let y = 0; y < dh; y++) {
      const py = top + y;
      if (py < 0 || py >= this.raster.height) continue;
      const srcY = srcTop + Math.min(sy - 1, Math.floor(((y + 0.5) / dh) * sy));
      for (let x = 0; x < dw; x++) {
        const px = left + x;
        if (px < 0 || px >= this.raster.width) continue;
        const srcX = srcLeft + Math.min(sx - 1, Math.floor(((x + 0.5) / dw) * sx));
        if (srcX < 0 || srcY < 0 || srcX >= image.width || srcY >= image.height) continue;
        const offset = (srcY * image.width + srcX) * 4;
        this.raster.blend(px, py, [image.pixels[offset], image.pixels[offset + 1], image.pixels[offset + 2], image.pixels[offset + 3]]);
      }
    }
  }

  point(x: number, y: number): [number, number] {
    const window = this.window;
    const px = ((x - window.left) / (window.right - window.left)) * this.raster.width;
    const py = ((y - window.top) / (window.bottom - window.top)) * this.raster.height;
    return [px, py];
  }

  private toDevice(points: number[]): number[] {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const [x, y] = this.point(points[i], points[i + 1]);
      out.push(x, y);
    }
    return out;
  }

  private scaleX(): number {
    return this.raster.width / Math.abs(this.window.right - this.window.left);
  }

  private scaleY(): number {
    return this.raster.height / Math.abs(this.window.bottom - this.window.top);
  }

  private penWidth(): number {
    if (!this.pen) return 0;
    // A zero-width pen draws a hairline: one pixel in the finished picture.
    if (this.pen.width === 0) return SUPERSAMPLE;
    return Math.max(SUPERSAMPLE, this.pen.width * ((this.scaleX() + this.scaleY()) / 2));
  }
}

export interface DecodedDib {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

/**
 * Decodes a Windows DIB (BITMAPINFOHEADER plus pixels), the bitmap payload
 * inside WMF and EMF records. Top-down and bottom-up rows, 1/4/8-bit palettes,
 * 16-bit 5-5-5, 24-bit and 32-bit pixels are handled; RLE is refused.
 */
export function decodeDib(view: DataView, offset: number, end: number): DecodedDib | null {
  if (offset < 0 || offset + 40 > end || offset + 40 > view.byteLength) return null;
  const headerSize = view.getUint32(offset, true);
  if (headerSize < 40 || offset + headerSize > end) return null;
  const rawWidth = view.getInt32(offset + 4, true);
  const rawHeight = view.getInt32(offset + 8, true);
  const bpp = view.getUint16(offset + 14, true);
  const compression = view.getUint32(offset + 16, true);
  const colorsUsed = view.getUint32(offset + 32, true);
  const width = Math.abs(rawWidth);
  const height = Math.abs(rawHeight);
  if (!width || !height || width > 20000 || height > 20000) return null;
  if (compression !== 0 && compression !== 3) return null;
  if (![1, 4, 8, 16, 24, 32].includes(bpp)) return null;
  const paletteCount = bpp <= 8 ? colorsUsed || 1 << bpp : 0;
  const paletteAt = offset + headerSize;
  const pixelsAt = paletteAt + paletteCount * 4;
  if (pixelsAt > end) return null;
  const palette: Array<[number, number, number]> = [];
  for (let i = 0; i < paletteCount; i++) {
    const p = paletteAt + i * 4;
    palette.push([view.getUint8(p + 2), view.getUint8(p + 1), view.getUint8(p)]);
  }
  const stride = Math.floor((width * bpp + 31) / 32) * 4;
  if (pixelsAt + stride * height > end) return null;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const topDown = rawHeight < 0;
  for (let y = 0; y < height; y++) {
    const srcY = topDown ? y : height - 1 - y;
    const row = pixelsAt + srcY * stride;
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;
      if (bpp === 24) {
        const p = row + x * 3;
        b = view.getUint8(p);
        g = view.getUint8(p + 1);
        r = view.getUint8(p + 2);
      } else if (bpp === 32) {
        const p = row + x * 4;
        b = view.getUint8(p);
        g = view.getUint8(p + 1);
        r = view.getUint8(p + 2);
        a = view.getUint8(p + 3) || 255;
      } else if (bpp === 16) {
        const value = view.getUint16(row + x * 2, true);
        r = Math.round(((value >> 10) & 31) * 255 / 31);
        g = Math.round(((value >> 5) & 31) * 255 / 31);
        b = Math.round((value & 31) * 255 / 31);
      } else {
        const byte = view.getUint8(row + Math.floor(x / (8 / bpp)));
        const shift = 8 - bpp - (x % (8 / bpp)) * bpp;
        const index = (byte >> shift) & ((1 << bpp) - 1);
        const entry = palette[index] ?? [0, 0, 0];
        r = entry[0];
        g = entry[1];
        b = entry[2];
      }
      const out = (y * width + x) * 4;
      pixels[out] = r;
      pixels[out + 1] = g;
      pixels[out + 2] = b;
      pixels[out + 3] = a;
    }
  }
  return { width, height, pixels };
}

function roundedOutline(left: number, top: number, right: number, bottom: number, rx: number, ry: number): number[] {
  const points: number[] = [];
  const corner = (cx: number, cy: number, from: number, to: number) => {
    const steps = 8;
    for (let step = 0; step <= steps; step++) {
      const angle = from + ((to - from) * step) / steps;
      points.push(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry);
    }
  };
  corner(right - rx, top + ry, -Math.PI / 2, 0);
  corner(right - rx, bottom - ry, 0, Math.PI / 2);
  corner(left + rx, bottom - ry, Math.PI / 2, Math.PI);
  corner(left + rx, top + ry, Math.PI, (3 * Math.PI) / 2);
  return points;
}

/** Picks a pixel size for a picture, so a huge metafile cannot eat memory. */
export function deviceSize(window: Window, longest = 640): { width: number; height: number } {
  const spanX = Math.abs(window.right - window.left) || 1;
  const spanY = Math.abs(window.bottom - window.top) || 1;
  const scale = longest / Math.max(spanX, spanY);
  const width = Math.max(8, Math.round(spanX * scale));
  const height = Math.max(8, Math.round(spanY * scale));
  return { width, height };
}
