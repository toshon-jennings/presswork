/**
 * Embeds the app's own font families in the PDF.
 *
 * A PDF can only carry the fonts it is given, so the families that ship with
 * Presswork travel with the export: Inter, Playfair Display, Source Serif 4,
 * Archivo Black and Space Mono, as the same static TrueType files the screen
 * uses. A family with no shipped file (Arial, Gill Sans MT, anything from a
 * Publisher document) still falls back to a base-14 face, and the caller can
 * say so.
 *
 * The files live in `public/fonts`, are fetched once per tab, and are fetched
 * from the app's own origin, so an export works offline once the app is open.
 *
 * A face is embedded only when the screen painted with it (`faceOnScreen`). The
 * PDF puts each word at the x the editor's own measurement gave it, so a face
 * the screen never loaded would be drawn at positions measured for a different
 * font, and two words can overlap. With no such proof the run goes to base-14
 * instead, whose advances jsPDF knows.
 */

import { faceOnScreen, type FaceStyle } from "../format/screenFonts";

export type EmbeddedStyle = FaceStyle;

export interface PdfFontFile {
  /** The family name a document uses, such as "Source Serif 4". */
  family: string;
  /** File under `public/fonts`. */
  file: string;
  style: EmbeddedStyle;
}

/** Every face the export can carry, one row per file. */
export const PDF_FONT_FILES: PdfFontFile[] = [
  { family: "Inter", file: "Inter-Regular.ttf", style: "normal" },
  { family: "Inter", file: "Inter-Bold.ttf", style: "bold" },
  { family: "Inter", file: "Inter-Italic.ttf", style: "italic" },
  { family: "Playfair Display", file: "PlayfairDisplay-Regular.ttf", style: "normal" },
  { family: "Playfair Display", file: "PlayfairDisplay-Bold.ttf", style: "bold" },
  { family: "Playfair Display", file: "PlayfairDisplay-Italic.ttf", style: "italic" },
  { family: "Source Serif 4", file: "SourceSerif4-Regular.ttf", style: "normal" },
  // The app asks the browser for weight 600 and jumps to 700, so 600 is bold here.
  { family: "Source Serif 4", file: "SourceSerif4-SemiBold.ttf", style: "bold" },
  { family: "Source Serif 4", file: "SourceSerif4-Italic.ttf", style: "italic" },
  { family: "Archivo Black", file: "ArchivoBlack-Regular.ttf", style: "normal" },
  { family: "Space Mono", file: "SpaceMono-Regular.ttf", style: "normal" },
  { family: "Space Mono", file: "SpaceMono-Bold.ttf", style: "bold" },
];

/** Which styles each embedded family ended up with, keyed by family name. */
export type EmbeddedFonts = Map<string, Set<EmbeddedStyle>>;

/** Returns the bytes of one file, or null when it cannot be read. */
export type FontFileLoader = (file: string) => Promise<Uint8Array | null>;

/**
 * A face whose bytes are already in memory, such as a licensed font file the
 * user loaded. Nothing is fetched for it: the bytes go straight into the PDF.
 */
export interface LocalFontSource {
  family: string;
  file: string;
  style: EmbeddedStyle;
  bytes: Uint8Array;
}

/** Decides whether the screen painted a face, so its file may be embedded. */
export type ScreenFaceLookup = (family: string, style: EmbeddedStyle) => Promise<boolean> | boolean;

/** The part of jsPDF this module needs, so a test can pass a plain object. */
export interface FontTarget {
  addFileToVFS(name: string, data: string): void;
  addFont(file: string, family: string, style: string): void;
}

const folder = "fonts/";
const cache = new Map<string, Uint8Array | null>();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Reads a font from the app's own files. A miss is null, never a throw. */
async function fromAppFiles(file: string): Promise<Uint8Array | null> {
  try {
    const base = typeof document === "undefined" ? undefined : document.baseURI;
    const response = await fetch(new URL(folder + file, base).href);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function loadOnce(file: string, load: FontFileLoader): Promise<Uint8Array | null> {
  if (cache.has(file)) return cache.get(file) ?? null;
  const bytes = await load(file);
  cache.set(file, bytes);
  return bytes;
}

/** Forgets the fetched files; the next export reads them again. */
export function clearFontCache(): void {
  cache.clear();
}

/**
 * Adds every face of `families` that ships with the app, and every loaded file
 * in `local`, to the PDF and returns which styles each family can now draw. A
 * family outside those two sets, a file that will not read, and a face the
 * screen did not paint are left out: the caller then uses a base-14 face, whose
 * widths jsPDF knows.
 */
export async function embedFonts(
  pdf: FontTarget,
  families: Iterable<string>,
  load: FontFileLoader = fromAppFiles,
  onScreen: ScreenFaceLookup = faceOnScreen,
  local: readonly LocalFontSource[] = [],
): Promise<EmbeddedFonts> {
  const wanted = new Set(families);
  const embedded: EmbeddedFonts = new Map();
  const taken = new Set<string>();
  // A loaded file comes first, so the user's own copy of a family wins over a
  // shipped one of the same name.
  const faces: Array<PdfFontFile & { bytes?: Uint8Array }> = [...local, ...PDF_FONT_FILES];
  for (const face of faces) {
    if (!wanted.has(face.family)) continue;
    const key = `${face.family.toLowerCase()}|${face.style}`;
    if (taken.has(key)) continue;
    // The screen's measurement is what the PDF's word positions come from, so
    // a face it did not paint with is not carried.
    let painted = false;
    try {
      painted = await onScreen(face.family, face.style);
    } catch {
      painted = false;
    }
    if (!painted) continue;
    const bytes = face.bytes?.length ? face.bytes : await loadOnce(face.file, load);
    if (!bytes?.length) continue;
    try {
      pdf.addFileToVFS(face.file, toBase64(bytes));
      pdf.addFont(face.file, face.family, face.style);
    } catch {
      // A file jsPDF cannot parse costs that face, not the export.
      continue;
    }
    taken.add(key);
    const styles = embedded.get(face.family) ?? new Set<EmbeddedStyle>();
    styles.add(face.style);
    embedded.set(face.family, styles);
  }
  return embedded;
}

/**
 * The face to draw a run with, or null when the family is not embedded. A style
 * the family does not ship falls back to the nearest one it has: bold italic
 * becomes bold, and an italic without an italic file stays upright so the
 * family and its line lengths stay right.
 */
export function resolveFace(
  embedded: EmbeddedFonts,
  family: string,
  style: string,
): { name: string; style: EmbeddedStyle } | null {
  const styles = embedded.get(family);
  if (!styles?.size) return null;
  const order: EmbeddedStyle[] =
    style === "bolditalic"
      ? ["bolditalic", "bold", "italic", "normal"]
      : style === "italic"
        ? ["italic", "normal"]
        : style === "bold"
          ? ["bold", "normal"]
          : ["normal"];
  for (const candidate of order) {
    if (styles.has(candidate)) return { name: family, style: candidate };
  }
  return null;
}
