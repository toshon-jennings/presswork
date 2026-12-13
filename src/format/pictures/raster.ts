/**
 * The smallest amount of drawing a picture needs: a buffer of pixels and the
 * four fills a metafile uses. It runs anywhere, so a vector picture can be
 * turned into pixels without a canvas.
 */

export type Color = [number, number, number, number];

export class Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.data = new Uint8ClampedArray(this.width * this.height * 4);
  }

  /** Source-over one pixel, clipped to the picture. */
  blend(x: number, y: number, color: Color): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const at = (y * this.width + x) * 4;
    const alpha = color[3] / 255;
    if (alpha >= 1) {
      this.data[at] = color[0];
      this.data[at + 1] = color[1];
      this.data[at + 2] = color[2];
      this.data[at + 3] = 255;
      return;
    }
    if (alpha <= 0) return;
    const under = this.data[at + 3] / 255;
    const outAlpha = alpha + under * (1 - alpha);
    this.data[at] = (color[0] * alpha + this.data[at] * under * (1 - alpha)) / outAlpha;
    this.data[at + 1] = (color[1] * alpha + this.data[at + 1] * under * (1 - alpha)) / outAlpha;
    this.data[at + 2] = (color[2] * alpha + this.data[at + 2] * under * (1 - alpha)) / outAlpha;
    this.data[at + 3] = outAlpha * 255;
  }

  /**
   * Fills a closed path given as flat x,y pairs. `nonzero` is Windows' default
   * for a metafile; `evenodd` is the alternate fill mode.
   */
  fillPolygon(points: number[], color: Color, rule: "nonzero" | "evenodd" = "nonzero"): void {
    const count = points.length >> 1;
    if (count < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const y = points[i * 2 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const top = Math.max(0, Math.floor(minY));
    const bottom = Math.min(this.height - 1, Math.ceil(maxY));
    const crossings: { x: number; direction: number }[] = [];
    for (let y = top; y <= bottom; y++) {
      const scanY = y + 0.5;
      crossings.length = 0;
      for (let i = 0; i < count; i++) {
        const x0 = points[i * 2];
        const y0 = points[i * 2 + 1];
        const j = (i + 1) % count;
        const x1 = points[j * 2];
        const y1 = points[j * 2 + 1];
        if (y0 === y1) continue;
        if (scanY < Math.min(y0, y1) || scanY >= Math.max(y0, y1)) continue;
        const t = (scanY - y0) / (y1 - y0);
        crossings.push({ x: x0 + (x1 - x0) * t, direction: y1 > y0 ? 1 : -1 });
      }
      if (!crossings.length) continue;
      crossings.sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let i = 0; i < crossings.length - 1; i++) {
        winding += crossings[i].direction;
        const inside = rule === "evenodd" ? i % 2 === 0 : winding !== 0;
        if (!inside) continue;
        const from = Math.max(0, Math.ceil(crossings[i].x - 0.5));
        const to = Math.min(this.width - 1, Math.floor(crossings[i + 1].x - 0.5));
        for (let x = from; x <= to; x++) this.blend(x, y, color);
      }
    }
  }

  fillRect(x0: number, y0: number, x1: number, y1: number, color: Color): void {
    const left = Math.max(0, Math.ceil(Math.min(x0, x1) - 0.5));
    const right = Math.min(this.width - 1, Math.floor(Math.max(x0, x1) - 0.5));
    const top = Math.max(0, Math.ceil(Math.min(y0, y1) - 0.5));
    const bottom = Math.min(this.height - 1, Math.floor(Math.max(y0, y1) - 0.5));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) this.blend(x, y, color);
    }
  }

  fillEllipse(x0: number, y0: number, x1: number, y1: number, color: Color): void {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const rx = Math.abs(x1 - x0) / 2;
    const ry = Math.abs(y1 - y0) / 2;
    if (rx < 0.4 || ry < 0.4) {
      this.fillRect(x0, y0, x1, y1, color);
      return;
    }
    this.fillPolygon(ellipsePath(cx, cy, rx, ry), color);
  }

  fillRoundRect(x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, color: Color): void {
    const left = Math.min(x0, x1);
    const right = Math.max(x0, x1);
    const top = Math.min(y0, y1);
    const bottom = Math.max(y0, y1);
    const radiusX = Math.min(Math.abs(rx), (right - left) / 2);
    const radiusY = Math.min(Math.abs(ry), (bottom - top) / 2);
    if (radiusX < 0.5 || radiusY < 0.5) {
      this.fillRect(left, top, right, bottom, color);
      return;
    }
    const points: number[] = [];
    const corner = (cx: number, cy: number, from: number, to: number) => {
      const steps = 8;
      for (let step = 0; step <= steps; step++) {
        const angle = from + ((to - from) * step) / steps;
        points.push(cx + Math.cos(angle) * radiusX, cy + Math.sin(angle) * radiusY);
      }
    };
    corner(right - radiusX, top + radiusY, -Math.PI / 2, 0);
    corner(right - radiusX, bottom - radiusY, 0, Math.PI / 2);
    corner(left + radiusX, bottom - radiusY, Math.PI / 2, Math.PI);
    corner(left + radiusX, top + radiusY, Math.PI, (3 * Math.PI) / 2);
    this.fillPolygon(points, color);
  }

  /** Draws a line of `width` pixels through the points. */
  strokePolyline(points: number[], color: Color, width: number, closed = false): void {
    const count = points.length >> 1;
    if (count < 2) return;
    const half = Math.max(0.35, width / 2);
    const segment = (x0: number, y0: number, x1: number, y1: number) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const length = Math.hypot(dx, dy);
      if (length < 1e-6) {
        this.fillRect(x0 - half, y0 - half, x0 + half, y0 + half, color);
        return;
      }
      const nx = (-dy / length) * half;
      const ny = (dx / length) * half;
      this.fillPolygon(
        [x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny],
        color,
      );
    };
    for (let i = 0; i < count - 1; i++) {
      segment(points[i * 2], points[i * 2 + 1], points[i * 2 + 2], points[i * 2 + 3]);
    }
    if (closed) segment(points[(count - 1) * 2], points[(count - 1) * 2 + 1], points[0], points[1]);
    // Square joins keep the corners of thin strokes from opening up.
    for (let i = 0; i < count; i++) {
      const x = points[i * 2];
      const y = points[i * 2 + 1];
      this.fillRect(x - half, y - half, x + half, y + half, color);
    }
  }

  /** Averages blocks of pixels down by an integer factor, for smooth edges. */
  resample(factor: number): Raster {
    if (factor <= 1) return this;
    const width = Math.max(1, Math.floor(this.width / factor));
    const height = Math.max(1, Math.floor(this.height / factor));
    const out = new Raster(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let dy = 0; dy < factor; dy++) {
          const row = Math.min(this.height - 1, y * factor + dy);
          for (let dx = 0; dx < factor; dx++) {
            const column = Math.min(this.width - 1, x * factor + dx);
            const at = (row * this.width + column) * 4;
            const alpha = this.data[at + 3] / 255;
            r += this.data[at] * alpha;
            g += this.data[at + 1] * alpha;
            b += this.data[at + 2] * alpha;
            a += alpha;
          }
        }
        const at = (y * width + x) * 4;
        if (a > 0) {
          out.data[at] = r / a;
          out.data[at + 1] = g / a;
          out.data[at + 2] = b / a;
        }
        out.data[at + 3] = (a / (factor * factor)) * 255;
      }
    }
    return out;
  }
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): number[] {
  // Enough points that a circle of a few hundred pixels reads as round.
  const steps = Math.max(16, Math.min(128, Math.ceil((rx + ry) / 2)));
  const points: number[] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    points.push(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry);
  }
  return points;
}
