/**
 * What the screen actually painted with.
 *
 * The editor lays text out with the canvas, and the PDF places each word at the
 * x that layout gave it. The two only agree when the screen drew the same face
 * the PDF carries. So before a face is embedded, ask the screen whether it has
 * it: the webfont files come from a stylesheet, and a slow, blocked or offline
 * fetch leaves the browser on the stack's fallback, which measures wider or
 * narrower than the embedded face and lets two words overlap.
 *
 * Two questions, because either one alone can lie:
 *
 * - The canvas probe. `document.fonts.check` reports an unknown family as
 *   available, so the family is measured against every generic fallback: a real
 *   family changes the width, a missing one matches the fallback it fell to.
 * - The font set. A family installed on this machine also passes the probe, but
 *   the screen then draws the installed copy, not the file in `public/fonts`.
 *   So the family must also be declared in `document.fonts` and loaded for the
 *   style asked for.
 */

/** The four styles the PDF carries, mirroring `EmbeddedStyle` in `pdfFonts`. */
export type FaceStyle = "normal" | "bold" | "italic" | "bolditalic";

const PROBE_TEXT = "mmmmmmmmmmlliWwQ";
const PROBE_SIZE = 72;
const GENERIC_FALLBACKS = ["monospace", "serif", "sans-serif"];

let scratch: CanvasRenderingContext2D | null | undefined;

/** A canvas of this module's own, so a probe never disturbs a caller's state. */
function probeContext(): CanvasRenderingContext2D | null {
  if (scratch !== undefined) return scratch;
  try {
    if (typeof document !== "undefined") {
      scratch = document.createElement("canvas").getContext("2d");
      return scratch;
    }
    if (typeof OffscreenCanvas !== "undefined") {
      scratch = new OffscreenCanvas(1, 1).getContext("2d") as unknown as CanvasRenderingContext2D | null;
      return scratch;
    }
  } catch {
    // A canvas that cannot be made is the same answer as one that measures the
    // same everywhere: no proof the family is painted.
  }
  scratch = null;
  return scratch;
}

/** True when the canvas width changes for this family against every fallback. */
export function familyOnScreen(family: string): boolean {
  const ctx = probeContext();
  if (!ctx) return false;
  const name = family.replace(/"/g, "");
  for (const fallback of GENERIC_FALLBACKS) {
    ctx.font = `${PROBE_SIZE}px ${fallback}`;
    const base = ctx.measureText(PROBE_TEXT).width;
    ctx.font = `${PROBE_SIZE}px "${name}", ${fallback}`;
    if (Math.abs(ctx.measureText(PROBE_TEXT).width - base) > 0.5) return true;
  }
  return false;
}

/** The CSS weight and slant a style asks for. */
function fontSpec(style: FaceStyle): string {
  if (style === "bolditalic") return "italic 700";
  if (style === "bold") return "700";
  if (style === "italic") return "italic 400";
  return "400";
}

/**
 * True when the screen really drew `family` in `style` from a font file the
 * browser loaded, which is the only case where embedding that file keeps the
 * PDF's word positions true. With no document, nothing was painted, so the
 * answer is false.
 */
export async function faceOnScreen(family: string, style: FaceStyle): Promise<boolean> {
  const set = typeof document === "undefined" ? undefined : document.fonts;
  if (!set) return false;
  const spec = `${fontSpec(style)} 12px "${family.replace(/"/g, "")}"`;
  let painted = false;
  try {
    if (typeof set.load === "function") {
      const faces = await set.load(spec);
      painted = faces.some((face) => face.status === "loaded");
    } else {
      // An old browser with only `check` cannot prove the file is loaded, but a
      // false there costs an embedded face, not a wrong line.
      painted = typeof set.check === "function" ? set.check(spec) : false;
    }
  } catch {
    return false;
  }
  if (!painted) return false;
  // Only now is the face available to the canvas. Asking before the load was
  // asked falls back to the generic, which would refuse a face the screen is
  // about to paint with.
  return familyOnScreen(family);
}
