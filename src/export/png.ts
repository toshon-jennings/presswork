import { parseRichText, type TextRun } from "../model/html";
import { resolveDocFields } from "../format/fields";
import type { Doc, FillStyle, Page, ShapeObject, TableObject, TextObject } from "../model/types";
import { hexToRgba } from "../model/render";
import { cellObjects, placedCells } from "../format/tableLayout";
import { exclusionsForText, type WrapExclusion } from "../format/textWrap";
import { safeImageSrc } from "../lib/files";
import {
  fitText,
  justifyExtra,
  lineBaseline,
  lineStartX,
  measureRun,
  objectTextMetrics,
  runFont,
  runLetterSpacing,
  runSize,
  setCanvasLetterSpacing,
} from "../format/textRender";


function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be decoded"));
    img.src = src;
  });
}

function gradientFor(ctx: CanvasRenderingContext2D, fill: FillStyle, w: number, h: number): string | CanvasGradient {
  if (fill.type !== "gradient") return fill.color;
  const angle = ((fill.angle - 90) * Math.PI) / 180;
  const cx = w / 2;
  const cy = h / 2;
  const length = (Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle))) / 2;
  const gradient = ctx.createLinearGradient(
    cx - Math.cos(angle) * length,
    cy - Math.sin(angle) * length,
    cx + Math.cos(angle) * length,
    cy + Math.sin(angle) * length,
  );
  gradient.addColorStop(0, fill.color);
  gradient.addColorStop(1, fill.color2);
  return gradient;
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

function shapePath(ctx: CanvasRenderingContext2D, shape: ShapeObject): void {
  const { x, y, w, h } = shape;
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.beginPath();
  switch (shape.shape) {
    case "ellipse":
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case "roundRect":
      roundedRectPath(ctx, x, y, w, h, shape.radius);
      break;
    case "triangle":
      ctx.moveTo(cx, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      break;
    case "diamond":
      ctx.moveTo(cx, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(cx, y + h);
      ctx.lineTo(x, cy);
      ctx.closePath();
      break;
    case "hexagon":
      ctx.moveTo(x + w * 0.25, y);
      ctx.lineTo(x + w * 0.75, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(x + w * 0.75, y + h);
      ctx.lineTo(x + w * 0.25, y + h);
      ctx.lineTo(x, cy);
      ctx.closePath();
      break;
    case "star":
      for (let i = 0; i < STAR_POINTS.length; i++) {
        const [px, py] = STAR_POINTS[i];
        const pointX = x + (px / 100) * w;
        const pointY = y + (py / 100) * h;
        if (i === 0) ctx.moveTo(pointX, pointY);
        else ctx.lineTo(pointX, pointY);
      }
      ctx.closePath();
      break;
    case "arrow":
      ctx.moveTo(x, y + h * 0.34);
      ctx.lineTo(x + w * 0.6, y + h * 0.34);
      ctx.lineTo(x + w * 0.6, y + h * 0.06);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(x + w * 0.6, y + h * 0.94);
      ctx.lineTo(x + w * 0.6, y + h * 0.66);
      ctx.lineTo(x, y + h * 0.66);
      ctx.closePath();
      break;
    case "line":
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      break;
    default:
      roundedRectPath(ctx, x, y, w, h, 0);
  }
}

function applyStroke(ctx: CanvasRenderingContext2D, width: number, dash: string): void {
  ctx.lineWidth = Math.max(0.4, width);
  if (dash === "dash") ctx.setLineDash([6, 4]);
  else if (dash === "dot") ctx.setLineDash([1.5, 3]);
  else if (dash === "dashdot") ctx.setLineDash([6, 3, 1.5, 3]);
  else ctx.setLineDash([]);
}

function drawJustifiedRun(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  extra: number,
  obj: TextObject,
  run: TextRun,
): number {
  const segments = text.split(/( )/);
  for (const segment of segments) {
    if (!segment) continue;
    if (segment === " ") {
      x += measureRun(ctx, " ", run, obj) + extra;
      continue;
    }
    ctx.fillText(segment, x, baseline);
    x += measureRun(ctx, segment, run, obj);
  }
  return x;
}

function drawTextBlock(ctx: CanvasRenderingContext2D, obj: TextObject, exclusions: WrapExclusion[] = []): void {
  const s = obj.style;
  const padding = s.padding;
  const { columns, gap, colW, boxH } = objectTextMetrics(obj);
  // Shrink to fit first, the same way the PDF export does.
  const fitted = fitText(parseRichText(obj.html, s.align), obj, colW, columns, boxH, undefined, exclusions);
  const textObj = fitted.obj;
  const layout = fitted.layout;

  let startY = obj.y + padding;
  if (s.valign === "middle") startY += Math.max(0, (obj.h - padding * 2 - layout.maxColumnHeight) / 2);
  else if (s.valign === "bottom") startY += Math.max(0, obj.h - padding * 2 - layout.maxColumnHeight);

  const rad = (obj.rotation * Math.PI) / 180;
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  ctx.save();
  if (obj.rotation) {
    ctx.translate(cx, cy);
    ctx.rotate(rad);
    ctx.translate(-cx, -cy);
  }
  ctx.textBaseline = "alphabetic";
  const columnY = new Array<number>(columns).fill(startY);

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
      ctx.font = runFont(run, size, textObj);
      setCanvasLetterSpacing(ctx, runLetterSpacing(run, textObj));
      ctx.fillStyle = run.color ?? s.color;
      const isLast = placed === entry.line.runs[entry.line.runs.length - 1];
      const text = isLast ? placed.text.replace(/\s+$/, "") : placed.text;
      const runStart = x;
      if (text) {
        if (extra > 0) x = drawJustifiedRun(ctx, text, x, baseline, extra, textObj, run);
        else {
          ctx.fillText(text, x, baseline);
          x += placed.width;
        }
        if (run.underline || s.underline) {
          ctx.strokeStyle = run.color ?? s.color;
          ctx.lineWidth = Math.max(0.4, size / 20);
          ctx.beginPath();
          ctx.moveTo(runStart, baseline + size * 0.11);
          ctx.lineTo(x, baseline + size * 0.11);
          ctx.stroke();
        }
      } else {
        x += placed.width;
      }
    }
    columnY[column] += entry.spaceBefore + entry.lineHeight + entry.spaceAfter;
  });

  setCanvasLetterSpacing(ctx, 0);
  ctx.restore();
}

/** A table's box, then each cell's text clipped to its own rectangle. */
function drawTableObject(ctx: CanvasRenderingContext2D, obj: TableObject): void {
  ctx.save();
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  if (obj.rotation) {
    ctx.translate(cx, cy);
    ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.globalAlpha = obj.opacity;
  if (obj.shadow.enabled) {
    ctx.shadowColor = hexToRgba(obj.shadow.color, obj.shadow.opacity);
    ctx.shadowBlur = obj.shadow.blur;
    ctx.shadowOffsetX = obj.shadow.dx;
    ctx.shadowOffsetY = obj.shadow.dy;
  }
  if (obj.fill.type !== "none" || obj.stroke.enabled) {
    roundedRectPath(ctx, obj.x, obj.y, obj.w, obj.h, obj.radius);
    if (obj.fill.type !== "none") {
      ctx.fillStyle = gradientFor(ctx, obj.fill, obj.w, obj.h);
      ctx.fill();
    }
    if (obj.stroke.enabled) {
      ctx.strokeStyle = obj.stroke.color;
      applyStroke(ctx, obj.stroke.width, obj.stroke.dash);
      ctx.stroke();
    }
  }
  ctx.shadowColor = "transparent";
  const placed = placedCells(obj);
  for (const spot of placed) {
    const cell = obj.cells[spot.index];
    if (cell?.fill) {
      ctx.fillStyle = cell.fill;
      ctx.fillRect(spot.x, spot.y, spot.w, spot.h);
    }
    const borders = cell?.borders;
    if (borders) {
      const line = (x1: number, y1: number, x2: number, y2: number, rule: { color: string; width: number }) => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = rule.color;
        ctx.lineWidth = rule.width;
        ctx.stroke();
      };
      if (borders.top) line(spot.x, spot.y, spot.x + spot.w, spot.y, borders.top);
      if (borders.right) line(spot.x + spot.w, spot.y, spot.x + spot.w, spot.y + spot.h, borders.right);
      if (borders.bottom) line(spot.x, spot.y + spot.h, spot.x + spot.w, spot.y + spot.h, borders.bottom);
      if (borders.left) line(spot.x, spot.y, spot.x, spot.y + spot.h, borders.left);
    }
  }
  const cells = cellObjects(obj);
  for (const spot of placed) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(spot.x, spot.y, spot.w, spot.h);
    ctx.clip();
    drawTextBlock(ctx, cells[spot.index]);
    ctx.restore();
  }
  ctx.restore();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  obj: Extract<Page["objects"][number], { kind: "image" }>,
): void {
  const { x, y, w, h } = obj;
  ctx.save();
  const rad = (obj.rotation * Math.PI) / 180;
  if (obj.rotation) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(rad);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }
  ctx.globalAlpha = obj.opacity;
  if (obj.radius > 0) {
    roundedRectPath(ctx, x, y, w, h, obj.radius);
    ctx.clip();
  }
  const iw = img.naturalWidth || w;
  const ih = img.naturalHeight || h;
  if (obj.fit === "fill") {
    ctx.drawImage(img, x, y, w, h);
  } else if (obj.fit === "contain") {
    const scale = Math.min(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }
  ctx.restore();
}

export async function exportPagePng(source: Doc, pageIndex: number, requestedScale = 2): Promise<string> {
  const doc = resolveDocFields(source);
  await document.fonts.ready.catch(() => undefined);
  const page = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, pageIndex))];
  if (!page) throw new Error("No page to export.");
  const maxSide = 6000;
  const scale = Math.min(requestedScale, maxSide / Math.max(doc.pageW, doc.pageH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(doc.pageW * scale));
  canvas.height = Math.max(1, Math.round(doc.pageH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The browser could not create a canvas.");
  ctx.scale(scale, scale);
  ctx.fillStyle = page.background || doc.pageBackground || "#ffffff";
  ctx.fillRect(0, 0, doc.pageW, doc.pageH);

  for (const obj of page.objects) {
    if (obj.kind === "shape") {
      ctx.save();
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      if (obj.rotation) {
        ctx.translate(cx, cy);
        ctx.rotate((obj.rotation * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      ctx.globalAlpha = obj.opacity;
      if (obj.shadow.enabled) {
        ctx.shadowColor = hexToRgba(obj.shadow.color, obj.shadow.opacity);
        ctx.shadowBlur = obj.shadow.blur;
        ctx.shadowOffsetX = obj.shadow.dx;
        ctx.shadowOffsetY = obj.shadow.dy;
      }
      shapePath(ctx, obj);
      if (obj.shape !== "line" && obj.fill.type !== "none") {
        ctx.fillStyle = gradientFor(ctx, obj.fill, obj.w, obj.h);
        ctx.fill();
      }
      ctx.shadowColor = "transparent";
      if (obj.stroke.enabled) {
        ctx.strokeStyle = obj.stroke.color;
        applyStroke(ctx, obj.stroke.width, obj.stroke.dash);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }

    if (obj.kind === "table") {
      drawTableObject(ctx, obj);
      continue;
    }

    if (obj.kind === "image") {
      const src = safeImageSrc(obj.src);
      if (!src) continue;
      try {
        const img = await loadImage(src);
        drawImageCover(ctx, img, obj);
      } catch {
        // skip broken image
      }
      continue;
    }

    ctx.save();
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    if (obj.rotation) {
      ctx.translate(cx, cy);
      ctx.rotate((obj.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    ctx.globalAlpha = obj.opacity;
    if (obj.shadow.enabled) {
      ctx.shadowColor = hexToRgba(obj.shadow.color, obj.shadow.opacity);
      ctx.shadowBlur = obj.shadow.blur;
      ctx.shadowOffsetX = obj.shadow.dx;
      ctx.shadowOffsetY = obj.shadow.dy;
    }
    if (obj.fill.type !== "none" || obj.stroke.enabled) {
      roundedRectPath(ctx, obj.x, obj.y, obj.w, obj.h, obj.radius);
      if (obj.fill.type !== "none") {
        ctx.fillStyle = gradientFor(ctx, obj.fill, obj.w, obj.h);
        ctx.fill();
      }
      if (obj.stroke.enabled) {
        ctx.strokeStyle = obj.stroke.color;
        applyStroke(ctx, obj.stroke.width, obj.stroke.dash);
        ctx.stroke();
      }
    }
    ctx.shadowColor = "transparent";
    // Text frames clip their content, exactly like the editor's overflow:hidden.
    roundedRectPath(ctx, obj.x, obj.y, obj.w, obj.h, obj.radius);
    ctx.clip();
    drawTextBlock(ctx, obj, exclusionsForText(page, obj));
    ctx.restore();
  }
  return canvas.toDataURL("image/png");
}
