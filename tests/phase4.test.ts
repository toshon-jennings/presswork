import "./security/dom";
import { describe, expect, test } from "bun:test";
import { createDoc, createPage, textObject, tableObject, imageObject } from "../src/model/doc";
import { cleanWordHtml, parseRichText } from "../src/model/html";
import { fieldContext, formatFieldDate, resolveDocFields, resolveFields } from "../src/format/fields";
import { preflightDoc, preflightSummary } from "../src/format/preflight";
import { contrastRatio, documentPalette, lowContrastPairs } from "../src/format/palette";
import { csvTable, fillTemplate, parseCsv } from "../src/format/csv";
import { badgesFromReport } from "../src/format/importBadges";
import { pictureSource } from "../src/format/pictures";

describe("live fields", () => {
  test("resolve page, count, title and an en-GB date per page", () => {
    const doc = createDoc({ title: "Field Notes", pages: [createPage("One"), createPage("Two")] });
    expect(formatFieldDate(new Date(2026, 11, 17))).toBe("17 December 2026");
    const ctx = fieldContext(doc, 1, new Date(2026, 11, 17));
    expect(resolveFields("<p>{{title}} · {{page}}/{{pages}} · {{date}}</p>", ctx)).toBe(
      "<p>Field Notes · 2/2 · 17 December 2026</p>",
    );
    const resolved = resolveDocFields(doc, new Date(2026, 11, 17));
    expect(resolved.pages).toHaveLength(2);
    expect(resolved.pages[0].id).toBe(doc.pages[0].id);
  });
});

describe("Word paste cleanup", () => {
  test("turns Word list paragraphs into real lists and keeps headings and bold", () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><body>
      <h1>Plan</h1>
      <p class="MsoNormal"><b>Bold</b> intro</p>
      <p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;&nbsp;</span></span>First item</p>
      <p class="MsoListParagraphCxSpLast" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;</span></span>Second <strong>item</strong></p>
      <p class="MsoListParagraphCxSpLast" style="mso-list:l1 level1 lfo2"><span style="mso-list:Ignore">1.<span>&nbsp;</span></span>Step one</p>
      <p class="MsoNormal">After</p>
    </body></html>`;
    const cleaned = cleanWordHtml(html);
    expect(cleaned).toContain("<h1");
    expect(cleaned).toContain(">Plan</h1>");
    expect(cleaned).toContain("<ul><li>First item</li><li>Second ");
    expect(cleaned).toContain("<ol><li>Step one</li></ol>");
    expect(cleaned).toContain("<b>Bold</b>");
    expect(cleaned).not.toContain("MsoListParagraph");
    expect(cleaned).not.toContain("mso-list");
    expect(cleaned).toContain("After");
    const paragraphs = parseRichText(cleaned);
    expect(paragraphs.some((p) => p.runs.map((r) => r.text).join("") === "• First item")).toBe(true);
    expect(paragraphs.some((p) => p.runs.map((r) => r.text).join("") === "1. Step one")).toBe(true);
    const heading = paragraphs.find((p) => p.runs.some((r) => r.text.includes("Plan")));
    expect(heading?.runs[0]).toMatchObject({ bold: true, size: 24 });
  });

  test("plain HTML goes through the normal sanitizer", () => {
    const cleaned = cleanWordHtml("<p onclick=x>Hi<script>bad()</script></p>");
    expect(cleaned).toContain("<p>Hi");
    expect(cleaned).not.toContain("script");
    expect(cleaned).not.toContain("onclick");
  });
});

describe("document palette", () => {
  test("lists painted colours and calls out low contrast text", () => {
    const doc = createDoc({ title: "Palette" });
    const text = textObject({ html: '<p><span style="color:#bbbbbb">Pale</span> and <span style="color:#111111">dark</span></p>' });
    doc.pages[0].objects.push(text);
    const palette = documentPalette(doc);
    expect(palette.some((entry) => entry.color === "#bbbbbb")).toBe(true);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    const warnings = lowContrastPairs(doc);
    expect(warnings.some((warning) => warning.foreground.toLowerCase() === "#bbbbbb")).toBe(true);
    expect(warnings.some((warning) => warning.foreground.toLowerCase() === "#111111")).toBe(false);
  });
});

describe("preflight", () => {
  test("reports empty pages, small bleed crop marks and a low-resolution picture", () => {
    const doc = createDoc({ title: "Preflight", pages: [createPage("One"), createPage("Two")] });
    doc.pages[0].objects.push(textObject({ html: "<p>Hello</p>" }));
    // A 1x1 PNG stretched over 300pt: far below 150 ppi.
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lHq3WwAAAABJRU5ErkJggg==";
    doc.pages[0].objects.push(imageObject({ src: png, x: 20, y: 20, w: 300, h: 300 }));
    const issues = preflightDoc(doc, { bleed: 0, cropMarks: true });
    expect(issues.some((issue) => issue.kind === "empty" && issue.page === 2)).toBe(true);
    expect(issues.some((issue) => issue.kind === "bleed")).toBe(true);
    expect(issues.some((issue) => issue.kind === "picture" && /150 ppi/.test(issue.message))).toBe(true);
    expect(preflightSummary(issues)).toContain("warning");
  });
});

describe("CSV template fill", () => {
  test("parses quoted fields, commas, newlines and a byte-order mark", () => {
    const rows = parseCsv('\ufeffName,Note\r\n"Doe, Jane","Line one\nLine two"\r\n"Say ""hi""",plain\r\n');
    expect(rows).toEqual([
      ["Name", "Note"],
      ["Doe, Jane", "Line one\nLine two"],
      ['Say "hi"', "plain"],
    ]);
    expect(csvTable("Only,Headers\n").rows).toEqual([]);
  });

  test("copies page one per record and fills text, tables and reserved names", () => {
    const doc = createDoc({ title: "Template" });
    doc.pages[0].objects.push(
      textObject({ html: "<p>Hello {{Name}} — {{title}} — {{page}}</p>" }),
      tableObject({
        rows: [30],
        columns: [120],
        cells: [{ html: "<p><<City>></p>" }],
      }),
    );
    const filled = fillTemplate(doc, [{ Name: "Ada", City: "Bath" }, { Name: "Ben", City: "Leeds" }]);
    expect(filled.pages).toHaveLength(2);
    expect(filled.pages[0].objects[0].id).not.toBe(filled.pages[1].objects[0].id);
    expect(filled.pages[0].objects[0].id).not.toBe(doc.pages[0].objects[0].id);
    expect(filled.pages[0].objects[0].kind === "text" && filled.pages[0].objects[0].html).toContain("Hello Ada");
    expect(filled.pages[1].objects[0].kind === "text" && filled.pages[1].objects[0].html).toContain("Hello Ben");
    expect(filled.pages[0].objects[0].kind === "text" && filled.pages[0].objects[0].html).toContain("{{title}}");
    expect(filled.pages[1].objects[0].kind === "text" && filled.pages[1].objects[0].html).toContain("{{page}}");
    const table = filled.pages[0].objects[1];
    expect(table.kind === "table").toBe(true);
    if (table.kind === "table") {
      const filledCell = table.cells[0].html;
      expect(filledCell).toContain("Bath");
    }
  });
});

describe("import badges", () => {
  test("maps tagged import notes to page badges and keeps whole-page notes on page one", () => {
    const badges = badgesFromReport({
      pages: [],
      warnings: [],
      issues: [
        { page: null, where: "", tag: "margins-estimated", detail: "margins" },
        { page: 2, where: "", objectId: "pic-1", tag: "picture-skipped", detail: "picture skip" },
        { page: 1, where: "", tag: "wrap-approximated", detail: "wrap" },
      ],
    } as never);
    expect(badges).toHaveLength(3);
    expect(badges[0]).toMatchObject({ page: 1, label: "margins estimated" });
    expect(badges[1]).toMatchObject({ page: 2, objectId: "pic-1", label: "picture skipped", severity: "warning" });
    expect(badges[2].label).toBe("wrap approximated");
  });
});

function be16(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff];
}

function pictRect(top: number, left: number, bottom: number, right: number): number[] {
  return [...be16(top), ...be16(left), ...be16(bottom), ...be16(right)];
}

describe("PICT pictures", () => {
  test("draws a filled rectangle from a PICT v2 picture", () => {
    const header = new Array(512).fill(0);
    const frame = pictRect(0, 0, 100, 100);
    // Background dark blue, an op-0x31 (paint) rectangle in red at (20, 20)-(80, 80).
    const body = [
      ...be16(0x001b),
      ...be16(0), ...be16(0), ...be16(0xffff), // blue background
      ...be16(0x001a),
      ...be16(0xffff), ...be16(0), ...be16(0), // red foreground
      ...be16(0x0031),
      ...pictRect(20, 20, 80, 80),
      ...be16(0x00ff),
    ];
    const bytes = new Uint8Array([...header, ...be16(0), ...frame, ...be16(0x11fe), ...body]);
    const decoded = pictureSource({ type: "pict", data: bytes });
    expect(decoded.url).toStartWith("data:image/png;base64,");
    expect(decoded.note).toBeNull();
  });
});
