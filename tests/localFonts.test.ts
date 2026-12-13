/**
 * A font file the user loads from their own machine.
 *
 * `bun test` has no DOM, so no `FontFace` is painted here. What is checked is
 * everything around it: the family and style read out of the file's own name
 * table, the family being used as itself instead of a stand-in, its bytes going
 * into a real PDF, and a file that is not TrueType being refused with a
 * sentence a user can read.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { jsPDF } from "jspdf";
import {
  clearLocalFonts,
  describeFontBytes,
  loadLocalFont,
  localFontFamilies,
  localFonts,
} from "../src/format/localFonts";
import { clearFontCache, embedFonts, resolveFace, type ScreenFaceLookup } from "../src/export/pdfFonts";
import { closestFamily, familyUse } from "../src/model/fonts";
import { fontStack } from "../src/model/types";

/** Reads one of the app's own TrueType files. */
async function fontBytes(file: string): Promise<Uint8Array> {
  return new Uint8Array(await Bun.file(`public/fonts/${file}`).arrayBuffer());
}

/** Stands in for a screen that painted every face, as the real app does. */
const screenAll: ScreenFaceLookup = () => true;

function pdfBytes(pdf: jsPDF): string {
  return new TextDecoder("latin1").decode(new Uint8Array(pdf.output("arraybuffer") as ArrayBuffer));
}

afterEach(() => {
  clearLocalFonts();
  clearFontCache();
});

describe("a loaded font file", () => {
  test("names its family and style in its own table", async () => {
    expect(describeFontBytes(await fontBytes("Inter-Bold.ttf"))).toEqual({ family: "Inter", style: "bold" });
    expect(describeFontBytes(await fontBytes("Inter-Italic.ttf"))).toEqual({ family: "Inter", style: "italic" });
    expect(describeFontBytes(await fontBytes("PlayfairDisplay-Regular.ttf"))).toEqual({
      family: "Playfair Display",
      style: "normal",
    });
    // Bytes that are not a font at all say nothing.
    expect(describeFontBytes(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull();
  });

  test("is used as itself, not as the closest shipped family", async () => {
    // Before the load, the report says Inter is used for a name with no file.
    expect(closestFamily("Gill Sans MT")).toBe("Inter");
    expect(familyUse("Gill Sans MT").substituted).toBe(true);

    const loaded = await loadLocalFont("Gill Sans MT", await fontBytes("Inter-Bold.ttf"), "normal", "GillSansMT.ttf");
    expect(loaded.family).toBe("Gill Sans MT");
    expect(localFonts()).toHaveLength(1);
    expect(localFontFamilies()).toEqual(["Gill Sans MT"]);

    // The same name now means the user's file, and no substitution is reported.
    expect(closestFamily("Gill Sans MT")).toBe("Gill Sans MT");
    expect(familyUse("Gill Sans MT").substituted).toBe(false);
    // The screen lists the family first with nothing behind it to stand in.
    expect(fontStack("Gill Sans MT")).toBe("'Gill Sans MT', sans-serif");

    clearLocalFonts();
    expect(closestFamily("Gill Sans MT")).toBe("Inter");
  });

  test("travels inside the PDF, so no base-14 face is drawn", async () => {
    await loadLocalFont("Gill Sans MT", await fontBytes("Inter-Bold.ttf"), "normal", "GillSansMT.ttf");
    const pdf = new jsPDF({ unit: "pt", format: [595, 842] });
    const embedded = await embedFonts(
      pdf,
      ["Gill Sans MT"],
      // Nothing is fetched for a loaded file: the bytes are already in memory.
      async () => null,
      screenAll,
      localFonts(),
    );

    const face = resolveFace(embedded, "Gill Sans MT", "normal");
    expect(face).toEqual({ name: "Gill Sans MT", style: "normal" });
    pdf.setFont(face!.name, face!.style);
    pdf.setFontSize(24);
    pdf.text("Licensed type", 72, 120);

    const bytes = pdfBytes(pdf);
    expect(bytes).toContain("/FontFile2");
    // The PDF's own name carries the family the user's document asks for, with
    // the space written as #20.
    expect(bytes).toContain("/FontName /Gill#20Sans#20MT");
  });

  test("a file the PDF cannot carry is refused before the screen paints with it", async () => {
    const notTrueType = new Uint8Array(64);
    // "wOFF": the browser could paint it, but jsPDF cannot embed it.
    notTrueType.set([0x77, 0x4f, 0x46, 0x46]);
    await expect(loadLocalFont("Some Font", notTrueType, "normal", "SomeFont.woff")).rejects.toThrow(
      "SomeFont.woff is not a TrueType (.ttf) font file.",
    );
    expect(localFonts()).toHaveLength(0);
    expect(closestFamily("Some Font")).toBe("Inter");

    // "OTTO" is OpenType with PostScript outlines: a real font file, still unembeddable.
    const postScript = new Uint8Array(64);
    postScript.set([0x4f, 0x54, 0x54, 0x4f]);
    await expect(loadLocalFont("Some Font", postScript, "normal", "SomeFont.otf")).rejects.toThrow(
      "Only TrueType (.ttf) files can travel in a PDF.",
    );
  });

  test("a later load of the same face replaces the first", async () => {
    await loadLocalFont("Gill Sans MT", await fontBytes("Inter-Regular.ttf"), "normal", "GillSansMT.ttf");
    await loadLocalFont("Gill Sans MT", await fontBytes("Inter-Bold.ttf"), "bold", "GillSansMT-Bold.ttf");
    await loadLocalFont("Gill Sans MT", await fontBytes("Inter-Italic.ttf"), "normal", "GillSansMT-Italic.ttf");

    const faces = localFonts().filter((face) => face.family === "Gill Sans MT");
    expect(faces.map((face) => face.style).sort()).toEqual(["bold", "normal"]);
    // The second normal file replaced the first, so only two faces remain.
    expect(faces.find((face) => face.style === "normal")?.file).toBe("GillSansMT-Italic.ttf");
    expect(localFontFamilies()).toEqual(["Gill Sans MT"]);
  });
});
