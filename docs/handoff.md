# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | | |
| --- | --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief), Phase 2a (diff harness), Phase 2b (parser tests), step 7 (shrink-to-fit), step 10 (parser toughness, continued 12 Dec), step 8 (rebuild tables), step 11 (bleed, page ranges, save in place, embedded fonts), step 6's closest-family mapping (12 Dec), step 6's loaded font file (13 Dec), step 9 (TIFF, WMF and EMF pictures, 13 Dec) |
| Next | No numbered step is left. Step 1's corpus gates the rest (a real EMF, a real TIFF, a table file, a non-empty master page). The small follow-ups that need no new file are named below. |

## Rules for one step

1. Read this note and `ROADMAP.md`. Check that the tree is clean.
2. Run the smallest check: `bun run build`, plus `bun test` or a browser check.
3. If the step touches import or export, run the auditor before the commit.
4. Commit, push, and wait for CI to pass.
5. Update the step status in `ROADMAP.md` and rewrite this note. Then stop and
   clear context.

## Check: shrink-to-fit, editor against PNG

- `bun run fitcheck <file.pub>` (`scripts/fitCheck.ts`, `scripts/fitCheckPage.ts`)
  mounts the real `PageView` in headless Chrome at scale 1, measures every text
  frame (not only the ones that shrink), and writes `fit-report.txt` plus
  `editor-vs-png.png` (editor frame beside the same frame cropped from the PNG)
  to `fixtures/diff/<name>/fit/`. It exits 1 when the editor wraps more lines
  than the PNG, is more than 1.1 pt taller than the box, or draws text past the
  frame's right edge.
- **Width is measured too.** The DOM half reads the right edge of every text
  line against the frame's own padding edge, and the canvas half reads the
  canvas line ends against the frame box. The body's own edge is not enough: a
  flex item does not shrink below its longest word, so the body can grow past
  the frame, and the frame's `overflow: hidden` then cuts the end of the line.
  A line more than 1 pt past the edge is a wide line, listed with its numbers,
  and it fails the check.
- **The "too narrow" list is gone.** It used to call a shrunk frame too narrow
  when its widest line reached within 1 pt of the column with height to spare.
  That was a guess. The test it needed is a slightly larger size: at 2% larger
  the height already overflows, because `fitText` picks the largest size that
  fits, so for text the layout can wrap the width alone never sets the size.
  Only a glyph wider than its column does, and shrink-to-fit now handles that
  case itself (next bullet). Asked with no wrapping instead,
  the probe named 7 of the 9 shrunk frames, with numbers such as 321.9 pt of
  text against a 96.6 pt column and 30.2 pt of height in a 70.8 pt frame, and a
  whole paragraph is not a line. So the check no longer claims a width cause.
  `tests/format/textFit.test.ts` holds the larger-size test.
- **What a width fault looks like now.** Both sides break a long word: the
  canvas by chunks, and the browser through `overflow-wrap: anywhere` on
  `.text-body`. So the only line that passes the edge is one glyph wider than
  the column, and neither side can break a glyph. The decision and the report
  live in `src/format/fitReport.ts` (`PAST_EDGE_PT`, `isCut`, `canvasPast`,
  `fitReport`), so `scripts/fitCheck.ts` and `bun test` run the same path:
  `tests/format/fitReport.test.ts` builds a frame whose glyph is wider than its
  column, and the report says "Wide lines: 1 frame(s)" with exit code 1. The
  other two cases cover a cut seen only in the editor DOM and a line just
  inside the edge, which must leave the check at exit 0. No file in hand has
  such a line, so the failure path has run on made-up frames and in the sample's
  clean case, never on a real `.pub` that has a wide line.
- **Shrink-to-fit reads the width too.** `fitText` counts a size as fitting only
  when the laid-out text is no taller than the box and no line ends more than
  `PAST_EDGE_PT` (1 pt) past the frame's right edge, so a glyph wider than its
  column shrinks until it sits inside instead of being cut at the edge. The
  search is the same bisection with one more test in it, so it still picks the
  largest size that fits both ways. `tests/format/textFit.test.ts` covers a "W"
  in a 20 pt column: at one size it shrinks and stays inside, and 2% larger
  puts it past the edge again; at a size 5 times the column no smaller font down
  to the 50% floor holds it, so it comes back clipped and the check names the
  frame as a wide line. The
  editor, PNG and PDF all paint from this one result, so they shrink together.
- On `SampleNewsletter.pub` (13 Dec 2026) 58 text frames were measured, no line
  is drawn past its frame, and the check exits 0.
- `SampleNewsletter.pub` has 9 shrunk text frames and 1 shrunk placeholder. All
  10 keep the PNG's line count: 54% → 46.2, 80% → 23.2, 81% → 70.8, 76% → 39.5,
  89% → 62.3, 88% → 25.4, 95% → 34.2 (pages 2 and 3), 92% → 19.6, and the
  placeholder at 62% → 9.3. Nine match the canvas height;
  the page-4 6.4 pt text frame is 1.0 pt taller (20.6 against 19.6) from the
  browser rounding its two line boxes. It has the same two lines as the PNG;
  the check names that frame as `+1.0` instead of hiding it behind a tolerance.
- Before the fix, 4 of them wrapped to an extra line in the editor and clipped
  while the PNG kept one line: the page-1 headline (79.2 against 39.6 pt),
  "Strictly Jazz" (51.0 against 25.5) and the two captions (45.9 against 34.5).
- Cause: the browser rounds each glyph advance to 1/64 px when it lays out HTML,
  so a 445 pt line can be about half a point wider on screen than on the
  canvas. The layout wrapped exactly at the column and the editor needed a
  hair more.
- Fix: `layoutText` now wraps `0.5 pt + 0.1% of the column` inside it, while
  line widths, centring and justification still use the full column. That is
  not a proof that the canvas never wraps later than the browser; it covers the
  measured rounding with a margin. Fit sizes moved by at most 1 point on the
  sample (81 → 80, 89 → 88, 96 → 95) and the page-1 self-diff moved 2.94 →
  2.97%; no page changed otherwise. A unit test holds a line that exactly fills
  the column to two lines.
- Still true: line breaks can differ by a word between the PNG and the editor,
  because the browser owns the editor's breaks.
- This check imports with `importPub` on the page. The app imports in the
  worker, which measures with `OffscreenCanvas`; the app check below covers that
  path, but this gate does not compare the two documents.
- Re-run 12 December 2026 on `SampleNewsletter.pub`: exit 0, the same 10 shrunk
  frames, nine at their canvas height and the page-4 caption frame `+1.0`.

## Last step: 11, finish the handoff path (done 12 Dec)

Step 11 was done in four parts, in this order: bleed and crop marks, the page
range and the export dialog, save in place, and — the last part — embedded
fonts. The font part is described near the end of this section, after the
picker note.

- **PDF options.** `exportPdf(doc, { pages, bleed, cropMarks })` takes 1-based
  page numbers, a bleed in points and trim marks. The paper becomes the trim
  size plus the bleed on every side and the design is drawn inside it. The page
  colour fills the whole paper, and shapes and pictures within 0.5 pt of the
  trim edge grow outward by the bleed; a text frame and a table keep their box,
  so their text and rules do not move. Marks sit 2 mm off the trim edge and need
  a bleed of 4 mm or more. `bleedBox`, `drawCropMarks` and `pagesToDraw` in
  `src/export/pdf.ts` hold that logic.
- **Dialog.** `ExportPdfDialog` in `src/components/Dialogs.tsx`: All pages / This
  page / Range, a bleed in mm, a crop-mark switch that only appears once the
  bleed allows it, and a footer with the page count and the resulting page box.
  File → Export as PDF and ⌘P open it; the last bleed is remembered in
  `pdfDefaults` in `src/App.tsx`.
- **Save in place.** `canSaveInPlace`, `chooseSaveFile` and `saveToHandle` in
  `src/lib/files.ts` write through the File System Access picker. `save()` in
  `App.tsx` asks once, then replaces that file; a cancelled picker saves nothing
  and says nothing; a failed write drops the handle so the next save asks again.
  Without a picker (Safari, Firefox) it downloads as before. The handle is reset
  on new, open, import, template and draft restore, so a document never
  overwrites another document's file.
- **Checked** in headless Chrome on `SampleNewsletter.pub`: all pages 6 at
  595.3 × 841.9 pt; page 2 alone 1 page; page 2 with a 3 mm bleed 612.3 ×
  858.9 pt; pages 2–3 with a 5 mm bleed and marks 623.3 × 869.9 pt. A synthetic
  page with a block on the trim edge drew it into the bleed corner, left the
  inside block unmoved, and showed all four corner marks in the raster. The
  dialog was rendered with the real stylesheet and looked at. Build clean, 43
  tests pass.
- **Save in place tests.** `createSaver` in `src/lib/files.ts` now holds the
  file handle, so the rule is a plain function instead of a React callback.
  `tests/saveInPlace.test.ts` (6 cases) stands in for the picker with a fake
  `window.showSaveFilePicker`: two saves write one file once each (one picker
  call, two writes, each with its own bytes); a cancelled picker writes nothing,
  leaves the document unbound and asks again next time (a `null` answer and an
  `AbortError` both count); a browser with no picker downloads instead; a failed
  write drops the file so the next save asks again; `reset` unbinds it.
- **Fonts are embedded.** `src/export/pdfFonts.ts` lists the 12 faces that ship
  with the app (Inter, Playfair Display, Source Serif 4, Archivo Black, Space
  Mono; the static TTFs in `public/fonts`, SIL OFL 1.1, 2.06 MB). The exporter
  collects the families the document names, fetches those files from its own
  origin once per tab, adds them with `addFileToVFS`/`addFont`, then draws each
  run with `setFont(family, style)`. A style the family does not ship falls back
  to the nearest it has: bold italic to bold, an absent italic to the upright
  face. Every other family still goes to base-14, because a browser cannot read
  the bytes of an installed font.
- **The space fault.** jsPDF gives a custom face no width for the space
  character, so a line of Source Serif first came out as `SourceSerifregular.`.
  A run is now drawn word by word with a pen move between words, each word at
  the layout's own x (`drawSegmentedRun` in `src/export/pdf.ts`), so the text
  extracts and renders with its spaces and a line does not drift: with the font
  files registered, the layout's word starts on a line of Source Serif
  (64.0, 96.7, 143.1, 196.8 pt) and the PDF's word boxes (64.0, 96.688,
  143.072, 196.832 pt) agree within 0.1 pt. jsPDF still advances the pen inside
  a word by its own widths, which is the one place the two can differ.
- **Checked:** `tests/pdfFonts.test.ts` (5 cases) builds a real PDF in `bun test`
  and reads it back: `/FontName /Inter` and `/FontFile2` present, no embedded
  program for Arial, the style fallbacks, and every shipped file present and
  TrueType. `bun test` is 58 across 12 files; build clean, fonts copied to
  `dist/fonts`. In headless Chrome, a six-family page exported 186 kB with
  twelve embedded CID TrueType faces (`pdffonts`: emb yes, uni yes); I looked at
  the render, where each family draws as itself and Arial falls back. The sample
  newsletter, whose fonts are not shipped, still renders correctly from base-14.
- **Not checked:** a real picker click in a browser, so the permission prompt and
  a file replaced on disk are untested. The PDF is RGB, not CMYK, and poppler
  warns `Unknown character collection 'Adobe-Identity-H'` over jsPDF's CMap while
  still rendering the text. Nothing has been compared against a printing shop's
  needs.
- **Also added:** a `p.report-hint` style, which the import report dialog was
  already using without one.

## Earlier step: 10, parser toughness (continued)

- The two gaps step 10 named were the timeout path and a document with
  thousands of pages. Both are now exercised; the parser needed no change.
- `tests/importWorker.test.ts` (new, 3 cases) drives `importPubInWorker` against
  a stand-in worker, because the real one cannot run here: a worker that never
  answers is stopped by the timer and rejects with "Reading slow.pub was stopped
  after 0 seconds; the file may be damaged or too large."; a `done` reply stops
  the worker and keeps the document; an `error` reply rejects with the sentence
  the worker sent. `bun test` is 43 passing.
- Size: a synthetic 3,000-page × 100-shape model builds in 476 ms, so the
  importer is not the risk. The page pane was. It mounted one `PageView` per
  page: 2,000 pages × 100 objects gave 616,016 DOM nodes, 87 MB of HTML and
  3.2 s to mount.
- Fix: `ThumbPreview` in `src/components/PagePane.tsx` draws a page when it
  comes within 600 px of the page list and keeps it after that. The same 2,000
  pages now mount in 99 ms and 12,016 nodes, and a scroll to page 1,201 draws
  the pages around it.
- Measured in headless Chrome with a document built by `buildDocument` and the
  real `PagePane`, not with a real `.pub` of many pages. The visible thumbnails
  still draw; the ones below the list draw as they approach it.
- Fuzz: `tests/format/fuzz.test.ts` mutates a real file's bytes with a fixed
  pseudo-random sequence (120 cases on `SampleNewsletter.pub`, eight in ten
  aimed at the header, the allocation table, the directory or the Contents
  stream). Each case must import as a usable document or fail with one sentence
  a user can read; a runtime fault or a case over 4 s fails the test. Result:
  87 imported, 33 named failures, 16 distinct messages, slowest 7 ms. A second
  test fuzzes the synthetic seed a clean checkout gets (40 cases: 34 imported,
  6 named failures), a third holds the sequence fixed, and a fourth checks an
  empty and a tiny file. `bun test` is 47 tests across 10 files. A hang cannot be interrupted
  inside the process, so it surfaces as the test timeout, not as a named case.
- Still not done in this step: a real `.pub` with thousands of pages, and a
  check that the fuzz actually covers the OLE path often enough to matter
  beyond the counts above.

## Earlier step: 8, rebuild tables

- A Publisher 2002+ table no longer becomes one block of text. `contents.ts`
  reads the table record (Contents chunk type 0x10): rows in block 0x66,
  columns in 0x67, the cells chunk's sequence number in 0x6B, and the grid
  sizes in 0x6D (columns first, then rows; only the sizes are used, because the
  renderer scales them to the frame). The cells chunk (type 0x63) holds array
  block 0x02 with one record per cell: first and last row in 0x01/0x02, first
  and last column in 0x03/0x04, and the four text margins in 0x0A–0x0D.
- The cell text is one Quill story, in reading order, with a merged cell
  appearing once. `buildTable` in `src/format/pub/index.ts` splits it three
  ways, in this order: on 0x0F separators; at the cell ends the story's Quill
  `TCD` chunk lists (Publisher 2002+ files often have no separators); then one
  paragraph per cell. If none pairs with the cells it keeps the old flattened
  text and reports it.
- `TCD` is read in `quill.ts`: the count is stored one short, the ends start at
  0x0C, and every end but the last gains the two bytes of its closing paragraph
  mark. The chunk's id is the block index of its story, so `tableCells` is keyed
  that way and the importer matches it through `story.blockIndex`. Ends are byte
  offsets, so each becomes a character offset by halving it. `quill.ts` now keeps 0x0F so the split is possible, and both
  `storyToHtml` and the linked-frame flow strip it, so it can never reach
  ordinary text.
- New model kind `table` with `columns`, `rows`, `cells` (grid corner, spans,
  html, `TextStyle`), `fill`, `stroke` and `radius`. `src/format/tableLayout.ts`
  scales the stored grid to the frame and builds one text object per cell, so
  the editor, PNG and PDF lay a cell out with the same engine as a frame.
- The editor draws the grid as absolutely placed cells. Double-click the table
  to edit, click a cell to type in it, and the cell text is saved as you type;
  the whole edit is one undo step, recorded when the editing session ends.
- Report: a rebuilt table gets one note naming its size and the loss (cell
  fills and rules are separate shape records). A cell that shrinks or clips is
  reported once per table, because cells are measured on the page like frames.
  A table too damaged to pair with its text keeps the flattened note.
- Limits worth knowing: the four cell margins become one padding value (the
  model stores one), cells are top-anchored, and a table over 2,000 cells or
  64 columns is treated as damage. Cell fills and cell rules are **not**
  recovered; a table prints with its frame's own fill and line only.
- Checked: `bun test` 40 pass (7 new cases: the table record fields, a
  non-table shape staying null, the import pairing cell text with cells, the
  `TCD` split, the fallback, grid scaling, and the `TCD` reader), `bun run
  build` clean with the worker still a separate chunk. In the built app through `vite preview` I restored a stored document
  with a 3 × 3 table: eight cells drew at their own positions and sizes, the
  merged cell spanned two columns, header cells kept bold and prices right
  aligned, and typing in a cell reached the saved draft. No console errors.
- An auditor run found two faults that are now fixed: a cell without a style
  crashed the PNG export (`textObject` now always merges the default style, and
  `normalizeTable` fills a missing one), and 0x0F could reach linked-frame text.
  The auditor also produced a PNG and a PDF of a table; I did not open them.
- Not exercised: any real Publisher file with a table. The grid, the sizes, the
  cell list, the 0x0F split and the `TCD` cell ends are checked against
  synthetic bytes only.

## What is left of the handoff path

Step 11's goal is met for the app's own documents: a `.pub` becomes a reviewed
PDF, and a `.presswork` reopens as the same file. Three ends remain, and none of
them blocks the next step:

- The PDF is RGB, not CMYK.
- A family the app does not ship is drawn as the closest one it does and the
  report says so (step 6, 12 Dec). A licensed font file the user loads
  themselves is painted on screen and embedded in the PDF (13 Dec). One case
  stays approximate: a bold run in a family the user loaded only as regular
  draws the regular file, because the browser matches the nearest face.
- A picture that arrives as TIFF, WMF or EMF is drawn at 144 ppi, and text or
  a bitmap inside a metafile is skipped with a sentence (step 9, 13 Dec).
  PICT is still a placeholder.
- No real file-picker click has been made, so the permission prompt and a file
  replaced on disk are still untested. `tests/saveInPlace.test.ts` covers the
  rule with a stand-in picker.

## Last part done: 6, closest-family mapping (12 Dec)

A requested font the app does not ship is no longer drawn as a generic sans or
serif in the editor, nor as Helvetica, Times or Courier in the PDF. It is drawn
as the closest family the app does ship, and the import report says which.

- **The rule.** `src/model/fonts.ts` reads the shape from the name, in this
  order: mono to Space Mono, black or heavy to Archivo Black, display to Playfair
  Display, sans to Inter, serif to Source Serif 4, and Inter when the name says
  nothing. It is a rule of thumb, not a metric comparison of the two fonts.
- **Screen.** `fontStack` in `src/model/types.ts` puts the requested family
  first and the stand-in behind it, so an installed copy is still used as it is
  and only a missing one becomes the stand-in.
- **PDF.** `src/export/pdf.ts` embeds the stand-in and draws with it, so a
  family with no file is no longer a base-14 face. Only a stand-in whose file
  fails to arrive falls back that far.
- **Report.** `PubFontInfo` now carries `used` and `shipped` as well as
  `available`. The dialog heads the block "Fonts — requested vs used" and
  writes "not installed — Inter used instead" or "not shipped — Inter in the
  PDF", and the copied report says the same.
- **Measured on `SampleNewsletter.pub`:** Elephant, Franklin Gothic Book,
  Franklin Gothic Demi Cond, Franklin Gothic Medium Cond and Sylfaen → Inter;
  Rockwell Condensed and Times New Roman → Source Serif 4. Page 1 embeds Inter
  and Source Serif 4, three faces each, as CID TrueType (`pdffonts`: emb yes,
  uni yes) where it used to draw Helvetica and Times, and I looked at the
  render: every space is present. `bun run fitcheck` still exits 0 with the same
  10 shrunk frames and the same PNG line counts; two settle at 75% and 93%
  instead of 76% and 95%. `bun test` is 67 across 13 files, build clean.
- **A fault fixed on the way:** whitespace in a run is always a pen move now,
  not just a plain space, because Publisher leaves non-breaking spaces that
  jsPDF gives no width and closes up. A probe page that had not loaded the
  webfonts also showed why the gaps matter: canvas and embedded widths agree
  only when the fonts are loaded, which the real app does before it exports.
- **A face is embedded only when the screen painted with it.** The PDF puts
  each word at the x the editor's own canvas measurement gave it, so a shipped
  face that the screen never drew (a blocked, slow or offline webfont fetch)
  would be placed at positions measured for a different font, and two words can
  overlap. `faceOnScreen` in `src/format/screenFonts.ts` answers two questions,
  because either alone can lie: `document.fonts` has a loaded face for that
  weight and slant (a family installed on the machine paints from the installed
  copy, not from `public/fonts`), and the family changes the canvas width
  against every generic fallback (`document.fonts.check` calls an unknown
  family available, so the width is measured). The order matters and is the
  fault the check found in itself: asking the canvas first measures the
  fallback, because the face is only fetched when it is asked for. With no
  document, nothing was painted, so nothing is proven. `embedFonts` takes the
  check as its fourth argument and skips a face that fails it; `exportPdf`
  passes nothing, so the real check runs. A run left without an embedded face is
  drawn with base-14 and advanced by `drawnWidth` (jsPDF's own width plus
  character spacing) instead of the layout's, so a word cannot run into the word
  after it; an embedded run still advances by the layout's width.
- **Checked 12 December 2026** in headless Chrome, with the app's own stylesheet
  on the page: all 12 shipped faces answer true, and a page without the
  stylesheet answers false for every one. That second page exported a 3.9 kB PDF
  with no embedded font, where the same page with the stylesheet exported
  114 kB with three Inter CID TrueType faces. Both rendered, with every space
  and no word over another: the justified line's words end where the next
  begins.
- **Then:** step 6's last part, the loaded font file, was done on 13 December.
  See the next section.

## Then: 6's last part, a font file the user loads (13 Dec 2026)

A font nobody ships can now travel with the file. The user picks a licensed
font file in the toolbar, the screen paints with it, and the PDF carries it, so
a `.pub` set in that font prints as itself instead of as the stand-in.

- **Where it lives.** `src/format/localFonts.ts` reads the family and style from
  the file's own `name` table (typographic family first, then the older family
  name; the subfamily gives bold and italic), keeps the bytes in memory, and in
  a browser adds a `FontFace` for that family. The screen paints from those
  bytes and the PDF carries the same bytes, so the two cannot disagree. Nothing
  is uploaded, stored or written into a `.presswork` file: a new session loads
  the file again, which is what keeps a licence from passing on with a document.
- **What changes for a missing font.** `src/model/fonts.ts` remembers the loaded
  names, and `closestFamily` returns a loaded name before it reads the name's
  shape. A `.pub` that asks for Gill Sans MT uses the user's own copy as soon as
  it is loaded, and the report lists no substitution for it. `fontStack` then
  has no stand-in to put behind the family.
- **The PDF.** `embedFonts` takes the loaded faces as a fifth argument and
  writes their bytes straight in (`addFileToVFS`/`addFont`); a loaded face is
  tried before a shipped one of the same name. The screen guard still runs, so a
  file the screen did not paint is still left out. `exportPdf` passes
  `localFonts()`.
- **Only TrueType.** jsPDF can only write a TrueType program, so a `.woff`,
  `.woff2`, `.ttc` or an `.otf` with PostScript outlines is refused with a
  sentence that says why, before the screen paints with it. A file whose family
  cannot be read takes its file name instead.
- **The control.** The Home tab's font row has an upload button beside the
  colour swatch. A loaded family joins the font list, and the toast names it.
  A load also lays the document out again, without an undo step and without
  marking it unsaved, because the frames were fitted with the stand-in.
- **Checked 13 December 2026.** `tests/localFonts.test.ts` (5 cases; `bun test`
  is 76 across 14 files, build clean): the family and style read from four
  shipped files; a loaded name used as itself with no substitution; its bytes
  writing `/FontFile2` and `/FontName /Gill#20Sans#20MT` into a real PDF while
  the file loader is never asked for anything; a WOFF and an OTTO file refused
  with their sentences; and a second file of the same face replacing the first.
  In headless Chrome on a page served over HTTP, loading `Inter-Regular.ttf`
  under the name "Gill Sans MT" made the canvas measure 479.6 pt for a string
  the generic sans measures at 444.3 pt, the real `faceOnScreen` answered true,
  and an 85 kB PDF came out with `/FontFile2` and `/FontName /Gill#20Sans#20MT`.
- **Not checked:** the upload button and the file picker were not clicked in a
  browser, so the toast, the new font-list entry and the picker were not looked
  at. The guard answers true for a style the user did not load (a bold run over
  a regular file) because the browser matches the nearest face; the PDF then
  draws that file upright, which is a weight difference, not a word collision.

## Last step: 9, render TIFF/WMF/EMF pictures (done 13 Dec 2026)

A Publisher file's TIFF, WMF and EMF pictures are no longer placeholders. They
are read and drawn, so the editor, the PNG export and the PDF show the picture
itself. `SampleNewsletter.pub` now reports 10 pictures and 0 placeholders,
where it reported 10 placeholders.

- **Where it lives.** `src/format/pictures/` needs no canvas and no network, so
  it runs the same in the tab, in the import worker and in `bun test`:
  `zlib.ts` (inflate, deflate and the checksums), `raster.ts` (pixel buffer,
  scanline polygon fill in both fill rules, strokes, ellipse and rounded box,
  and a box downsample), `png.ts` (RGBA PNG writer, Sub filter), `metafile.ts`
  (the painter both vector formats share), `wmf.ts`, `emf.ts`, `tiff.ts`, and
  `index.ts` (`pictureSource`, the only entry point).
- **How a picture reaches the document.** `pictureSource(image, pixels)` sniffs
  the real bytes, not the record type: PNG, JPEG, GIF and BMP pass through as
  before; TIFF, WMF and EMF are decoded and written as a PNG data URL. It also
  returns one sentence for the report when something was lost, and a null URL
  when the picture was refused, so the placeholder and its reason still work.
- **TIFF.** Strips only; 1, 2, 4, 8 and 16-bit samples in the file's own byte
  order; palette, grey, RGB and CMYK; uncompressed, LZW, PackBits and deflate;
  predictor 2. Tiled or planar files, fax coding and JPEG coding are refused
  with a sentence that names the reason. LZW needs its early width change, and
  the test covers it.
- **WMF and EMF.** One painter draws both: pens, brushes and the file's object
  handles, the window-to-device mapping, polygons, polylines, polypolygons,
  rectangles, rounded rectangles, ellipses, saved and restored state. A WMF
  writes no handle with its records, so a handle is the lowest free slot; real
  records confirm the slots start at zero. An EMF names its own handle.
- **The compressed payload.** A metafile inside a picture record sits behind a
  16-byte identifier and a 34-byte metafile header, and is usually a zlib
  stream. `escher.ts` had the payload starting two bytes too late and never
  unpacked it; both are fixed, and a WMF that is stored uncompressed still
  works.
- **Size and quality.** A picture is drawn at 2 px per point and capped at
  1024 px, which is 144 ppi in print: enough for clip art, coarse for a photo
  that arrived as a WMF. The painter works at twice that and averages down, so
  edges are smooth; `SUPERSAMPLE` in `metafile.ts` is the one place that number
  lives. The nine WMFs of the sample add about 110 ms to a 40 ms import and
  about 0.2 MB of base64 to the document.
- **What is still not drawn, and says so.** Text inside a metafile needs a font,
  and a bitmap inside one is not decoded; either adds a sentence to the report
  while the rest of the picture draws. PICT keeps its placeholder.
- **Real files, not only our own bytes.** Five small files another program
  wrote are committed under `tests/fixtures/` with a note on their origin: three
  TIFFs from ImageMagick and libtiff (LZW with predictor 2, big-endian, and a
  2-bit palette) that must decode to the twelve colours the source picture
  held; a WMF from Apache POI's test data that must fill its black disc at the
  pixel its own records name, while thirty of its ellipses use a hollow brush
  and must stay empty; and an EMF from the same corpus that must draw its
  ellipses, rectangles and polygons in a black pen and a #b2b2b2 brush. The
  EMF case counts and spreads out the ink instead of naming one pixel, so a
  change in rounding cannot fail it for the wrong reason. The
  hollow-brush gap is fixed: the painter fills only a solid brush (style 0),
  leaves a hollow one empty, and reports a hatched or patterned one as lost.
- **What the real EMF showed.** The reader drew nothing from it, because most
  of its record numbers were off the [MS-EMF] table, it always started the
  record list at 88 bytes whatever the header's own size said, it read a
  pen's width and colour two fields late, and it read a point list's count and
  points at the wrong offsets. All four are fixed, and POLYPOLYGON and
  POLYPOLYLINE (and their 16-bit forms) are drawn too.
- **Checked 13 December 2026.** `tests/pictures.test.ts` (35 cases; `bun test`
  is 111 across 15 files, build clean): the zlib writer read back both ways and
  by Bun's own deflate; the PNG writer read back pixel for pixel; a WMF polygon
  filled with the brush it selects, a green hairline, a placeable header whose
  box does not start at zero, a record that overstates its point count, and a
  metafile with no window size refused instead of guessed; an EMF rectangle
  filled through its own handle; TIFF uncompressed, PackBits, LZW, palette and
  16-bit little-endian. In headless Chrome on `SampleNewsletter.pub`: the report
  reads 10 pictures and 0 placeholders, the editor draws all of them, and the
  exported PDF carries them as RGB images with soft masks at 144 ppi — page 1
  (the Statue of Liberty photo and three sketches) and page 4 (a faint circular
  sketch) were looked at in the raster.
- **The audit before the commit found four real faults, all fixed:** 16-bit
  little-endian TIFF (the Windows default) decoded as colour noise; a placeable
  WMF header was read as an offset, so a box that did not start at zero was
  refused; a WMF record that overstates its point count read into the records
  after it; and an EMF brush record read four bytes past its own end. It also
  said the painter's supersample factor was a hidden contract between three
  files, which is now one exported constant.
- **Not checked:** no real EMF and no real TIFF from a Publisher file. The EMF
  reader is exercised by one file from Apache POI's test data and by synthetic
  bytes, and the WMF reader by one POI file and by synthetic bytes, so their
  header and window rules are the least proven part of this step. The two small
  pictures beside "Strictly Jazz" on page 1 draw as a few faint lines; every
  record in them is drawn, and the only records this reader skips are the
  drawing-mode ones, so that is the artwork rather than a loss. There is still
  no Publisher PDF to say whether those paths were meant to be filled.

## Next step

Nothing numbered is left that does not need a new real file: step 1's corpus
is the gate for the rest (a real EMF, a real TIFF, a table file, a non-empty
master page). The items under "Small follow-ups" that need no new file are
the stale HTML in a frame being edited and the `tests/` typecheck.

## Small follow-ups worth folding into a later step

- Horizontal overflow now shrinks the text (`fitText` reads the right edge
  against `PAST_EDGE_PT`). The layout still never widens or reflows a frame, so
  a glyph past the edge at the 50% floor keeps clipping and the check says so.
- Cell fills and rules, and the TCD cell ends, wait on a real table fixture.
- While a frame is edited, `EditableText` keeps the HTML it captured at mount, so
  an inline heading size stays at the old value until blur. A table cell has the
  same rule.
- Blur does not end a table edit session; clicking the page does. Moving between
  cells keeps the session open.
- Nothing in `scripts/diffPage.ts` asserts that every text frame fits after
  import. The unit tests use a proportional stand-in for canvas measuring.
- `tsconfig.json` covers only `src`, so `tests/` is never typechecked.
- A picture decoded from a metafile is drawn at 144 ppi. Text and bitmaps
  inside a WMF or EMF are skipped and named; PICT is still a placeholder.
- **A picture saved by Publisher itself is still missing.** The sample's 8 WMFs
  and 1 JPEG are clip art and a photo, so the WMF and EMF readers are checked
  only against files other programs wrote (`tests/fixtures/`). Publisher does
  not run on macOS, so no page has been saved from it yet. To close this:
  select a page, or a group of shapes with clear line art (not a photo, which
  becomes a bitmap), right-click → Save as Picture → Enhanced Metafile, and
  save it as `publisher-page.emf`; if it is easy, do the same as
  `publisher-page.wmf`. Put both in `tests/fixtures/`, add a case to
  `tests/pictures.test.ts` that checks the records and the ink the file draws,
  fix what the file shows, and record the result here and in
  `tests/fixtures/README.md`.

## Still open

- No Publisher-exported PDF exists, so the diff harness has only produced
  plumbing numbers. The user must send the request in `fixtures/README.md`.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
