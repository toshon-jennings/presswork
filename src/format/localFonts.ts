/**
 * Font files the user loads from their own machine.
 *
 * A `.pub` names fonts that are licensed and cannot be shipped with the app, so
 * the closest shipped family stands in for them. When the user owns the font
 * and has the file, they can load it here: the file is kept in memory as bytes,
 * added to `document.fonts` as a `FontFace` so the screen paints with it, and
 * handed to the PDF export so the file travels inside the PDF.
 *
 * The bytes never leave the tab. Nothing is uploaded, written to storage or
 * saved into the `.presswork` file: a new browser session has to load the file
 * again, which is what keeps a licence from being passed on with a document.
 */

import { forgetLocalFamilies, registerLocalFamily } from "../model/fonts";
import type { FaceStyle } from "./screenFonts";

/** One loaded face: the family it answers to, and the bytes the PDF carries. */
export interface LocalFontFace {
  family: string;
  style: FaceStyle;
  /** The name the user's file had, for a message and for jsPDF's file table. */
  file: string;
  bytes: Uint8Array;
}

const loaded: LocalFontFace[] = [];
const painted = new Map<string, FontFace>();

function faceKey(family: string, style: FaceStyle): string {
  return `${family.toLowerCase()}|${style}`;
}

function fontSet(): FontFaceSet | undefined {
  return typeof document === "undefined" ? undefined : document.fonts;
}

/** Every loaded face, in the order the user loaded them. */
export function localFonts(): readonly LocalFontFace[] {
  return loaded;
}

/** The family names the user has loaded, once each. */
export function localFontFamilies(): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const font of loaded) {
    const key = font.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(font.family);
  }
  return names;
}

/** Forgets every loaded file, and takes it off the screen. */
export function clearLocalFonts(): void {
  const set = fontSet();
  for (const face of painted.values()) {
    try {
      set?.delete(face);
    } catch {
      // A font set that refuses the delete is not worth a failure here.
    }
  }
  painted.clear();
  loaded.length = 0;
  forgetLocalFamilies();
}

function u16(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

type Outline = "truetype" | "opentype" | "collection" | "woff" | "unknown";

/** What the first four bytes say the file is. */
function outlineOf(bytes: Uint8Array): Outline {
  if (bytes.length < 12) return "unknown";
  const tag = u32(bytes, 0);
  // 0x00010000 and "true" are TrueType with glyf outlines, which jsPDF reads.
  if (tag === 0x00010000 || tag === 0x74727565) return "truetype";
  if (tag === 0x4f54544f) return "opentype";
  if (tag === 0x74746366) return "collection";
  if (tag === 0x774f4646 || tag === 0x774f4632) return "woff";
  return "unknown";
}

/** The `name` table's offset and its string storage, or null. */
function nameTable(bytes: Uint8Array): { at: number; strings: number } | null {
  const outline = outlineOf(bytes);
  if (outline !== "truetype" && outline !== "opentype") return null;
  const count = u16(bytes, 4);
  for (let index = 0; index < count; index++) {
    const record = 12 + index * 16;
    if (record + 16 > bytes.length) return null;
    if (u32(bytes, record) !== 0x6e616d65) continue;
    const at = u32(bytes, record + 8);
    const length = u32(bytes, record + 12);
    if (at + 6 > bytes.length || at + length > bytes.length) return null;
    return { at, strings: at + u16(bytes, at + 4) };
  }
  return null;
}

function utf16be(bytes: Uint8Array, at: number, length: number): string {
  let text = "";
  for (let i = 0; i + 1 < length; i += 2) {
    const code = (bytes[at + i] << 8) | bytes[at + i + 1];
    if (code) text += String.fromCharCode(code);
  }
  return text;
}

function latin1(bytes: Uint8Array, at: number, length: number): string {
  let text = "";
  for (let i = 0; i < length; i++) text += String.fromCharCode(bytes[at + i]);
  return text;
}

/** The name records, keeping the most portable copy of each name id. */
function readNames(bytes: Uint8Array): Map<number, string> {
  const names = new Map<number, string>();
  const scores = new Map<number, number>();
  const table = nameTable(bytes);
  if (!table) return names;
  const count = u16(bytes, table.at + 2);
  for (let index = 0; index < count; index++) {
    const record = table.at + 6 + index * 12;
    if (record + 12 > bytes.length) break;
    const platform = u16(bytes, record);
    const id = u16(bytes, record + 6);
    const length = u16(bytes, record + 8);
    const at = table.strings + u16(bytes, record + 10);
    if (!length || at + length > bytes.length) continue;
    // A Windows or Unicode record reads as UTF-16; a Mac one is one byte a letter.
    const score = platform === 3 || platform === 0 ? 2 : platform === 1 ? 1 : 0;
    if ((scores.get(id) ?? -1) >= score) continue;
    const text = score === 2 ? utf16be(bytes, at, length) : latin1(bytes, at, length);
    if (!text.trim()) continue;
    names.set(id, text);
    scores.set(id, score);
  }
  return names;
}

const BOLD_WORDS = /bold|black|heavy|demi|semibold|semi bold/i;
const ITALIC_WORDS = /italic|oblique/i;

/** The style a font's own subfamily name describes. */
function styleOfName(subfamily: string): FaceStyle {
  const bold = BOLD_WORDS.test(subfamily);
  const italic = ITALIC_WORDS.test(subfamily);
  if (bold && italic) return "bolditalic";
  if (bold) return "bold";
  if (italic) return "italic";
  return "normal";
}

/**
 * The family and style a font file names for itself. The typographic family
 * (name id 16) wins over the older family name (id 1), so a file of a larger
 * family answers to the name a document uses.
 */
export function describeFontBytes(bytes: Uint8Array): { family: string; style: FaceStyle } | null {
  const names = readNames(bytes);
  const family = (names.get(16) ?? names.get(1) ?? "").trim().replace(/^["']|["']$/g, "").trim();
  if (!family) return null;
  return { family, style: styleOfName(names.get(17) ?? names.get(2) ?? "") };
}

/** The CSS weight and slant a loaded face must answer for. */
function faceDescriptors(style: FaceStyle): FontFaceDescriptors {
  if (style === "bolditalic") return { weight: "700", style: "italic" };
  if (style === "bold") return { weight: "700", style: "normal" };
  if (style === "italic") return { weight: "400", style: "italic" };
  return { weight: "400", style: "normal" };
}

/**
 * Loads one file as `family` in `style`: the bytes are kept in memory and, in a
 * browser, a `FontFace` is added so the screen paints with the same file the
 * PDF will carry. A file that is not TrueType, or that the browser refuses,
 * throws with a sentence the user can read.
 */
export async function loadLocalFont(
  family: string,
  bytes: Uint8Array,
  style: FaceStyle = "normal",
  file = "",
): Promise<LocalFontFace> {
  const name = family.trim().replace(/^["']|["']$/g, "").trim();
  if (!name) throw new Error("That font file does not name a family. Load a TrueType file from the font's own folder.");
  const outline = outlineOf(bytes);
  if (outline !== "truetype") {
    // jsPDF can only write a TrueType font program, so say so before the
    // screen would paint a font the PDF could not carry.
    throw new Error(
      outline === "opentype"
        ? `${file || name} is OpenType with PostScript outlines. Only TrueType (.ttf) files can travel in a PDF.`
        : `${file || name} is not a TrueType (.ttf) font file.`,
    );
  }
  const set = fontSet();
  if (set && typeof FontFace === "function") {
    const face = new FontFace(name, bytes.slice().buffer as ArrayBuffer, faceDescriptors(style));
    set.add(face);
    try {
      await face.load();
    } catch {
      try {
        set.delete(face);
      } catch {
        // ignore
      }
      throw new Error(`${file || name} could not be read as a font file.`);
    }
    const previous = painted.get(faceKey(name, style));
    if (previous && previous !== face) {
      try {
        set.delete(previous);
      } catch {
        // ignore
      }
    }
    painted.set(faceKey(name, style), face);
  }
  const at = loaded.findIndex((entry) => faceKey(entry.family, entry.style) === faceKey(name, style));
  if (at >= 0) loaded.splice(at, 1);
  const entry: LocalFontFace = { family: name, style, file: file || `${name.replace(/\s+/g, "")}-${style}.ttf`, bytes };
  loaded.push(entry);
  // The mapping now sends this family to itself, on screen and in the PDF.
  registerLocalFamily(name);
  return entry;
}

/** Loads a file the user picked, taking the family and style from the file. */
export async function loadLocalFontFile(file: File): Promise<LocalFontFace> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const described = describeFontBytes(bytes);
  const bare = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  const family = described?.family ?? (bare || "Loaded font");
  return loadLocalFont(family, bytes, described?.style ?? "normal", file.name);
}
