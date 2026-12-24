/** Four-colour separation for Press Check: pixel maths only, no DOM. */

export type Ink = "c" | "m" | "y" | "k";

export interface Offset {
  x: number;
  y: number;
}

/** Printing order. Black is the key plate: it stays put and the rest are moved to meet it. */
export const INKS: { ink: Ink; name: string; angle: number }[] = [
  { ink: "y", name: "Yellow", angle: 0 },
  { ink: "m", name: "Magenta", angle: 75 },
  { ink: "c", name: "Cyan", angle: 15 },
  { ink: "k", name: "Black", angle: 45 },
];

/** The RGB channel each ink holds back; black holds back all three. */
const CHANNELS: Record<Ink, number[]> = { c: [0], m: [1], y: [2], k: [0, 1, 2] };

/** Plates move in quarter points, so a perfect register can be reached. */
export const NUDGE = 0.25;
export const snap = (value: number) => Math.round(value / NUDGE) * NUDGE;

/** Ink coverage per pixel, 0 to 255, for each plate. */
export type Coverage = Record<Ink, Uint8ClampedArray>;

export function separate(rgba: Uint8ClampedArray): Coverage {
  const size = rgba.length / 4;
  const plates: Coverage = {
    c: new Uint8ClampedArray(size),
    m: new Uint8ClampedArray(size),
    y: new Uint8ClampedArray(size),
    k: new Uint8ClampedArray(size),
  };
  for (let i = 0; i < size; i += 1) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const light = Math.max(r, g, b);
    plates.k[i] = 255 - light;
    if (!light) continue;
    plates.c[i] = 255 - (r / light) * 255;
    plates.m[i] = 255 - (g / light) * 255;
    plates.y[i] = 255 - (b / light) * 255;
  }
  return plates;
}

/** One plate as opaque pixels. Multiplying all four gives the page back. */
export function inkPixels(ink: Ink, coverage: Uint8ClampedArray, out: Uint8ClampedArray): void {
  out.fill(255);
  for (const channel of CHANNELS[ink]) {
    for (let i = 0; i < coverage.length; i += 1) out[i * 4 + channel] = 255 - coverage[i];
  }
}

interface LoupeView {
  /** Plate size in pixels, and plate pixels per point. */
  width: number;
  height: number;
  density: number;
  /** Centre of the view in points, and output pixels per point. */
  at: Offset;
  zoom: number;
  /** Output width and height in pixels. */
  size: number;
}

/** Halftone cell size in points. */
const CELL = 1.25;

/** Draws the sheet as a loupe shows it: four dot screens, each at its own angle. */
export function drawLoupe(plates: Coverage, offsets: Record<Ink, Offset>, view: LoupeView, out: Uint8ClampedArray): void {
  const { width, height, density, at, zoom, size } = view;
  const softness = (CELL * zoom) / 5;
  out.fill(255);
  for (const { ink, angle } of INKS) {
    const plate = plates[ink];
    const channels = CHANNELS[ink];
    const turn = (Math.PI * 2) / CELL;
    const cos = Math.cos((angle * Math.PI) / 180) * turn;
    const sin = Math.sin((angle * Math.PI) / 180) * turn;
    for (let py = 0; py < size; py += 1) {
      const y = at.y + (py - size / 2) / zoom - offsets[ink].y;
      const sy = y * density - 0.5;
      const y0 = Math.floor(sy);
      if (y0 < 0 || y0 >= height - 1) continue;
      const fy = sy - y0;
      for (let px = 0; px < size; px += 1) {
        const x = at.x + (px - size / 2) / zoom - offsets[ink].x;
        const sx = x * density - 0.5;
        const x0 = Math.floor(sx);
        if (x0 < 0 || x0 >= width - 1) continue;
        const fx = sx - x0;
        const i = y0 * width + x0;
        const top = plate[i] + (plate[i + 1] - plate[i]) * fx;
        const bottom = plate[i + width] + (plate[i + width + 1] - plate[i + width]) * fx;
        const tone = (top + (bottom - top) * fy) / 255;
        if (tone < 0.01) continue;
        const screen = 0.5 + (Math.cos(x * cos + y * sin) + Math.cos(y * cos - x * sin)) / 4;
        const dot = tone > 0.98 ? 1 : Math.min(1, Math.max(0, (tone - screen) * softness + 0.5));
        const o = (py * size + px) * 4;
        for (const channel of channels) out[o + channel] *= 1 - dot;
      }
    }
  }
}

export function verdict(offsets: Record<Ink, Offset>): { title: string; detail: string } {
  let worst = { name: "", out: 0 };
  for (const { ink, name } of INKS) {
    const out = Math.hypot(offsets[ink].x - offsets.k.x, offsets[ink].y - offsets.k.y);
    if (out > worst.out) worst = { name, out };
  }
  if (!worst.out) return { title: "Perfect register", detail: "All four plates line up exactly. Nobody will ever know how hard that was." };
  const distance = `${worst.name} is ${worst.out < 0.1 ? "0.1" : worst.out.toFixed(1)} pt out.`;
  if (worst.out <= 0.6) return { title: "Good to print", detail: `${distance} You would need a loupe to see it, and you have the loupe.` };
  if (worst.out <= 2) return { title: "Close enough", detail: `${distance} Fine for a flyer. Not for a wedding.` };
  if (worst.out <= 5) return { title: "It has character", detail: `${distance} Tell the client it was a design choice.` };
  return { title: "Printed anyway", detail: `${distance} Readers may need the glasses with one red lens.` };
}
