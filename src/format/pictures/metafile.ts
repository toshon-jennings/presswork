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

type Handle = Brush | Pen;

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
  private saved: { brush: Brush | null; pen: Pen | null; window: Window; position: { x: number; y: number } }[] = [];
  private reported = new Set<string>();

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

  deleteObject(index: number): void {
    this.objects.delete(index);
  }

  selectObject(index: number): void {
    const object = this.objects.get(index);
    if (!object) return;
    if (object.kind === "pen") this.pen = object;
    else this.brush = object;
  }

  save(): void {
    this.saved.push({
      brush: this.brush,
      pen: this.pen,
      window: this.window,
      position: { ...this.position },
    });
  }

  restore(): void {
    const state = this.saved.pop();
    if (!state) return;
    this.brush = state.brush;
    this.pen = state.pen;
    this.window = state.window;
    this.position = state.position;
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

  /** Text needs a font: say so instead of drawing nothing. */
  text(): void {
    this.note("text in the picture was not drawn, because it needs a font.");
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
