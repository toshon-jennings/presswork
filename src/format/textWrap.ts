/**
 * Geometry for Publisher-style text wrap: objects that text flows around,
 * their inflated rectangles, and the free horizontal intervals on each line.
 */
import type { Page, SceneObject, TextObject, WrapMode, WrapSides } from "../model/types";

export interface WrapExclusion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sides: WrapSides;
  mode: WrapMode;
}

export interface HorizontalInterval {
  x0: number;
  x1: number;
}

/** Axis-aligned bounds of an object, including a rotation about its centre. */
export function objectBounds(obj: SceneObject): { x0: number; y0: number; x1: number; y1: number } {
  const { x, y, w, h, rotation } = obj;
  if (!rotation) return { x0: x, y0: y, x1: x + w, y1: y + h };
  const rad = (rotation * Math.PI) / 180;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [px, py] of [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ] as const) {
    const rx = cx + (px - cx) * cos - (py - cy) * sin;
    const ry = cy + (px - cx) * sin + (py - cy) * cos;
    if (rx < x0) x0 = rx;
    if (ry < y0) y0 = ry;
    if (rx > x1) x1 = rx;
    if (ry > y1) y1 = ry;
  }
  return { x0, y0, x1, y1 };
}

/**
 * The objects a text frame flows around, in page coordinates with each
 * object's wrap distances added. Imported frames carry the exact references
 * from the file; authored frames use objects in front of them in stacking
 * order whose wrap mode is square.
 */
export function exclusionsForText(page: Page, obj: TextObject): WrapExclusion[] {
  if (obj.wrapAround === false) return [];
  const index = page.objects.findIndex((o) => o.id === obj.id);
  let candidates: SceneObject[];
  if (Array.isArray(obj.wrapIds)) {
    const wanted = new Set(obj.wrapIds);
    candidates = page.objects.filter((o) => o.id !== obj.id && wanted.has(o.id));
  } else {
    candidates = index >= 0 ? page.objects.slice(index + 1) : page.objects.filter((o) => o.id !== obj.id);
  }
  const out: WrapExclusion[] = [];
  for (const other of candidates) {
    if (other.id === obj.id || !other.wrap || other.wrap.mode === "none") continue;
    const b = objectBounds(other);
    const left = Math.max(0, other.wrap.left || 0);
    const top = Math.max(0, other.wrap.top || 0);
    const right = Math.max(0, other.wrap.right || 0);
    const bottom = Math.max(0, other.wrap.bottom || 0);
    out.push({
      x0: b.x0 - left,
      y0: b.y0 - top,
      x1: b.x1 + right,
      y1: b.y1 + bottom,
      sides: other.wrap.sides ?? "both",
      mode: other.wrap.mode,
    });
  }
  return out;
}

function subtractInterval(
  intervals: HorizontalInterval[],
  cut0: number,
  cut1: number,
): HorizontalInterval[] {
  const out: HorizontalInterval[] = [];
  for (const interval of intervals) {
    if (cut1 <= interval.x0 || cut0 >= interval.x1) {
      out.push(interval);
      continue;
    }
    if (cut0 > interval.x0) out.push({ x0: interval.x0, x1: cut0 });
    if (cut1 < interval.x1) out.push({ x0: cut1, x1: interval.x1 });
  }
  return out;
}

/**
 * Free horizontal intervals inside one column for a line occupying
 * [yTop, yBottom). Each intersecting obstacle is inflated already. The side
 * rule follows Publisher's qualified rectangular behaviour: Left, Right and
 * Larger pick one side (left wins a Larger tie); Both returns every free
 * interval in order.
 */
export function freeIntervalsForBand(
  columnX0: number,
  columnX1: number,
  yTop: number,
  yBottom: number,
  exclusions: WrapExclusion[],
): HorizontalInterval[] {
  if (columnX1 <= columnX0) return [];
  const hits = exclusions.filter(
    (e) =>
      e.y0 < yBottom - 0.001 &&
      e.y1 > yTop + 0.001 &&
      e.x1 > columnX0 + 0.001 &&
      e.x0 < columnX1 - 0.001,
  );
  if (!hits.length) return [{ x0: columnX0, x1: columnX1 }];
  // Top and bottom wrap never puts text beside the object: skip the band.
  if (hits.some((e) => e.mode === "topBottom")) return [];

  const sameSide = hits.every((e) => e.sides === hits[0].sides);
  const sides: WrapSides = sameSide ? hits[0].sides : "both";
  // Obstacles that sit entirely before or after the column do not cut it.
  if (sides === "left" || sides === "right" || sides === "largest") {
    const minLeft = Math.min(...hits.map((e) => e.x0));
    const maxRight = Math.max(...hits.map((e) => e.x1));
    const leftWidth = Math.max(0, Math.min(columnX1, minLeft) - columnX0);
    const rightWidth = Math.max(0, columnX1 - Math.max(columnX0, maxRight));
    if (sides === "left") {
      return leftWidth > 0.01 ? [{ x0: columnX0, x1: Math.min(columnX1, minLeft) }] : [];
    }
    if (sides === "right") {
      return rightWidth > 0.01 ? [{ x0: Math.max(columnX0, maxRight), x1: columnX1 }] : [];
    }
    if (leftWidth <= 0.01 && rightWidth <= 0.01) return [];
    if (leftWidth >= rightWidth) return [{ x0: columnX0, x1: Math.min(columnX1, minLeft) }];
    return [{ x0: Math.max(columnX0, maxRight), x1: columnX1 }];
  }

  // Both sides: subtract every obstacle that overlaps the column.
  let intervals: HorizontalInterval[] = [{ x0: columnX0, x1: columnX1 }];
  for (const hit of hits) {
    intervals = subtractInterval(intervals, Math.max(columnX0, hit.x0), Math.min(columnX1, hit.x1));
    if (!intervals.length) break;
  }
  return intervals.filter((i) => i.x1 - i.x0 > 0.01);
}

/**
 * The next y coordinate below the obstacles that block the whole column at
 * [yTop, yBottom). Used to skip over an exclusion that leaves no room.
 */
export function nextFreeBand(
  columnX0: number,
  columnX1: number,
  yTop: number,
  yBottom: number,
  exclusions: WrapExclusion[],
): number | null {
  const hits = exclusions.filter(
    (e) =>
      e.y0 < yBottom - 0.001 &&
      e.y1 > yTop + 0.001 &&
      e.x1 > columnX0 + 0.001 &&
      e.x0 < columnX1 - 0.001,
  );
  if (!hits.length) return null;
  const bottoms = hits.map((e) => e.y1).filter((v) => v > yTop + 0.01);
  return bottoms.length ? Math.min(...bottoms) : null;
}
