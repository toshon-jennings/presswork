# Presswork roadmap

_Last updated: 17 December 2026._

Presswork's editor and exports are usable. The open question is **import fidelity**: whether a real Publisher document from someone else's machine opens with its layout, text, pictures and fonts intact. This roadmap is ordered by how much each step increases trust in that answer.

## Handoff snapshot

| | |
| --- | --- |
| Live app | <https://toshon-jennings.github.io/presswork/> |
| Repository | <https://github.com/toshon-jennings/presswork> |
| Canonical working copy | `~/projects/dotpub` |
| Deploy | Push to `main` → GitHub Actions → GitHub Pages |
| Local development | `bun install && bun run dev` (http://127.0.0.1:5173) |
| Build | `bun run build` → `dist/` |
| Tests | `bun test` — 190 tests across 26 files (run by the Pages deploy workflow) |

### Verified so far

- Rich-text toolbar formatting while editing: font, size, colour, bold and alignment preserve the selection and survive save/reopen.
- PNG and PDF exports share the same layout engine, metrics, justification, columns and clipping.
- PDF landscape orientation, per-frame clipping and A5 output verified.
- `.presswork` save/reopen and Page Setup (size, margins, background, scaled type) verified.
- Paragraph spacing, line spacing and indents are imported and applied through one layout path shared by the editor, PNG and PDF. Checked on Apache POI's real Publisher files: referenced styles contribute 1.2×–1.5× line spacing, 4.2–9 pt space after and hanging bullet indents, alongside explicit 1.25× spacing and 3.02 pt space after. The same style index restores each paragraph's named font and size. Imported text with no spacing record now uses 1.2× single spacing instead of the editor's 1.35 default, removing unwanted leading and clipping. Exact-point spacing and space before have not been exercised yet.
- Both samples were loaded into the editor and checked visually: referenced Gill Sans MT, Rockwell Condensed, Franklin Gothic and Sylfaen sizes reach the DOM, and hanging bullets sit 10.8–13.5 pt outside their text block. Linked text frames now flow one story through their frames instead of repeating it. (Missing fonts now map to the closest shipped family, and overfull frames shrink to fit — see step 6 and step 7.)
- Master-page background colour and furniture are merged into each page behind its own objects, with shared shape ids built once. Both POI samples have an empty master page, so their page-level headers and page-number frames are unchanged; a synthetic master built from the newsletter's page-number frame appeared on all six pages, exactly once on its original page.
- The import report itemises every known difference by page and frame: skipped pictures with labelled placeholders, text and bitmaps missing from WMF/EMF clip art, table cell fills and rules not recovered, guessed margins, page-limit drops, shrunk or clipped text, and requested fonts against those used. Copy and Download produce the same text.
- Production build passes; the GitHub Pages deployment succeeds and runs `bun test` first.
- **17 December 2026 (uncommitted):** tracked Publisher fixtures with Publisher PDFs; text wrap end to end; start-screen sample `.pub` and browser e2e; table cell fills, rules and merged cells; PDF preflight; clickable import badges; live fields; PICT v2 and WMF/EMF text and bitmaps; Word paste lists and headings; document palette contrast warnings; CSV template merge. Tests are 179 across 23 files; per-table diffs are 0.4–1.4% against Publisher PDFs.
- **16–17 December 2026:** fonts are self-hosted (15 faces, five families) and the app makes no external requests. A Content-Security-Policy ships in the built HTML; `public/_headers` adds `frame-ancestors 'none'` for hosts that read it (GitHub Pages ignores it). Files over 50 MB and pictures over 10 MB are stopped, with an offer to compress large pictures; storage quota errors are reported. Stored drafts and recent projects are normalised on read, unsafe HTML, colours and image sources are rejected, and the parser is hardened against bad input. New letterpress logo and icons, landing footer, privacy statement and What's new page. `bun test` is 151 tests across 21 files.
- The diff harness runs on `SampleNewsletter.pub` against a PDF that Presswork exported itself: 6 pages, a contact sheet, a score per page and a report file. That run proved the wiring only. On 29 December 2026 it compared all 19 OfficeIMO files in `tests/fixtures/publisher/` with their Publisher-exported PDFs: 0.01–5.80% mean difference per page, page sizes matching and no placeholders. The highest scores (4.7–5.8%) are the dense text pages, where line breaks and spacing drift from Publisher's.
- Frames shrink their text to fit instead of clipping it, through one search in `fitText` that the editor, PNG and PDF all use. On `SampleNewsletter.pub` this removed all 7 clipped frames: the page-1 headlines "Living and Learning in Class X", "What it means to be an American" and "Strictly Jazz" now print whole at 55–82% of their set size, and the small overflows on pages 2–4 arrive at 96%. The `--self` diff moved from 3.16 / 2.75 / 2.63 / 2.26 / 0.00 / 0.00% to 2.94 / 2.76 / 2.64 / 2.26 / 0.00 / 0.00%, so page 1 improved by 0.22 point and no page got worse by more than 0.01 point. The report now lists each shrunk frame and its percentage. A frame that still overflows at 50% keeps clipping and is reported as such; the sample has none. The editor was then measured against the PNG for every shrunk frame: all 10 keep the PNG's line count, and 9 fit exactly; the page-4 6.4 pt caption frame is 1 pt taller from the browser rounding its line boxes. The fix is that `layoutText` now wraps 0.5 pt plus 0.1% inside the column, because the browser rounds glyph advances and the canvas does not. Horizontal overflow is measured by `bun run fitcheck` since 13 December 2026: it measures every text frame and finds no line drawn past a frame edge in the sample (58 frames). An earlier report also called four frames too narrow for their text; that claim did not hold up. A size 2% larger always overflows the height first, because `fitText` picks the largest size that fits, so for text the layout can wrap the width alone never sets the size. The list is gone. Since 14 December 2026 the fit reads the width as well as the height: a size fits only when no line ends more than 1 pt past the frame's right edge, so a glyph wider than its column shrinks until it sits inside instead of being cut, the way Publisher does. The layout still wraps and shrinks; it never widens a frame. Both sides break a long word, so only one glyph wider than the column draws past an edge. That decision and the report text moved to `src/format/fitReport.ts`, so the script and `bun test` share them: `tests/format/fitReport.test.ts` builds such a frame and gets a wide-line report with exit code 1, and a line inside the edge gets exit code 0. No real file with such a line is in hand.
- Publisher 2002+ tables import as real tables, not flattened text. The Contents table record (chunk 0x10) gives the grid, the cells chunk (0x63) gives each cell's corners and margins, and the Quill story is split into cells on its 0x0F separators. The stored column widths and row heights are scaled to the table's frame, so the editor, PNG and PDF draw the same grid, and a cell can be typed into. Checked 12 December 2026 on a stored document in the built app: a 3 × 3 table drew its eight cells, the merged cell spanned two columns, header cells kept their bold and right-aligned prices, and typing in a cell reached the saved draft. A cell that shrinks or clips is reported too. Cell fills, rules and merged cells came later (17 December 2026) and are checked against real Publisher files: the four table fixtures differ from Publisher's PDFs by 0.39–0.52% per page.
- Imports run in a Web Worker with per-page progress and a 90-second cutoff. A damaged record costs one object, not a page; the 1,500-object page limit is reported; a cyclic Escher group or a linked story over 200 frames is stopped and reported. A cut file still fails with one sentence that names the stream. Checked 12 December 2026 in headless Chrome against the built app: the newsletter imports through the worker (6 pages, 58 text frames, 9 placeholders, 19 differences), the tab kept painting during the import, a 3,000-byte cut fails with `Stream "Contents" is truncated`, and a 150,000-byte cut imports with its three damaged streams named.
- TIFF, WMF and EMF pictures are drawn instead of becoming placeholders. `src/format/pictures/` decodes TIFF (strips, LZW, PackBits, deflate; palette, grey, RGB, CMYK; 1–16-bit samples in the file's own byte order; predictor 2) and draws WMF and EMF vector records into pixels with one shared painter, so the editor, the PNG export and the PDF all show the same picture. Checked 13 December 2026: `bun test` has 21 picture cases and 97 in all, build clean; on `SampleNewsletter.pub` the report reads 10 pictures and 0 placeholders where it read 10 placeholders, and the exported PDF carries the clip art as RGB images with soft masks at 144 ppi (page 1 and page 4 were looked at). Text and bitmaps inside a metafile are not drawn and PICT keeps its placeholder; both are named in the report. The picture tests also read four real files kept in `tests/fixtures/`, so the readers are not checked only against bytes the tests wrote: three TIFFs from libtiff (LZW with predictor, big-endian, 2-bit palette) decode to the colours the source picture held, and a metafile from Apache POI's test data fills its black disc at the pixel its own records name. The hollow-brush gap that sample showed is fixed: the painter fills only a solid brush, leaves a hollow one empty, and reports a hatched or patterned one as lost. The EMF reader was then checked against a real metafile from a Word file, which is where four faults showed: most of its record numbers came from the wrong table, it started the record list at 88 bytes whatever the header said, it read a pen's width and colour two fields late, and it read a point list's count and points at the wrong offsets. All four are fixed, and polypolygons are drawn too, so a real EMF now draws where it drew nothing. The EMF case counts and spreads out the ink it draws instead of naming one pixel, so a change in rounding cannot fail it for the wrong reason. `bun test` now has 35 picture cases and 111 in all.
- `bun test` covers the four import readers with synthetic bytes, so it runs on CI with no `.pub` fixture: the compound-file header, FAT and directory (a stream found by path and by bare name); the Contents page size, page list, page record, shape record and palette; a Quill story with a bold and an italic run, a paragraph style, the font table and the colour table; an Escher shape with geometry, fill, line and margins plus a PNG picture. Each reader also has a damaged-input case: a wrong CFB signature, a file cut before its directory, a cut stream, a cut Contents trailer or record, a cut TEXT chunk, and a cut Escher record. Damage now fails with a message that names the stream, except a damaged optional Quill chunk, which costs only that formatting. The picture readers also read four small files committed under `tests/fixtures/`, with the note on their origin beside them.

### Not yet proven

- The committed `.pub` fixtures in `tests/fixtures/publisher/` are small files from OfficeIMO (with Publisher-exported PDFs) and Apache POI (without). No wider set of everyday Publisher documents has been compared against Publisher's own PDFs.
- Master pages are checked on two small Publisher files, `MultipleMasters` (two masters applied A/B/A) and `TwoPageMaster` (a left/right pair): each header lands on the right page, 0.13–0.15% from Publisher's PDF. Those masters hold one line of text each; no file with a richer master (pictures, page numbers, backgrounds) has been compared.
- `bun test` (190 tests across 26 files) covers the import readers, import model and report, tables, pictures, text fit, fonts and PDF font embedding, save in place, the import worker, theme boot and the security checks. `bun run e2e` drives import → edit → save, reopen and export in headless Chrome before each deploy, but only on the start-screen sample `.pub`.
- Tables are checked on small Publisher files only, the largest 3 × 4 cells. No long or table-heavy document, such as a price list or schedule, has been compared.
- No EMF, TIFF or PICT picture has come out of a Publisher file. WMF has: both Apache POI samples contain WMF clip art and import with no placeholders, but they have no Publisher PDF to compare with. The TIFF reader is exercised by three libtiff-written files and the EMF reader by an Apache POI file, all committed under `tests/fixtures/`. A hollow brush leaves no fill, as Windows draws it, and a hatched or patterned one is reported as lost because its pattern is not read. A decoded picture is drawn at 144 ppi.
- The report names each known loss and where it is, but it cannot recover the content it reports. A missing font no longer falls back to a generic: the closest shipped family is used and named (step 6, closest-family mapping), and a licensed font file the user loads themselves is painted on screen and embedded in the PDF (13 Dec 2026). One case stays approximate: a bold run in a family the user loaded only as regular draws the regular file, because the browser matches the nearest face.

## The trust bar

A Publisher file is "trustworthy to open" when, for that file:

1. Page count, page size and orientation match the original.
2. No text is missing or silently clipped by its frame.
3. Every dropped picture appears as a labelled placeholder.
4. Every font substitution is disclosed.
5. Known approximations (margins, tables, shapes) are listed per page.
6. A side-by-side comparison against Publisher's own PDF has been reviewed.

Until all six hold for a representative set of files, treat import as best-effort, not dependable.

## Value ranking

The numbered steps below are ordered by how directly each one builds trust in an import. Judged instead by **value delivered per unit of work** — how quickly a real user stops seeing missing content — the order is:

| # | Step | Effort | Why it ranks here |
| --- | --- | --- | --- |
| 1 | 1. Real-file corpus + ground-truth PDFs | S (part done) | Small licensed Publisher files with PDFs are in the repo; everyday documents are still needed. The work is the ask, not the code. |
| 2 | 3. Itemised report, labelled placeholders, honest limits | S–M | Cheapest trust win; needs no corpus; surfaces silent loss and supplies the counts every later priority depends on. **Done 5 Dec 2026.** |
| 3 | 6. Font honesty, disclosure half (requested vs available, closest family) | S | Substitution is what actually overflows the tight frames in the samples, so name it before shrinking anything. **Done 13 Dec 2026** (disclosure, closest family, local font loading and PDF embedding). |
| 4 | 4a. Merge linked text frames | S–M | Every linked column used to repeat the whole story. **Done 5 Dec 2026**; the remaining tail clipping is text fit, not duplication. |
| 5 | 2. Page-by-page visual diff harness | M | The acceptance test for everything after it; only worth building once Publisher PDFs exist. **Done**; not run in CI. |
| 6 | 5. Merge master pages | M | Biggest remaining structural gap on multi-page documents. **Done 5 Dec 2026**; checked against two Publisher files with master pages on 29 Dec 2026. |
| 7 | 7. Text fit instead of clipping | M | Invisible data loss; rank rises once the report shows how often, and only after fonts are named. **Done 12 Dec 2026** (shrink-to-fit; Publisher's autofit setting is not read). |
| 8 | 10. Survive a hostile file (worker, guards, reported limits) | M | A frozen tab loses a user faster than a missing font. |
| 9 | 8. Rebuild tables | L | High visibility, only worth it if the corpus shows tables. **Done 12 Dec 2026** for the grid and cell text, **17 Dec 2026** for cell fills, rules and merged cells. |
| 10 | 11. Finish the handoff (save in place, bleed, page ranges) | M–L | Matters after the first review, not during it. **Done 13 Dec 2026**; a real file-picker click is still untested. |
| 11 | 9. Render TIFF/WMF/EMF pictures | L | Step 3's placeholders already covered the trust problem. **Done 13 Dec 2026.** |

Step 4 (paragraph spacing and indents) is done (4 Dec 2026) and is no longer ranked. Its removal is why the old "three things" advice below no longer mentions spacing.

Two cheap items outside the numbered work:

- **Add a `LICENSE`.** **Done** — MIT licence in `LICENSE` (© 2026 Toshon Jennings).
- **Ship one runnable sample `.pub`.** **Done** (17 December 2026) — "Try a sample .pub" on the start screen.

Of the three things this section used to ask for first, the sample `.pub` and the browser end-to-end test are done. Chasing everyday Publisher files is what remains.

## The corpus brief for step 1

Step 1 below is the deliverable; this is the list to ask for. Everything below is guesswork until real files exist. Ask the coworker for **3–5 representative `.pub` files** plus **PDFs exported from Publisher** for each. The PDF is the ground truth; the `.pub` is the input.

Cover at least:

- a one-page flyer with photos and display type
- a multi-page newsletter that uses master pages and page numbers
- a table-heavy document (price list, schedule, roster)
- an image- or clip-art-heavy document
- the oldest and newest Publisher versions available

Also record:

- Publisher version used for each file
- fonts used, and whether they are installed locally
- whether the intended output is print or screen
- whether content can be shared, or needs anonymising

Keep sensitive fixtures out of git (add `fixtures/` to `.gitignore`), or use files the coworker is comfortable making public.

## Ranked work

Effort is rough: **S** = hours, **M** = 1–3 days, **L** = 1–2 weeks for one experienced developer.

### 1. Real-file corpus + ground-truth PDFs — S (mostly waiting on files)

**Why:** every fidelity claim is currently untested. One real newsletter will expose more than a week of speculation.

**Work:** collect the files above, export PDFs from Publisher, store them together with the Publisher version and notes. Add a short `fixtures/README.md` describing each file and what it exercises.

**Done when:** at least three files with matching PDFs can be opened repeatably, including one multi-page document with master pages.

**Status:** the brief and the request message are in [`fixtures/README.md`](fixtures/README.md) (12 December 2026). Since 17 December 2026, `tests/fixtures/publisher/` holds 19 Publisher files from OfficeIMO with matching Publisher PDFs, including multi-page files with master pages, plus two Apache POI samples without PDFs. That meets the "done when" above, but the files are small and made for testing. No everyday documents from the brief have arrived yet.

### 2. Page-by-page visual diff harness — M

**Why:** makes "looks close" measurable and turns every later fix into a regression test.

**Work:** a dev-only script that imports each fixture, renders PNGs, rasterises the Publisher PDF (`pdftoppm`), and produces a side-by-side, an overlay and a simple difference score per page. Run it in CI once the corpus exists; add unit tests for CFB/Contents/Quill/Escher as bugs surface.

**Done when:** each fixture produces a contact sheet and a per-page score, and a layout regression is visible without opening the app.

**Touches:** `scripts/`, `src/format/pub/`, CI workflow.

**Status:** the parser tests landed on 12 December 2026: `bun test` runs 22 cases over `src/format/cfb.ts` and the three Quill/Contents/Escher readers from synthetic bytes, and each reader fails with a named stream on a cut record. The harness exists as `scripts/diff.ts` and `scripts/diffPage.ts`, run with `bun run diff <file.pub> <reference.pdf>`. It bundles the app's own importer and PNG exporter into headless Chrome, rasterises the reference with `pdftoppm` or `mutool`, and writes `page-N.png`, `contact-sheet.png` and `report.txt` to `fixtures/diff/<name>/`. The contact sheet shows each page three ways — Presswork, reference, and a red difference overlay — under a caption with the mean colour difference (0% identical) and the share of pixels beyond a threshold. It also reports the reference's paper size next to the import's, so a size or orientation mismatch is named instead of quietly folded into the score. `--self` uses Presswork's own PDF export as the reference and labels the run as a plumbing check. Checked on `SampleNewsletter.pub` with `--self`: 6 pages, 0.00–3.16% per page, contact sheet readable, the "no reference page" pane appears when the PDF has fewer pages, and a machine without poppler exits with an install message. A comparison of every OfficeIMO fixture with Publisher's own PDF ran on 29 December 2026: 0.01–5.80% mean difference per page across 19 files. The harness is still run by hand, not in CI. The first plumbing run found that the PDF drew a thin rule around every text frame that the PNG does not: the clip path was stroked as well as used for clipping because `doc.roundedRect(...)` got an `undefined` style. **Fixed 12 December 2026** by passing `null`, which tells jsPDF not to paint the path. The self diff now shows 0.00% on the two text-free pages and no frame outlines beside the text; the rest of the difference is font substitution and placeholder edges.

### 3. Make every loss visible: itemised report + placeholders — done (5 Dec 2026)

**Status (updated 17 Dec 2026):** the dialog groups every known difference by page and frame: skipped pictures (with labelled placeholders), text and bitmaps missing from WMF/EMF clip art, table cell fills and rules not recovered, guessed margins, objects dropped by the page limit, text that was shrunk or still clips, and every requested font against the family used. (TIFF, WMF and EMF pictures are drawn since step 9, tables are rebuilt as grids since step 8, and overfull frames shrink since step 7.) The report can be copied or downloaded. The missing-font list names Garamond, Gill Sans MT, Sylfaen, Elephant, Rockwell Condensed and the Franklin Gothic cuts. `document.fonts.check` proved unreliable here (it reports unknown families as available), so availability is measured against the generic fallbacks instead.

**Why:** the old modal reported counts, a font list truncated at 12 entries, and generic warnings. It could not answer "which logo disappeared?" Silent loss is the fastest way to lose trust.

**Work:** report per page and per frame:

- skipped WMF/EMF/TIFF/PICT pictures, with page and frame position
- tables flattened to text
- master-page references that cannot be resolved
- margins guessed (currently `pageH * 0.07`, `pageW * 0.075`)
- objects dropped by the 1,500-per-page cap
- fonts requested versus fonts actually available
- text that overflows or is clipped

Place a visible, labelled placeholder wherever a picture was dropped. Let the report be copied or downloaded.

**Done when:** a user can read the report and know exactly what differs from the original before editing.

**Touches:** `src/format/pub/index.ts`, `src/components/Dialogs.tsx`.

### 4. Honour paragraph spacing and indents — done (4 Dec 2026)

**Status:** wired through and checked on real files. `storyToHtml` writes space before/after, fixed or multiple line spacing, first-line indent (including negative hanging indents) and left/right indents as inline paragraph CSS. `parseRichText` reads them back, `layoutText` applies them to wrapping, baselines and justification, and the editor, PNG and PDF all honour them. Apache POI's `SampleBrochure.pub` and `SampleNewsletter.pub` exercise the path: explicit 1.25× spacing (stored as 1524002) and a 3.02 pt space after reach the editor model through `parseRichText`, and paragraphs now resolve block 0x19 to their entry in the file's style table, adding 1.2×/1.5× spacing, 4.2–9 pt space after and hanging bullet indents. Imported text with no spacing record now defaults to 1.2× single spacing instead of the editor's 1.35, so unspecified paragraphs no longer gain leading or clip tight frames. Exact-point spacing and space before have not appeared in any sample, and nothing has been compared against a Publisher-exported PDF.

**Why it came first:** the highest fidelity gain per hour. Quill already parsed `lineSpacingPt`, `lineSpacingMultiple`, `spaceBeforeEmu`, `spaceAfterEmu` and `firstLineIndentEmu` (`src/format/pub/quill.ts`), but `storyToHtml` dropped them. Text-heavy newsletters reflowed noticeably without them.

**Still approximate:** bullet glyphs remain inline text rather than a real list, so the marker follows the paragraph indent but gets no list semantics. Fonts the app does not ship are mapped to the closest shipped family (step 6), which can change wrapping, and overfull frames shrink to fit rather than following Publisher's autofit setting (step 7).

**Touches:** `src/format/pub/index.ts`, `src/model/html.ts`, `src/format/textRender.ts`, `src/format/textLayout.ts`, `src/export/`.

### 4a. Merge linked text frames — done (5 Dec 2026)

**Status:** frames that share a story id are treated as one chain. They are ordered by page, then position, and the story is wrapped once at each frame's width and height. A paragraph crossing a frame boundary continues in the next frame without repeating, its first-line indent or its space before. On `SampleNewsletter.pub`, the three zoo columns carry 107, 100 and 197 characters instead of 409 each, and page 2's two-column story carries 490 and 488 instead of 984 each. Text left after the final frame is kept in that frame and reported by the normal overflow check; two chains genuinely need more height than their last frame holds. This pass also stopped empty pages in the page list from receiving every shape in the document, which had duplicated whole pages.

**Why:** Publisher chains frames so one story flows from column to column and page to page. The importer put the whole story in every linked frame, so a two-column newsletter repeated the story twice. That was worse than missing master furniture, and it inflated the overflow counts the report and later autofit work depend on.

**Work:** group frames by shared story id, order them by page and position, import the story once, and place it across them, continuing from the remaining text instead of starting again.

**Done when:** a linked-column fixture shows each paragraph once in reading order, and any content past the last frame is kept and reported.

**Touches:** `src/format/pub/index.ts`, `src/format/textRender.ts`.

### 5. Merge master pages — done (5 Dec 2026)

**Status:** each page now resolves its applied master and gets that master's background and shape list before its own objects, so furniture sits behind page content. A page keeps its own background when it has one; otherwise the master background applies. A shape listed by both master and page is built once. Unresolved master references are reported instead of silently ignored. Both POI samples have an empty master page (zero shape records), so their existing page-level headers and "Page #" frames are unchanged. Verified with a synthetic master built from the newsletter's page-number frame: it appeared on all six pages and only once on its original page. Merged furniture is ordinary editable page objects; there is no linked master layer.

**Why:** the importer detected master pages but only warned. Page numbers, rules, headers and logos vanished from every page, so a correct body still looked structurally wrong.

**Work:** resolve each page's applied master, merge its background and furniture at the correct z-order, and de-duplicate objects already present on the page.

**Done when:** master furniture appears on every page, shared objects are not duplicated, and unresolved masters are reported.

**Touches:** `src/format/pub/index.ts`.

### 6. Make font handling honest — then better — M (L for PDF embedding)

**Why:** CSS falls back silently, and PDF maps everything to Helvetica/Times/Courier. Real files often use fonts the browser does not have.

**Status:** the requested-versus-available list shipped with step 3, step 11 embeds the app's own five families in the PDF (see section 11), and the closest-family mapping landed 12 December 2026. A font the app does not ship is mapped to the closest family it does, by the shape its name describes: mono to Space Mono, black or heavy to Archivo Black, display to Playfair Display, sans to Inter, serif to Source Serif 4, and Inter when the name says nothing. `src/model/fonts.ts` holds the rule; `fontStack` puts the requested family first with the stand-in behind it, so an installed copy is still used as it is, and `src/export/pdf.ts` embeds and draws the stand-in instead of a base-14 face. The import report now lists "requested vs used" and names the family used, so no substitution is silent. On `SampleNewsletter.pub` the report reads Elephant, Franklin Gothic Book, Franklin Gothic Demi Cond, Franklin Gothic Medium Cond and Sylfaen → Inter, and Rockwell Condensed and Times New Roman → Source Serif 4. Page 1 of that sample now embeds Inter and Source Serif 4 (three faces each) as CID TrueType faces where it used to draw Helvetica and Times, and I looked at the render: every space is present. Two other faults were fixed on the way: whitespace in a run is always a pen move now, not just a plain space, because Publisher leaves non-breaking spaces that jsPDF gives no width, and a probe page that had not loaded the webfonts exposed that canvas and embedded widths only agree when the fonts are loaded — the real app loads them before it exports. `bun run fitcheck` on the sample still exits 0 with the same 10 shrunk frames and the same PNG line counts; two of them now settle at 75% and 93% instead of 76% and 95%. The mapping is a rule of thumb read from the name, not a metric comparison of the two fonts. The mapping landed with one guard on the embedding: a face is carried only when the screen painted with it. `faceOnScreen` in `src/format/screenFonts.ts` first asks `document.fonts` for a loaded face of that weight and slant, because a family installed on the machine passes a width test but paints from the installed copy, not from the file in `public/fonts`; then it measures the family against every generic fallback, because `document.fonts.check` calls an unknown family available. The order matters: a face asked for before it is loaded measures as its fallback. Checked in headless Chrome on a page with the app's own stylesheet: all 12 faces answer true, so the sample keeps its embedded families, and a page without the stylesheet answers false for every one, giving a 3.9 kB PDF with no embedded font and no overlapping words. A face with no such proof is left out of the file and its run is drawn with base-14, where the pen advance is jsPDF's own width, so a word cannot run into the word after it when the webfonts fail to load. Licensed font loading and embedding landed 13 December 2026 (see below).

**A licensed file the user loads — done 13 December 2026.** `src/format/localFonts.ts` takes a font file the user picks, reads the family and style from the file's own `name` table (typographic family first), and keeps the bytes in memory. In a browser it also adds a `FontFace` for that family, so the screen paints from the same bytes the PDF will carry, and it lays the document out again because the frames were fitted with the stand-in. `src/model/fonts.ts` remembers the loaded names, so `closestFamily` returns a loaded family as itself: a `.pub` that asks for Gill Sans MT uses the user's own copy as soon as it is loaded, and the report lists no substitution for it. `embedFonts` takes those faces as a fifth argument and writes their bytes straight in (`addFileToVFS`/`addFont`), trying a loaded face before a shipped one of the same name; the screen guard still applies, so a file the screen did not paint is still left out. Only TrueType is accepted, because jsPDF can only write a TrueType program: a `.woff`, `.woff2`, `.ttc` or an `.otf` with PostScript outlines is refused with a sentence that says why, before the screen paints with it. Nothing is uploaded, stored or written into a `.presswork` file, so the licence does not travel with the document. The Home tab's font row has an upload button for it, and a loaded family joins the font list. Checked 13 December 2026: `tests/localFonts.test.ts` (5 cases) reads the family and style out of four shipped files, shows a loaded name used as itself with no stand-in, writes `/FontFile2` and `/FontName /Gill#20Sans#20MT` into a real PDF while the file loader is never asked for anything, refuses a WOFF and an OTTO file with their sentences, and replaces a face when the same one is loaded twice; `bun test` is 76 across 14 files, build clean. In headless Chrome, `loadLocalFont` from `Inter-Regular.ttf` under the name "Gill Sans MT" made the canvas measure 479.6 pt for a string the generic sans measures at 444.3 pt, the real `faceOnScreen` answered true, and an 85 kB PDF came out with `/FontFile2` and `/FontName /Gill#20Sans#20MT`. Not checked: the button and the file picker were not clicked in a browser, so the toast and the font-list entry were not looked at.

**Work, in order:**

1. Detect which requested fonts are available and show a "requested → used" list. **Done.**
2. Map unknown fonts to the closest available family instead of a generic fallback. **Done 12 Dec 2026.**
3. Let the user load licensed font files locally through `FontFace`; keep them in memory, never upload or redistribute them. **Done 13 Dec 2026.**
4. Embed those loaded fonts in PDF export rather than substituting base-14. **Done 13 Dec 2026.**

**Done when:** no font substitution happens without being listed, and a loaded font renders and exports identically to the editor.

**Touches:** `src/export/pdf.ts`, `src/model/types.ts`, `src/components/`, font-loading UI.

### 7. Handle text fit instead of clipping — M

**Status:** done 12 December 2026. `fitText` in `src/format/textRender.ts` bisects the largest scale between 50% and 100% that keeps the laid-out text inside the frame, with no tolerance, then returns the scaled object, paragraphs and layout plus whether the text still clips. The PNG and PDF exporters paint from that result, and the editor view scales the same way from the same measurement, so screen and print agree. Text is never enlarged. The import report replaced its 7 clipped-frame notes with 9 shrink notes ("Text was shrunk to N% of its set size"), and a frame that still overflows at 50% is named as clipping. Publisher's own autofit setting is not read from the file: every frame that overflows is fitted, which is the safer of the two choices. Horizontal overflow is measured by `bun run fitcheck`, and the text still shrinks rather than reflowing a frame. Checked with `bun test` (5 cases, including the floor and the untouched source object) and the `--self` diff on `SampleNewsletter.pub`, plus a before/after look at the page-1 render.

**Why:** Publisher's autofit shrinks text to fit; Presswork clips at the frame edge (`overflow: hidden`, plus clipping in both exporters). Clipped text is invisible data loss.

**Work:** implement shrink-to-fit within the frame, honour Publisher's autofit mode where it can be read, and badge frames where content still overflows.

**Done when:** no corpus file loses a line of text without a visible warning.

**Touches:** `src/format/textRender.ts`, `src/components/PageView.tsx`, `src/export/pdf.ts`, `src/export/png.ts`.

**Next after this:** step 10, toughen the parser for real-world files. The reported loss that remains is horizontal: a frame wider than the page still cuts its text at the page edge.

### 8. Rebuild tables as tables — done (grid 12 Dec 2026; fills, rules and merged cells 17 Dec 2026) — L

**Why:** tables used to become paragraphs, losing cell borders, column widths and alignment. Common in newsletters and price lists, and very visible.

**Status:** a table record now becomes a `table` object with the grid it stores: column widths and row heights from the table record (chunk 0x10, block 0x6d, columns first), one cell per record from the cells chunk (0x63) with its grid corners and margins, and the story split into cells on its 0x0F separators, or at the cell ends its Quill `TCD` chunk lists when the file has no separators. Cell text keeps its fonts, sizes, alignment, spacing and indents. The stored sizes are scaled to the table frame, so the editor, PNG and PDF share one grid through `src/format/tableLayout.ts`. Cells are top-anchored, the four cell margins become one padding value because the model stores one, and a table with more than 2,000 cells is treated as damage. When the cell text cannot be paired with the cells, the old flattened-text fallback runs and is reported. Checked 12 December 2026: `bun test` 38 pass (5 new table cases over the Contents reader and the import), build clean, and a stored 3 × 3 table in the built app drew eight cells with the merged cell two columns wide; typing in a cell reached the saved draft. An auditor run found and I fixed two real faults: a cell without a style crashed the PNG export, and 0x0F could reach ordinary flowed text.

**Added 17 December 2026:** cell fills, cell rules and merged cells are read. `tests/format/table.test.ts` checks them against real Publisher files, and the four table fixtures differ from Publisher's PDFs by 0.39–0.52% per page (29 December 2026).

**Work left:** compare against a Publisher-exported PDF of a table-heavy file. (TCD cell ends are already used when a file has no cell separators.)

**Touches:** `src/model/types.ts`, `src/format/pub/`, `src/format/tableLayout.ts`, `src/components/`, exporters.

### 9. Render TIFF/WMF/EMF pictures — done 13 Dec 2026 — L

**Why:** browsers cannot draw these formats. Step 3 left a labelled placeholder at the frame, so nothing disappeared without a trace; this step is only about drawing the picture itself.

**Status:** `src/format/pictures/` holds a small reader that needs no canvas and no network, so it runs identically in the tab, the import worker and `bun test`. `pictureSource` sniffs the real bytes and returns a data URL the editor, the PNG export and the PDF all take, plus a sentence for the report when something was lost.
  - **TIFF**: strips only, 1/2/4/8/16-bit samples in the file's own byte order, palette, grey, RGB and CMYK, uncompressed, LZW, PackBits or deflate, and predictor 2. Tiled, planar, fax-coded and JPEG-coded files are refused with a sentence that names the reason.
  - **WMF and EMF**: the records are drawn into pixels by one shared painter (`metafile.ts`): pens, brushes and object handles, the window-to-device mapping, polygons, polylines, rectangles, rounded rectangles, ellipses, saved and restored states. A WMF inside a picture record is zlib-compressed behind a 34-byte metafile header, which `escher.ts` now unpacks.
  - **Not drawn, and said so**: text inside a metafile (needs a font) and a bitmap inside one. PICT keeps its placeholder.
  - **Size**: a picture is drawn at 2 px per point, capped at 1024 px, which is 144 ppi in print — enough for clip art, coarse for a photo that arrived as a WMF.
  - **Checked 13 Dec 2026**: `tests/pictures.test.ts` (21 cases: zlib round trip both ways, the PNG writer read back, a WMF polygon and a hairline, a placeable header, an overstated point count, the EMF brush, TIFF uncompressed/PackBits/LZW with its width change/palette/16-bit byte order, refusals, and a compressed WMF inside a picture record); `bun test` 97 across 15 files, build clean. In headless Chrome on `SampleNewsletter.pub` the report reads 10 pictures and 0 placeholders where it read 10 placeholders, the editor draws them, and the exported PDF carries them as RGB images with soft masks at 144 ppi (page 1 and page 4 were looked at).
  - **Not proven against a Publisher file**: no EMF or TIFF has come out of a real `.pub` (WMF has, in both Apache POI samples); the committed picture fixtures are a Word/POI metafile and libtiff files. The audit that ran before the commit tested real TIFF files from ImageMagick: 8-bit in every compression and byte order, plus 16-bit big-endian, decoded exactly; its finding that 16-bit little-endian (the Windows default) came out as colour noise is fixed here.

**Work left:** ~~read text and bitmaps inside a metafile; PICT; a real EMF and a real TIFF from a Publisher file~~ — metafile text, inline bitmaps and PICT v2 landed 17 December 2026 (see handoff).

**Touches:** `src/format/pub/index.ts`, `src/format/pub/escher.ts`, `src/format/pictures/`.

### 10. Toughen the parser for real-world files — done 12 Dec 2026 — M

**Why:** real files can be tens of megabytes with malformed or unusual records. A frozen tab destroys trust faster than a missing font.

**Work:** parse in a Web Worker with progress and a timeout; wrap per-object conversion so one bad record cannot abort a page; replace the silent `page.objects.length > 1500` break with a reported limit; fuzz the OLE/Contents readers.

**Done when:** a large or damaged file either imports with warnings or fails with a clear message, and never freezes the UI.

**Touches:** `src/format/pub/`, `src/format/cfb.ts`, `src/App.tsx`.

**Status:** the parser runs in a Web Worker with per-page progress and a 90-second cutoff, so the tab keeps painting. One bad record is skipped and reported by frame instead of aborting the page; the 1,500-object page cap is reported and now trips at the limit; the Escher group walk and linked-frame chains are guarded. Checked 12 December 2026: 32 tests pass, build clean with a separate worker chunk, the newsletter imports through the worker with the same 9 placeholders and 19 issues, a file cut to 3,000 bytes fails with a named truncated stream, and a file cut to 150,000 bytes imports with three named damaged streams. The worker has no DOM, so the page adds the shrink and font notes; web fonts load only in the page, which could change flow for text set in one of them.

**Continued 12 December 2026.** The timeout path and a many-page document are now exercised. `tests/importWorker.test.ts` drives the main-thread half against a stand-in worker: a worker that never answers is stopped and named ("Reading slow.pub was stopped after 0 seconds; the file may be damaged or too large."), a finished import stops the worker and keeps the document, and an error reply rejects with the sentence the worker sent. `bun test` is 43 passing, build clean with the worker still a separate chunk. For size, a synthetic model of 3,000 pages × 100 shapes builds in 476 ms, so the parser was never the risk; the editor was. The page pane drew a full `PageView` for every page, and 2,000 pages × 100 objects mounted 616,016 DOM nodes and 87 MB of HTML in 3.2 s. `PagePane` now draws a thumbnail when it comes within 600 px of the page list and keeps it afterwards: the same 2,000 pages mount in 99 ms and 12,016 nodes, and scrolling to page 1,201 draws the pages there (measured in headless Chrome with a synthetic document, not a real large file). The OLE and Contents readers are fuzzed now. `tests/format/fuzz.test.ts` mutates a copy of the sample's bytes with a fixed pseudo-random sequence, eight cases in ten aimed at the container header, the allocation table, the directory or the Contents stream. 120 cases over `SampleNewsletter.pub` (291,840 bytes): 87 imported as usable documents, 33 failed with a sentence a user can read, 16 distinct messages, the slowest case 7 ms. The messages name the damage, for example `This Publisher file is damaged and cannot be opened. Stream "Contents" is truncated: its mini stream holds 0 of 272 bytes.` and `Contents: the chunk directory offset 0xa4129fe3 is past the end of the stream (0x....)`. A second run fuzzes the synthetic seed a clean checkout gets (40 cases: 34 imported, 6 named failures), so CI covers the same rules, and two more cases hold the sequence fixed and check that an empty and a tiny file each fail with one sentence. A hang cannot be interrupted inside the process, so it fails the suite through the test timeout instead of a named case. Also fixed on the way: the shared Contents builder moved to `tests/format/synthetic.ts`, and the full suite is 47 tests across 10 files. No real `.pub` with thousands of pages has been imported, and no mutation test proves the readers are correct — only that damage does not crash them.

### 11. Finish the handoff path — mostly done 13 Dec 2026 — L / M

**Why:** the result has to leave Presswork usefully.

**Work:** if the output is print, embed fonts in PDF, add bleed/crop marks and a page-range option (all done; PDF output remains RGB). If the coworker will keep editing, add File System Access "Save" in place plus autosave/recovery (done; a real picker click is still untested).

**Done when:** a user can go from `.pub` to a reviewed PDF, or from `.presswork` back to the same file, without workarounds.

**Status:** started 12 December 2026; the four parts (embedded fonts, page range, bleed/crop marks and save in place) are in. `exportPdf` takes a list of 1-based pages, a bleed in points and crop marks. With a bleed the paper is the trim size plus the bleed on every side, the design is drawn inside it, the page colour runs to the paper edge, and shapes and pictures that reach the trim edge grow into the bleed so a trimmed sheet shows no white sliver; text frames and tables keep their box. Crop marks sit in the bleed area, 2 mm off the trim edge, and need a bleed of 4 mm or more. File, Export as PDF (and ⌘P) now opens a dialog for the page choice, the bleed and the marks; it remembers the last bleed. Save writes back to the file the user picks through the File System Access API (Chrome, Edge) and downloads as before where there is no picker; a cancelled picker saves nothing and says nothing. Checked in headless Chrome on `SampleNewsletter.pub`: all pages 6 at 595.3 × 841.9 pt, page 2 alone 1 page at the same size, page 2 with a 3 mm bleed 612.3 × 858.9 pt, pages 2–3 with a 5 mm bleed and marks 623.3 × 869.9 pt. A synthetic page with a block on the trim edge drew that block into the bleed corner, left the inside block unmoved and showed the four corner marks (rasterised and looked at). Build clean. Save in place now has automated coverage: `createSaver` in `src/lib/files.ts` holds the file handle, so the logic is no longer buried in a React callback, and `tests/saveInPlace.test.ts` stands in for the picker with a fake `window.showSaveFilePicker`. Six cases: two saves write the same file once each (one picker call, two writes, each with that save's bytes); a cancelled picker writes nothing, leaves the document unbound and asks again next time; a cancel reported as `AbortError` is treated the same; a browser with no picker downloads instead, and keeps downloading; a failed write drops the file so the next save asks again; `reset` unbinds. Still open on the picker: no real click has been made in a browser, so the permission prompt and a file actually replaced on disk are untested.

**Fonts are embedded.** `src/export/pdfFonts.ts` carries the app's own families in the PDF: Inter, Playfair Display, Source Serif 4, Archivo Black and Space Mono, as the static TrueType files in `public/fonts` (12 faces used for PDF, 2.06 MB; the stylesheet now declares 15 screen faces; SIL OFL 1.1, listed in `THIRD_PARTY_NOTICES.md`). The exporter collects the families the document asks for, fetches the files from its own origin once per tab, and adds them to the PDF; a run in one of those families is drawn with `setFont(family, style)`, and a style the family does not ship falls back to the nearest one it has (bold italic to bold, an absent italic to the upright face). A family the app does not ship maps to the closest shipped family (step 6), whose bytes are embedded in the PDF, and a font file the user loads is embedded too; only a face the screen did not paint falls back to a base-14 face. Checked 12 December 2026: `tests/pdfFonts.test.ts` (5 cases) builds a real PDF and reads it back (`/FontName /Inter`, `/FontFile2`, no embedded program for Arial), the fallbacks, and that every shipped file is present and is TrueType; `bun test` is 58 across 12 files; build clean with the fonts copied to `dist/fonts`. In headless Chrome a page using all six families produced a 186 kB PDF whose `pdffonts` line lists twelve embedded CID TrueType faces, and I looked at the render: Inter, Playfair italic and bold, Source Serif, Space Mono and Archivo Black draw as themselves, and Arial falls back. One fault was found and fixed on the way: jsPDF gives a custom face no width for the space character, so a line of Source Serif came out as `SourceSerifregular.`; the exporter now draws a run as words with a pen move between them, at the layout's own x, so the text extracts with its spaces (`Source Serif regular.`), renders with them, and each word stays where the editor put it: on a line of Source Serif the layout's word starts (64.0, 96.7, 143.1, 196.8 pt) and the PDF's word boxes (64.0, 96.688, 143.072, 196.832 pt) agree within 0.1 pt. jsPDF still advances the pen inside a word by its own widths; that is the only place the two can differ. The same run through the sample newsletter, whose fonts are not shipped, still renders correctly from the closest shipped families. Still open: the PDF is RGB, not CMYK; and jsPDF writes an Identity-H CMap that poppler warns about (`Unknown character collection 'Adobe-Identity-H'`) while still rendering the text.

## Suggested sequence

`1 → 2 → 7 → 10 → 8 → 11 → 9` (items 3, 4, 4a and 5 done 4–5 Dec 2026; 7, 10 and 8 done 12 Dec 2026; step 6 is finished, its last part on 13 Dec 2026)

Step 1 is still waiting on files; the rest can proceed on the POI samples. Steps 11 and 6 are done (including licensed font files loaded and embedded). Step 8's remaining half — cell fills and rules — needs a real table file more than it needs code.

## Ranked ideas beyond the fidelity work

These ideas grow from what Presswork already is: an honest layout tool that runs on your own computer and speaks the language of print. **None of them is built.** Sizes use the scale above (**S** = hours, **M** = 1–3 days, **L** = 1–2 weeks).

| # | Idea | Size | Why it ranks here |
| --- | --- | --- | --- |
| 1 | Preflight for your own page | S–M | Runs the import report's checks on the document you made, so export can be trusted. That trust is the app's promise. |
| 2 | Guesses shown on the page | S | The report data already exists. A badge on each guessed or replaced object teaches what the file lost, in place. |
| 3 | Live fields in text frames | S–M | Publisher had fields. Imported page numbers arrive as dead text today. |
| 4 | Palette from the document | S | The colour picker already exists. This keeps one document coherent and warns about low contrast. |
| 5 | Paste from Word with structure | M | The user comes from Microsoft Office and pastes from Word all the time. It extends the import story. |
| 6 | Fill a template from a spreadsheet | M–L | Publisher's mail merge, the biggest idea here. It needs a text frame that can hold placeholders first. |

**1. Preflight for your own page.** A check before export, as a print shop does it. It lists text that overflows its frame, pictures placed larger than their pixels, colours that will not print, margins and bleed that are too tight, and empty pages. Reuses the report dialog and the overflow check.

**2. Guesses shown on the page.** Put a small badge on each object the importer guessed or replaced: "margins estimated", "picture skipped", "cell rules missing". Click it to read the reason. Today the user reads a list and then hunts for the object.

**3. Live fields in text frames.** Page number, page count, date and document title as fields. They update per page and on export. Master furniture such as page numbers becomes live again instead of fixed text.

**4. Palette from the document.** Collect the six colours the document uses most, offer them as swatches, and warn when text and background sit too close in tone.

**5. Paste from Word with structure.** Keep headings, bold, lists and paragraphs when text is pasted, and map the styles onto the document. The user brings text from Word; this meets them there.

**6. Fill a template from a spreadsheet.** Load a CSV, map its columns to text frames, preview one page per row, and export one PDF. This is Publisher's mail-merge workflow: price lists, name cards, invitations. The business-card template is one step away.

Two cautions. Preflight should use the export dialog's own bleed, crop-mark and page choices so it checks the same output that will be written. The spreadsheet fill needs placeholders inside text frames before it is worth starting.

## Deliberately not next

- **`.pub` export.** Very high effort and legally/technically risky; PDF is the practical handoff.
- **WordArt and pixel-exact exotic shapes.** Low frequency, high cost.
- **Collaboration, accounts or cloud storage.** The local-only design is a feature.
- **Expanding the bundled font list further.** Substitution is disclosed and local font loading exists; more bundled families add weight without a known need.
- **Mobile editing.** The canvas and ribbon assume a desktop pointer.

## Open questions

1. Which Publisher versions produced the coworker's files?
2. Are they printed, emailed as PDFs, or edited further?
3. Which fonts do they use, and are they licensed for local use?
4. How many pages and objects do typical files have?
5. Can the files and Publisher PDFs be shared, or do they need anonymising?

## Architecture map

| Path | Responsibility |
| --- | --- |
| `src/format/cfb.ts` | OLE2 / compound-file reader |
| `src/format/pub/contents.ts` | Publisher page and shape structure |
| `src/format/pub/quill.ts` | Text stories and character/paragraph runs |
| `src/format/pub/escher.ts` | Geometry, fills, pictures |
| `src/format/pub/index.ts` | Import orchestration, report, model building |
| `src/format/pictures/` | TIFF, WMF and EMF readers and shared painter |
| `src/format/textRender.ts` | Shared text layout, metrics and shrink-to-fit for screen, PNG and PDF |
| `src/format/tableLayout.ts` | Table grid and cell boxes, shared by screen, PNG and PDF |
| `src/format/localFonts.ts` | Local TrueType font loading, kept in memory for the session |
| `src/export/pdf.ts` | PDF export with embedded fonts, page ranges, bleed and crop marks |
| `src/export/pdfFonts.ts` | Embeds bundled and user-loaded fonts in the PDF |
| `src/export/png.ts` | PNG export of the current page |
| `src/format/project.ts` | `.presswork` serialise/parse with normalisation |
| `src/lib/files.ts` | Size limits, image compression, save in place |
| `src/state/useEditor.ts` | Document state, history, autosave and recent projects |
| `src/components/` | Start screen, ribbon, canvas, pages, inspector, dialogs |
| `public/` | Icons, manifest, self-hosted fonts, privacy statement and What's new pages |
| `tests/` | Unit tests (`bun test`) |
| `.github/workflows/deploy.yml` | Run tests, build and publish to GitHub Pages |

## Picking this up in a new session

1. Open `~/projects/dotpub` and run `git pull`.
2. Run `bun install && bun run dev`.
3. Read this file, `docs/plan.md` and `docs/handoff.md`, then `src/format/pub/index.ts`.
4. Ask for the corpus before changing importer behaviour.
5. Record what a change fixed against a fixture, not against a hand-made sample.
