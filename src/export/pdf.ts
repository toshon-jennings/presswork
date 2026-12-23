import { jsPDF } from "jspdf";
import { parseRichText, type TextRun } from "../model/html";
import { resolveDocFields } from "../format/fields";
import type { Doc, FillStyle, SceneObject, ShapeObject, StrokeStyle, TableObject, TextObject } from "../model/types";
import { cellObjects, placedCells } from "../format/tableLayout";
import { exclusionsForText, type WrapExclusion } from "../format/textWrap";
import { shapeRadius, STROKE_DASH } from "../model/render";
import { closestFamily } from "../model/fonts";
import { localFonts } from "../format/localFonts";
import { embedFonts, resolveFace, type EmbeddedFonts } from "./pdfFonts";
import { safeImageSrc } from "../lib/files";
import {
  fitText,
  justifyExtra,
  lineBaseline,
  lineStartX,
  measureRun,
  metricsContext,
  objectTextMetrics,
  runFont,
  runLetterSpacing,
  runSize,
} from "../format/textRender";

const PDF_FONTS: Record<string, "helvetica" | "times" | "courier"> = {
  Arial: "helvetica",
  Helvetica: "helvetica",
  Inter: "helvetica",
  Verdana: "helvetica",
  "Trebuchet MS": "helvetica",
  "Segoe UI": "helvetica",
  Calibri: "helvetica",
  Tahoma: "helvetica",
  "Archivo Black": "helvetica",
  Impact: "helvetica",
  Georgia: "times",
  "Times New Roman": "times",
  Times: "times",
  "Playfair Display": "times",
  "Source Serif 4": "times",
  Garamond: "times",
  Palatino: "times",
  "Courier New": "courier",
  "Space Mono": "courier",
  Courier: "courier",
};

const HEAVY_FONTS = new Set(["Archivo Black", "Impact"]);

function fontFor(family: string): "helvetica" | "times" | "courier" {
  if (PDF_FONTS[family]) return PDF_FONTS[family];
  const lower = family.toLowerCase();
  if (/sans/.test(lower)) return "helvetica";
  if (/serif|times|georgia|garamond|palatino|baskerville|minion|caslon|didot/.test(lower)) return "times";
  if (/mono|courier|consol/.test(lower)) return "courier";
  return "helvetica";
}

function parseColor(value: string): [number, number, number] {
  const text = value.trim();
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
    return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text);
  if (rgb) {
    return [Math.round(Number(rgb[1])) || 0, Math.round(Number(rgb[2])) || 0, Math.round(Number(rgb[3])) || 0];
  }
  if (text === "transparent") return [255, 255, 255];
  return [0, 0, 0];
}

function gradientAverage(fill: FillStyle): string {
  if (fill.type !== "gradient") return fill.color;
  const a = parseColor(fill.color);
  const b = parseColor(fill.color2);
  return `#${[0, 1, 2].map((i) => Math.round((a[i] + b[i]) / 2).toString(16).padStart(2, "0")).join("")}`;
}

function fontStyle(run: TextRun, fallback: TextObject["style"]): string {
  const bold = (run.bold ?? fallback.bold) || HEAVY_FONTS.has(run.family ?? fallback.fontFamily);
  const italic = run.italic ?? fallback.italic;
  if (bold && italic) return "bolditalic";
  if (bold) return "bold";
  if (italic) return "italic";
  return "normal";
}

interface PreparedImage {
  data: string;
  format: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

async function prepareImage(src: string, obj: Extract<SceneObject, { kind: "image" }>): Promise<PreparedImage | null> {
  const safeSrc = safeImageSrc(src);
  if (!safeSrc) return null;
  const img = await loadImage(safeSrc);
  const iw = img.naturalWidth || 300;
  const ih = img.naturalHeight || 200;
  const rad = (obj.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotated = Math.abs(obj.rotation % 360) > 0.01;
  const cw = rotated ? Math.round(obj.w * cos + obj.h * sin) : obj.w;
  const ch = rotated ? Math.round(obj.w * sin + obj.h * cos) : obj.h;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.min(4000, Math.round(cw * scale)));
  canvas.height = Math.max(1, Math.min(4000, Math.round(ch * scale)));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(canvas.width / cw, canvas.height / ch);
  ctx.translate(cw / 2, ch / 2);
  if (rotated) ctx.rotate(rad);
  ctx.translate(-obj.w / 2, -obj.h / 2);
  if (obj.radius > 0) {
    roundedRectPath(ctx, 0, 0, obj.w, obj.h, obj.radius);
    ctx.clip();
  }
  if (obj.fit === "fill") {
    ctx.drawImage(img, 0, 0, obj.w, obj.h);
  } else if (obj.fit === "contain") {
    const fit = Math.min(obj.w / iw, obj.h / ih);
    const dw = iw * fit;
    const dh = ih * fit;
    ctx.drawImage(img, (obj.w - dw) / 2, (obj.h - dh) / 2, dw, dh);
  } else {
    const fit = Math.max(obj.w / iw, obj.h / ih);
    const sw = obj.w / fit;
    const sh = obj.h / fit;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, obj.w, obj.h);
  }
  return {
    data: canvas.toDataURL("image/png"),
    format: "PNG",
    x: obj.x + obj.w / 2 - cw / 2,
    y: obj.y + obj.h / 2 - ch / 2,
    w: cw,
    h: ch,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be decoded"));
    img.src = src;
  });
}

function drawStroke(doc: jsPDF, stroke: StrokeStyle, scale = 1): void {
  if (!stroke.enabled) return;
  const [r, g, b] = parseColor(stroke.color);
  doc.setDrawColor(r, g, b);
  doc.setLineWidth(Math.max(0.1, stroke.width * scale));
  doc.setLineDashPattern(STROKE_DASH[stroke.dash], 0);
}

function rotatedPoint(x: number, y: number, rad: number, cx: number, cy: number): [number, number] {
  if (!rad) return [x, y];
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * Math.cos(rad) - dy * Math.sin(rad), cy + dx * Math.sin(rad) + dy * Math.cos(rad)];
}

function drawRotatedText(
  doc: jsPDF,
  text: string,
  x: number,
  baseline: number,
  rad: number,
  cx: number,
  cy: number,
  rotation: number,
): void {
  const [drawX, drawY] = rotatedPoint(x, baseline, rad, cx, cy);
  doc.text(text, drawX, drawY, { angle: rotation ? -rotation : undefined });
}

function drawUnderline(
  doc: jsPDF,
  x1: number,
  x2: number,
  y: number,
  rad: number,
  cx: number,
  cy: number,
): void {
  const [sx, sy] = rotatedPoint(x1, y, rad, cx, cy);
  const [ex, ey] = rotatedPoint(x2, y, rad, cx, cy);
  doc.line(sx, sy, ex, ey);
}

/**
 * Draws a run one segment at a time and moves the pen itself, so the space
 * between words is a pen move rather than a space glyph. Justified text needs
 * that, and so does an embedded font: jsPDF gives a custom face no width for the
 * space character, so a drawn space closes up in some viewers.
 *
 * Where a segment starts is the layout's decision, so the PDF's words sit where
 * the editor put them. When `trusted` is true the face is the one the screen
 * measured with, and the layout's own width is the advance. When it is false the
 * face is a base-14 stand-in, and the advance is the width jsPDF will really
 * draw, so a word can never run into the word after it.
 */
function drawSegmentedRun(
  doc: jsPDF,
  text: string,
  x: number,
  baseline: number,
  extra: number,
  measure: (segment: string) => number,
  tracking: number,
  trusted: boolean,
  rad: number,
  cx: number,
  cy: number,
  rotation: number,
): number {
  // Any whitespace is a pen move, not a drawn glyph: a plain space, and also
  // the non-breaking ones Publisher leaves in a story, which jsPDF gives no
  // width and would close up.
  const segments = text.split(/(\s+)/);
  for (const segment of segments) {
    if (!segment) continue;
    if (/^\s+$/.test(segment)) {
      x += measure(segment) + extra * segment.length;
      continue;
    }
    drawRotatedText(doc, segment, x, baseline, rad, cx, cy, rotation);
    x += trusted ? measure(segment) : drawnWidth(doc, segment, tracking);
  }
  return x;
}

/** The width jsPDF itself draws a segment at: its table plus character spacing. */
function drawnWidth(doc: jsPDF, text: string, tracking: number): number {
  try {
    return doc.getTextWidth(text) + tracking * text.length;
  } catch {
    return text.length * 1;
  }
}

function drawTextBackground(doc: jsPDF, obj: TextObject): void {
  const filled = obj.fill.type !== "none";
  if (!filled && !obj.stroke.enabled) return;
  const style = filled && obj.stroke.enabled ? "FD" : filled ? "F" : "S";
  const color = parseColor(filled ? gradientAverage(obj.fill) : "#ffffff");
  doc.setFillColor(color[0], color[1], color[2]);
  drawStroke(doc, obj.stroke);
  const rad = (obj.rotation * Math.PI) / 180;
  if (Math.abs(obj.rotation) > 0.01) {
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    const corners: Array<[number, number]> = [
      [obj.x, obj.y],
      [obj.x + obj.w, obj.y],
      [obj.x + obj.w, obj.y + obj.h],
      [obj.x, obj.y + obj.h],
    ];
    drawPolygon(doc, corners.map(([x, y]) => rotatedPoint(x, y, rad, cx, cy)), style);
  } else {
    const radius = Math.max(0, Math.min(obj.radius, Math.min(obj.w, obj.h) / 2));
    doc.roundedRect(obj.x, obj.y, obj.w, obj.h, radius, radius, style);
  }
  // Underlines and rules drawn next must not inherit the dash.
  doc.setLineDashPattern([], 0);
}

function drawTextObject(doc: jsPDF, obj: TextObject, ctx: CanvasRenderingContext2D, fonts: EmbeddedFonts, exclusions: WrapExclusion[] = []): void {
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: obj.opacity }));
  } catch {
    // ignore
  }
  const s = obj.style;
  const padding = s.padding;
  const { columns, gap, colW, boxH } = objectTextMetrics(obj);
  // Shrink to fit first: the frame clips, so unreduced text loses its last lines.
  const fitted = fitText(parseRichText(obj.html, s.align), obj, colW, columns, boxH, undefined, exclusions);
  const textObj = fitted.obj;
  const layout = fitted.layout;

  drawTextBackground(doc, obj);

  let startY = obj.y + padding;
  if (s.valign === "middle") startY += Math.max(0, (obj.h - padding * 2 - layout.maxColumnHeight) / 2);
  else if (s.valign === "bottom") startY += Math.max(0, obj.h - padding * 2 - layout.maxColumnHeight);

  const rad = (obj.rotation * Math.PI) / 180;
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  const columnY = new Array<number>(columns).fill(startY);

  // Text frames clip their content, exactly like the editor's overflow:hidden.
  // Rotated frames are left unclipped: jsPDF cannot rotate a clip path.
  const clipped = Math.abs(obj.rotation) < 0.01;
  let clipSaved = false;
  if (clipped) {
    try {
      doc.saveGraphicsState();
      clipSaved = true;
      const radius = Math.max(0, Math.min(obj.radius, Math.min(obj.w, obj.h) / 2));
      // A null style means "do not paint": the path is only used for the clip.
      // Any other style (undefined included) strokes a frame around the text.
      doc.roundedRect(obj.x, obj.y, obj.w, obj.h, radius, radius, null);
      doc.clip();
      // clip() only writes "W"; the path must be consumed for the clip to apply.
      doc.discardPath();
    } catch {
      // If clipping is unavailable, drawing the text uncut is better than failing.
    }
  }

  layout.lines.forEach((entry, index) => {
    const column = layout.colForLine[index];
    const colX = obj.x + padding + column * (colW + gap);
    const yTop = columnY[column];
    const baseline = yTop + lineBaseline(entry);
    const extra = justifyExtra(entry);
    let x = lineStartX(entry, colX);

    for (const placed of entry.line.runs) {
      const run = placed.run;
      const size = runSize(run, textObj);
      // A family that travels with the export is drawn as itself; one the app
      // does not ship is drawn as the closest family it does, which the import
      // report names. Only a family whose file failed to arrive drops to
      // base-14.
      const family = run.family ?? s.fontFamily;
      const stand = closestFamily(family);
      const style = fontStyle(run, s);
      const face = resolveFace(fonts, stand, style);
      if (face) doc.setFont(face.name, face.style);
      else doc.setFont(fontFor(stand), style);
      doc.setFontSize(size);
      try {
        doc.setCharSpace(runLetterSpacing(run, textObj));
      } catch {
        // older jsPDF
      }
      const color = parseColor(run.color ?? s.color);
      doc.setTextColor(color[0], color[1], color[2]);
      const isLast = placed === entry.line.runs[entry.line.runs.length - 1];
      const text = isLast ? placed.text.replace(/\s+$/, "") : placed.text;
      const tracking = runLetterSpacing(run, textObj);
              const runStart = x;
      if (text) {
        // Justified text and every embedded face are drawn word by word so a
        // space is a pen move. With an embedded face the widths are the
        // layout's own, so a line stays where the editor put it; without one
        // they are jsPDF's, so two words cannot overlap.
        if (extra > 0 || face) {
          const measure = (segment: string) => measureRun(ctx, segment, run, textObj);
          x = drawSegmentedRun(doc, text, x, baseline, extra, measure, tracking, Boolean(face), rad, cx, cy, obj.rotation);
        } else {
          drawRotatedText(doc, text, x, baseline, rad, cx, cy, obj.rotation);
          x += drawnWidth(doc, text, tracking);
        }
        if (run.underline || s.underline) {
          doc.setDrawColor(color[0], color[1], color[2]);
          doc.setLineWidth(Math.max(0.4, size / 20));
          drawUnderline(doc, runStart, x, baseline + size * 0.11, rad, cx, cy);
        }
      } else {
        x += placed.width;
      }
    }
    columnY[column] += entry.spaceBefore + entry.lineHeight + entry.spaceAfter;
  });

  try {
    doc.setCharSpace(0);
  } catch {
    // ignore
  }
  if (clipSaved) {
    try {
      doc.restoreGraphicsState();
    } catch {
      // ignore
    }
  }
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: 1 }));
  } catch {
    // ignore
  }
}

/** A table's box, then each cell drawn as a clipped text frame. */
function drawTableObject(doc: jsPDF, obj: TableObject, ctx: CanvasRenderingContext2D, fonts: EmbeddedFonts): void {
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: obj.opacity }));
  } catch {
    // ignore
  }
  const filled = obj.fill.type !== "none";
  if (filled || obj.stroke.enabled) {
    const style = filled && obj.stroke.enabled ? "FD" : filled ? "F" : "S";
    const color = parseColor(filled ? gradientAverage(obj.fill) : "#ffffff");
    doc.setFillColor(color[0], color[1], color[2]);
    drawStroke(doc, obj.stroke);
    const radius = Math.max(0, Math.min(obj.radius, Math.min(obj.w, obj.h) / 2));
    doc.roundedRect(obj.x, obj.y, obj.w, obj.h, radius, radius, style);
    doc.setLineDashPattern([], 0);
  }
  for (const spot of placedCells(obj)) {
    const cell = obj.cells[spot.index];
    if (cell?.fill) {
      const color = parseColor(cell.fill);
      doc.setFillColor(color[0], color[1], color[2]);
      doc.rect(spot.x, spot.y, spot.w, spot.h, "F");
    }
    const borders = cell?.borders;
    if (borders) {
      const line = (x1: number, y1: number, x2: number, y2: number, rule: { color: string; width: number }) => {
        const color = parseColor(rule.color);
        doc.setDrawColor(color[0], color[1], color[2]);
        doc.setLineWidth(rule.width);
        doc.line(x1, y1, x2, y2);
      };
      if (borders.top) line(spot.x, spot.y, spot.x + spot.w, spot.y, borders.top);
      if (borders.right) line(spot.x + spot.w, spot.y, spot.x + spot.w, spot.y + spot.h, borders.right);
      if (borders.bottom) line(spot.x, spot.y + spot.h, spot.x + spot.w, spot.y + spot.h, borders.bottom);
      if (borders.left) line(spot.x, spot.y, spot.x, spot.y + spot.h, borders.left);
    }
  }
  const cells = cellObjects(obj);
  for (const spot of placedCells(obj)) drawTextObject(doc, cells[spot.index], ctx, fonts);
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: 1 }));
  } catch {
    // ignore
  }
}

/** The same ten percentages the editor's CSS clip-path uses. */
const STAR_POINTS: Array<[number, number]> = [
  [50, 0],
  [61, 35],
  [98, 35],
  [68, 57],
  [79, 91],
  [50, 70],
  [21, 91],
  [32, 57],
  [2, 35],
  [39, 35],
];

function polygonPoints(shape: ShapeObject): Array<[number, number]> {
  const { x, y, w, h } = shape;
  switch (shape.shape) {
    case "triangle":
      return [
        [x + w / 2, y],
        [x + w, y + h],
        [x, y + h],
      ];
    case "diamond":
      return [
        [x + w / 2, y],
        [x + w, y + h / 2],
        [x + w / 2, y + h],
        [x, y + h / 2],
      ];
    case "hexagon":
      return [
        [x + w * 0.25, y],
        [x + w * 0.75, y],
        [x + w, y + h / 2],
        [x + w * 0.75, y + h],
        [x + w * 0.25, y + h],
        [x, y + h / 2],
      ];
    case "star":
      return STAR_POINTS.map(([px, py]) => [x + (px / 100) * w, y + (py / 100) * h]);
    case "arrow":
      return [
        [x, y + h * 0.34],
        [x + w * 0.6, y + h * 0.34],
        [x + w * 0.6, y + h * 0.06],
        [x + w, y + h / 2],
        [x + w * 0.6, y + h * 0.94],
        [x + w * 0.6, y + h * 0.66],
        [x, y + h * 0.66],
      ];
    default: {
      const r = shapeRadius(shape.shape, w, h, shape.radius);
      const corners: Array<[number, number]> = [[x + w - r, y + r], [x + w - r, y + h - r], [x + r, y + h - r], [x + r, y + r]];
      const steps = r ? 8 : 0;
      return corners.flatMap(([px, py], corner) =>
        Array.from({ length: steps + 1 }, (_, i): [number, number] => {
          const t = (corner - 1 + (steps ? i / steps : 0)) * (Math.PI / 2);
          return [px + Math.cos(t) * r, py + Math.sin(t) * r];
        }),
      );
    }
  }
}

function drawShapeObject(doc: jsPDF, shape: ShapeObject): void {
  const fill = shape.fill.type === "none" ? null : gradientAverage(shape.fill);
  const hasStroke = shape.stroke.enabled && shape.stroke.width > 0;
  const style = fill && hasStroke ? "FD" : fill ? "F" : hasStroke ? "S" : null;
  if (!style) return;
  const fillColor = fill ? parseColor(fill) : [255, 255, 255];
  doc.setFillColor(fillColor[0], fillColor[1], fillColor[2]);
  drawStroke(doc, shape.stroke);
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: shape.opacity }));
  } catch {
    // ignore
  }

  const rad = (shape.rotation * Math.PI) / 180;
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  const transform = (px: number, py: number): [number, number] => rotatedPoint(px, py, rad, cx, cy);

  if (shape.shape === "line") {
    const a = transform(shape.x, shape.y + shape.h / 2);
    const b = transform(shape.x + shape.w, shape.y + shape.h / 2);
    doc.line(a[0], a[1], b[0], b[1]);
  } else if (shape.shape === "ellipse") {
    if (shape.rotation) {
      const points: Array<[number, number]> = [];
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * Math.PI * 2;
        points.push(transform(cx + (Math.cos(t) * shape.w) / 2, cy + (Math.sin(t) * shape.h) / 2));
      }
      drawPolygon(doc, points, style);
    } else {
      doc.ellipse(cx, cy, shape.w / 2, shape.h / 2, style);
    }
  } else if (shape.shape === "rect" || shape.shape === "roundRect") {
    if (shape.rotation) {
      drawPolygon(doc, polygonPoints(shape).map(([px, py]) => transform(px, py)), style);
    } else {
      const r = shapeRadius(shape.shape, shape.w, shape.h, shape.radius);
      doc.roundedRect(shape.x, shape.y, shape.w, shape.h, r, r, style);
    }
  } else {
    drawPolygon(doc, polygonPoints(shape).map(([px, py]) => transform(px, py)), style);
  }
  doc.setLineDashPattern([], 0);
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: 1 }));
  } catch {
    // ignore
  }
}

function drawPolygon(doc: jsPDF, points: Array<[number, number]>, style: string): void {
  if (!points.length) return;
  const [x0, y0] = points[0];
  const deltas: Array<[number, number]> = [];
  for (let i = 1; i < points.length; i++) {
    deltas.push([points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]);
  }
  doc.lines(deltas, x0, y0, [1, 1], style, true);
}

async function drawImageObject(doc: jsPDF, obj: Extract<SceneObject, { kind: "image" }>): Promise<void> {
  const prepared = await prepareImage(obj.src, obj);
  if (!prepared) return;
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: obj.opacity }));
  } catch {
    // ignore
  }
  try {
    doc.addImage(prepared.data, prepared.format, prepared.x, prepared.y, prepared.w, prepared.h, undefined, "FAST");
  } catch {
    // Skip images jsPDF cannot decode rather than failing the whole export.
  }
  try {
    doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: 1 }));
  } catch {
    // ignore
  }
}

export interface PdfExportOptions {
  title?: string;
  onProgress?: (done: number, total: number) => void;
  /** 1-based page numbers to draw, in the order given. Default: every page. */
  pages?: number[];
  /** Extra paper on every side of the trim edge, in points. Default 0. */
  bleed?: number;
  /** Trim marks in the bleed area. They need the room a bleed gives them. */
  cropMarks?: boolean;
}

const MM_TO_PT = 72 / 25.4;
/** A box this close to the trim edge counts as touching it. */
const BLEED_TOUCH_TOLERANCE = 0.5;
/** Free paper between a trim mark and the trim edge. */
const CROP_MARK_GAP = 2 * MM_TO_PT;

/**
 * Art that reaches the trim edge has to run into the bleed, or the trimmed
 * sheet shows a white sliver at the edge. Shapes and pictures grow outward by
 * the bleed; a text frame and a table keep their box, so their text and rules
 * stay where the editor put them.
 */
function bleedBox(obj: SceneObject, bleed: number, pageW: number, pageH: number): SceneObject {
  if (bleed <= 0) return obj;
  if (obj.kind !== "shape" && obj.kind !== "image") return obj;
  const left = obj.x <= BLEED_TOUCH_TOLERANCE;
  const right = obj.x + obj.w >= pageW - BLEED_TOUCH_TOLERANCE;
  const top = obj.y <= BLEED_TOUCH_TOLERANCE;
  const bottom = obj.y + obj.h >= pageH - BLEED_TOUCH_TOLERANCE;
  if (!left && !right && !top && !bottom) return obj;
  return {
    ...obj,
    x: left ? obj.x - bleed : obj.x,
    y: top ? obj.y - bleed : obj.y,
    w: obj.w + (left ? bleed : 0) + (right ? bleed : 0),
    h: obj.h + (top ? bleed : 0) + (bottom ? bleed : 0),
  };
}

/** Four pairs of corner marks, drawn outward from the trim edge to the paper edge. */
function drawCropMarks(pdf: jsPDF, bleed: number, pageW: number, pageH: number): void {
  const gap = Math.min(CROP_MARK_GAP, bleed / 2);
  const trimL = bleed;
  const trimT = bleed;
  const trimR = bleed + pageW;
  const trimB = bleed + pageH;
  const mediaR = pageW + bleed * 2;
  const mediaB = pageH + bleed * 2;
  const [r, g, b] = parseColor("#000000");
  pdf.setDrawColor(r, g, b);
  pdf.setLineWidth(0.25);
  // Horizontal marks beside each corner.
  pdf.line(0, trimT, trimL - gap, trimT);
  pdf.line(trimR + gap, trimT, mediaR, trimT);
  pdf.line(0, trimB, trimL - gap, trimB);
  pdf.line(trimR + gap, trimB, mediaR, trimB);
  // Vertical marks above and below each corner.
  pdf.line(trimL, 0, trimL, trimT - gap);
  pdf.line(trimL, trimB + gap, trimL, mediaB);
  pdf.line(trimR, 0, trimR, trimT - gap);
  pdf.line(trimR, trimB + gap, trimR, mediaB);
}

/**
 * Every font family the document asks for, from a frame's own style and from
 * any inline family an imported run carries.
 */
function familiesInDoc(doc: Doc): Set<string> {
  const families = new Set<string>();
  const addInline = (html: string) => {
    for (const match of html.matchAll(/font-family:\s*([^;"'>]+)/gi)) {
      const name = match[1].trim().replace(/^["']|["']$/g, "").split(",")[0].trim();
      if (!name) return;
      families.add(name);
      // The stand-in is embedded too: the run is drawn with it, not with the
      // family the file asks for.
      families.add(closestFamily(name));
    }
  };
  for (const page of doc.pages) {
    for (const obj of page.objects) {
      if (obj.kind === "text") {
        families.add(obj.style.fontFamily);
        families.add(closestFamily(obj.style.fontFamily));
        addInline(obj.html);
      } else if (obj.kind === "table") {
        for (const cell of obj.cells) {
          families.add(cell.style.fontFamily);
          families.add(closestFamily(cell.style.fontFamily));
          addInline(cell.html);
        }
      }
    }
  }
  return families;
}

/** The pages to draw, in order, from the caller's 1-based list or every page. */
function pagesToDraw(doc: Doc, requested?: number[]): number[] {
  const all = doc.pages.map((_, index) => index + 1);
  if (!requested?.length) return all;
  const wanted = new Set(requested.filter((page) => Number.isInteger(page) && page >= 1 && page <= all.length));
  return all.filter((page) => wanted.has(page));
}

export async function exportPdf(source: Doc, options: PdfExportOptions = {}): Promise<Blob> {
  const doc = resolveDocFields(source);
  if (typeof document !== "undefined") {
    await document.fonts.ready.catch(() => undefined);
  }
  const ctx = metricsContext();
  if (!ctx) throw new Error("The PDF exporter needs a browser to measure fonts.");
  const first = doc.pages[0];
  const bleed = Math.max(0, options.bleed ?? 0);
  // The paper is the trim size plus the bleed, and the design sits inside it.
  const mediaW = doc.pageW + bleed * 2;
  const mediaH = doc.pageH + bleed * 2;
  const orientation = mediaW > mediaH ? "landscape" : "portrait";
  const pdf = new jsPDF({
    unit: "pt",
    format: [mediaW, mediaH],
    orientation,
    compress: true,
  });
  if (options.title ?? doc.title) pdf.setProperties({ title: options.title ?? doc.title, creator: "Presswork" });

  if (!first) return pdf.output("blob");

  // The document's own fonts travel in the file, so line lengths match the
  // editor. A licensed file the user loaded this session travels too.
  const fonts = await embedFonts(pdf, familiesInDoc(doc), undefined, undefined, localFonts());
  const pages = pagesToDraw(doc, options.pages);
  const total = pages.length;
  const marks = Boolean(options.cropMarks) && bleed > 0;
  for (let index = 0; index < total; index++) {
    const page = doc.pages[pages[index] - 1];
    if (!page) continue;
    if (index > 0) pdf.addPage([mediaW, mediaH], orientation);
    const [br, bg, bb] = parseColor(page.background || doc.pageBackground || "#ffffff");
    pdf.setFillColor(br, bg, bb);
    // The paper colour runs into the bleed, so a trimmed edge never shows white.
    pdf.rect(0, 0, mediaW, mediaH, "F");

    for (const source of page.objects) {
      const placed = bleedBox(source, bleed, doc.pageW, doc.pageH);
      const obj = { ...placed, x: placed.x + bleed, y: placed.y + bleed } as SceneObject;
      if (obj.kind === "shape") drawShapeObject(pdf, obj);
      else if (obj.kind === "image") await drawImageObject(pdf, obj);
      else if (obj.kind === "table") drawTableObject(pdf, obj, ctx, fonts);
      else if (obj.kind === "text") {
        const exclusions = exclusionsForText(page, source as TextObject).map((e) => ({
          ...e,
          x0: e.x0 + bleed,
          y0: e.y0 + bleed,
          x1: e.x1 + bleed,
          y1: e.y1 + bleed,
        }));
        drawTextObject(pdf, obj, ctx, fonts, exclusions);
      }
    }
    if (marks) drawCropMarks(pdf, bleed, doc.pageW, doc.pageH);
    options.onProgress?.(index + 1, total);
  }

  return pdf.output("blob");
}

export function exportPdfNow(source: Doc): Blob {
  const doc = resolveDocFields(source);
  // Synchronous paths are still useful for tiny documents; images are skipped,
  // and there is no await here to fetch the font files, so this path keeps the
  // base-14 faces.
  const ctx = metricsContext();
  const fonts: EmbeddedFonts = new Map();
  const orientation = doc.pageW > doc.pageH ? "landscape" : "portrait";
  const pdf = new jsPDF({ unit: "pt", format: [doc.pageW, doc.pageH], orientation, compress: true });
  doc.pages.forEach((page, index) => {
    if (index > 0) pdf.addPage([doc.pageW, doc.pageH], orientation);
    for (const obj of page.objects) {
      if (obj.kind === "shape") drawShapeObject(pdf, obj);
      else if (obj.kind === "table" && ctx) drawTableObject(pdf, obj, ctx, fonts);
      else if (obj.kind === "text" && ctx) drawTextObject(pdf, obj, ctx, fonts, exclusionsForText(page, obj));
    }
  });
  return pdf.output("blob");
}
