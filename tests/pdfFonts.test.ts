/**
 * Font embedding for the PDF export.
 *
 * jsPDF runs without a DOM for this much, so a real PDF is built here and its
 * bytes are read back: an embedded TrueType face shows up as a FontFile2
 * stream, which is the difference between "the PDF carries Inter" and "the PDF
 * says Helvetica".
 */
import { describe, expect, test } from "bun:test";
import { jsPDF } from "jspdf";
import {
  PDF_FONT_FILES,
  clearFontCache,
  embedFonts,
  resolveFace,
  type FontFileLoader,
  type ScreenFaceLookup,
} from "../src/export/pdfFonts";
import { faceOnScreen, familyOnScreen } from "../src/format/screenFonts";
import { closestFamily } from "../src/model/fonts";

/** Reads a shipped font the way the browser would, from public/fonts. */
const fromRepo: FontFileLoader = async (file) => {
  const handle = Bun.file(`public/fonts/${file}`);
  if (!(await handle.exists())) return null;
  return new Uint8Array(await handle.arrayBuffer());
};

const nullLoader: FontFileLoader = async () => null;

/** Stands in for a screen that painted every face, as the real app does. */
const screenAll: ScreenFaceLookup = () => true;

/** Stands in for a screen that painted nothing, as with a failed webfont. */
const screenNone: ScreenFaceLookup = () => false;

function pdfBytes(pdf: jsPDF): string {
  return new TextDecoder("latin1").decode(new Uint8Array(pdf.output("arraybuffer") as ArrayBuffer));
}

describe("PDF fonts", () => {
  test("the app's families are embedded, not substituted", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    const embedded = await embedFonts(pdf, ["Inter", "Playfair Display"], fromRepo, screenAll);

    expect([...embedded.keys()].sort()).toEqual(["Inter", "Playfair Display"]);
    expect([...(embedded.get("Inter") ?? [])].sort()).toEqual(["bold", "italic", "normal"]);

    const face = resolveFace(embedded, "Inter", "bold");
    expect(face).toEqual({ name: "Inter", style: "bold" });
    pdf.setFont(face!.name, face!.style);
    pdf.setFontSize(24);
    pdf.text("Living and Learning", 72, 120);

    const bytes = pdfBytes(pdf);
    // The font program travels in the file, and its name is on the font object.
    // jsPDF always lists the base-14 faces it knows, used or not, so the proof
    // is a TrueType font object with an embedded program, not the absence of
    // Helvetica.
    // jsPDF writes a custom face as a composite font whose descriptor names it.
    expect(bytes).toContain("/FontDescriptor");
    expect(bytes).toContain("/FontName /Inter");
    expect(bytes).toContain("/FontFile2");
  });

  test("a family the app does not ship is embedded as the closest family it does", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    // "Gill Sans MT" has no file here, so the import report says Inter is used.
    const embedded = await embedFonts(pdf, [closestFamily("Gill Sans MT")], fromRepo, screenAll);

    expect([...embedded.keys()]).toEqual(["Inter"]);
    const face = resolveFace(embedded, closestFamily("Gill Sans MT"), "bold");
    expect(face).toEqual({ name: "Inter", style: "bold" });
    pdf.setFont(face!.name, face!.style);
    pdf.text("Gill Sans MT", 72, 120);
    // The stand-in travels in the file, so the text is not Helvetica at all.
    expect(pdfBytes(pdf)).toContain("/FontName /Inter");
  });

  test("a family with no shipped file is left to the base-14 faces", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    const embedded = await embedFonts(
      pdf,
      ["Arial", "Gill Sans MT", "Times New Roman"],
      fromRepo,
      screenAll,
    );

    expect(embedded.size).toBe(0);
    expect(resolveFace(embedded, "Arial", "normal")).toBeNull();
    pdf.setFont("helvetica", "normal");
    pdf.text("Substituted", 72, 120);
    expect(pdfBytes(pdf)).not.toContain("/FontFile2");
  });

  test("a file that will not read costs that face, not the export", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    const embedded = await embedFonts(pdf, ["Space Mono"], nullLoader, screenAll);
    expect(embedded.size).toBe(0);

    clearFontCache();
    const partial = await embedFonts(
      pdf,
      ["Space Mono"],
      async (file) => (file === "SpaceMono-Bold.ttf" ? fromRepo(file) : null),
      screenAll,
    );
    // Only the bold file was available, so bold text keeps the family and a
    // normal run falls back to a base-14 face rather than print bold text.
    expect([...(partial.get("Space Mono") ?? [])]).toEqual(["bold"]);
    expect(resolveFace(partial, "Space Mono", "bold")).toEqual({ name: "Space Mono", style: "bold" });
    expect(resolveFace(partial, "Space Mono", "normal")).toBeNull();
  });

  test("a style the family does not ship falls back to the nearest one it has", () => {
    const withBold = new Map([["Space Mono", new Set(["normal", "bold"] as const)]]);
    const italics = new Map([["Inter", new Set(["normal", "bold", "italic"] as const)]]);
    expect(resolveFace(withBold, "Space Mono", "bolditalic")?.style).toBe("bold");
    expect(resolveFace(italics, "Inter", "bolditalic")?.style).toBe("bold");
    expect(resolveFace(italics, "Inter", "italic")?.style).toBe("italic");
    // A family whose only file is upright stays upright rather than change family.
    expect(resolveFace(new Map([["Archivo Black", new Set(["normal"] as const)]]), "Archivo Black", "italic")).toEqual({
      name: "Archivo Black",
      style: "normal",
    });
    expect(resolveFace(new Map(), "Inter", "normal")).toBeNull();
  });

  test("a face the screen did not paint is not embedded", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    // The webfont stylesheet failed for the bold weight only.
    const asked: Array<[string, string]> = [];
    const lookup: ScreenFaceLookup = (family, style) => {
      asked.push([family, style]);
      return !(family === "Inter" && style === "bold");
    };
    const embedded = await embedFonts(pdf, ["Inter"], fromRepo, lookup);

    expect([...(embedded.get("Inter") ?? [])].sort()).toEqual(["italic", "normal"]);
    // The bold file is never carried, so bold text keeps the family on the face
    // it does have rather than drawing a file the screen never measured with.
    expect(resolveFace(embedded, "Inter", "bold")).toEqual({ name: "Inter", style: "normal" });
    expect(asked).toContainEqual(["Inter", "bold"]);

    // A family with no painted face at all drops to base-14, as it must.
    const none = await embedFonts(new jsPDF({ unit: "pt", format: [595, 842] }), ["Inter"], fromRepo, screenNone);
    expect(resolveFace(none, "Inter", "bold")).toBeNull();
  });

  test("a screen that painted nothing embeds nothing", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    const embedded = await embedFonts(pdf, ["Inter", "Source Serif 4"], fromRepo, screenNone);

    expect(embedded.size).toBe(0);
    expect(resolveFace(embedded, "Source Serif 4", "normal")).toBeNull();
    pdf.setFont("times", "normal");
    pdf.text("No proof on screen", 72, 120);
    expect(pdfBytes(pdf)).not.toContain("/FontFile2");
  });

  test("a lookup that throws costs the face, not the export", async () => {
    clearFontCache();
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    const embedded = await embedFonts(pdf, ["Space Mono"], fromRepo, () => {
      throw new Error("no font set");
    });
    expect(embedded.size).toBe(0);
  });

  test("with no document there is no screen to take the face from", async () => {
    // `bun test` has no DOM: nothing was painted, so nothing is proven.
    expect(familyOnScreen("Inter")).toBe(false);
    expect(await faceOnScreen("Inter", "normal")).toBe(false);
  });

  test("every shipped file is there and is a TrueType font", async () => {
    for (const face of PDF_FONT_FILES) {
      const bytes = await fromRepo(face.file);
      expect(bytes).not.toBeNull();
      // 0x00010000 or "true" marks a TrueType outline font.
      const tag = String.fromCharCode(...(bytes ?? new Uint8Array(4)).subarray(0, 4));
      expect(["true", "\u0000\u0001\u0000\u0000"]).toContain(tag);
    }
  });
});
