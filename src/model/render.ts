import type { FillStyle, ShapeKind, ShadowStyle, StrokeStyle } from "./types";

export function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function fillCss(fill: FillStyle): string {
  if (fill.type === "none") return "transparent";
  if (fill.type === "gradient") {
    return `linear-gradient(${fill.angle}deg, ${fill.color}, ${fill.color2})`;
  }
  return fill.color;
}

export function strokeCss(stroke: StrokeStyle): string {
  if (!stroke.enabled || stroke.width <= 0) return "none";
  const style = stroke.dash === "dash" ? "dashed" : stroke.dash === "dot" ? "dotted" : stroke.dash === "dashdot" ? "dashed" : "solid";
  return `${stroke.width}px ${style} ${stroke.color}`;
}

export function shadowCss(shadow: ShadowStyle): string {
  if (!shadow.enabled) return "none";
  return `drop-shadow(${shadow.dx}px ${shadow.dy}px ${shadow.blur}px ${hexToRgba(shadow.color, shadow.opacity)})`;
}

export function boxShadowCss(shadow: ShadowStyle): string {
  if (!shadow.enabled) return "none";
  return `${shadow.dx}px ${shadow.dy}px ${shadow.blur}px ${hexToRgba(shadow.color, shadow.opacity)}`;
}

export function clipPathForShape(shape: ShapeKind): string | undefined {
  switch (shape) {
    case "triangle":
      return "polygon(50% 0%, 100% 100%, 0% 100%)";
    case "diamond":
      return "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)";
    case "hexagon":
      return "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)";
    case "star":
      return "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)";
    case "arrow":
      return "polygon(0% 34%, 60% 34%, 60% 6%, 100% 50%, 60% 94%, 60% 66%, 0% 66%)";
    default:
      return undefined;
  }
}

export function shapeRadius(shape: ShapeKind, w: number, h: number, radius: number): number {
  if (shape === "ellipse") return 9999;
  if (shape === "roundRect") return Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  if (shape === "rect") return Math.max(0, Math.min(radius, Math.min(w, h) / 2));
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
