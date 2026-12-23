import type { FillStyle, ShapeKind, ShadowStyle, StrokeStyle } from "./types";

export function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const COLOR_PATTERN = /^#[0-9a-f]{3}(?:[0-9a-f]{3}(?:[0-9a-f]{2})?)?$/i;

/** Only hex colours are accepted; anything else becomes the fallback value. */
export function safeColor(value: unknown, fallback = "#000000"): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return COLOR_PATTERN.test(trimmed) ? trimmed : fallback;
}

export function fillCss(fill: FillStyle): string {
  if (fill.type === "none") return "transparent";
  if (fill.type === "gradient") {
    return `linear-gradient(${fill.angle}deg, ${safeColor(fill.color, "#000000")}, ${safeColor(fill.color2, "#000000")})`;
  }
  return safeColor(fill.color, "transparent");
}

/** Dash lengths in document units, shared by the canvas, PNG and PDF. */
export const STROKE_DASH: Record<StrokeStyle["dash"], number[]> = {
  solid: [],
  dash: [6, 4],
  dot: [1.5, 3],
  dashdot: [6, 3, 1.5, 3],
};

export function strokeCss(stroke: StrokeStyle): string {
  if (!stroke.enabled || stroke.width <= 0) return "none";
  const style = stroke.dash === "dash" ? "dashed" : stroke.dash === "dot" ? "dotted" : stroke.dash === "dashdot" ? "dashed" : "solid";
  return `${stroke.width}px ${style} ${safeColor(stroke.color, "#000000")}`;
}

export function shadowCss(shadow: ShadowStyle): string {
  if (!shadow.enabled) return "none";
  return `drop-shadow(${shadow.dx}px ${shadow.dy}px ${shadow.blur}px ${hexToRgba(shadow.color, shadow.opacity)})`;
}

export function boxShadowCss(shadow: ShadowStyle): string {
  if (!shadow.enabled) return "none";
  return `${shadow.dx}px ${shadow.dy}px ${shadow.blur}px ${hexToRgba(shadow.color, shadow.opacity)}`;
}

/** Outline corners of the straight-edged shapes, as percentages of the box. */
export const SHAPE_POINTS: Partial<Record<ShapeKind, Array<[number, number]>>> = {
  triangle: [[50, 0], [100, 100], [0, 100]],
  diamond: [[50, 0], [100, 50], [50, 100], [0, 50]],
  hexagon: [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]],
  star: [[50, 0], [61, 35], [98, 35], [68, 57], [79, 91], [50, 70], [21, 91], [32, 57], [2, 35], [39, 35]],
  arrow: [[0, 34], [60, 34], [60, 6], [100, 50], [60, 94], [60, 66], [0, 66]],
};

export function clipPathForShape(shape: ShapeKind): string | undefined {
  const points = SHAPE_POINTS[shape];
  return points && `polygon(${points.map(([x, y]) => `${x}% ${y}%`).join(", ")})`;
}

export function shapeRadius(shape: ShapeKind, w: number, h: number, radius: number): number {
  if (shape === "rect" || shape === "roundRect") return Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  return 0;
}

export function gradientCssForPdf(fill: FillStyle): { from: [number, number, number]; to: [number, number, number]; angle: number } {
  const parse = (hex: string): [number, number, number] => {
    const v = hex.replace("#", "");
    const full = v.length === 3 ? v.split("").map((c) => c + c).join("") : v;
    return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0];
  };
  return { from: parse(fill.color), to: parse(fill.color2), angle: fill.angle };
}
