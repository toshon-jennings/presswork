# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | | |
| --- | --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief), Phase 2a (diff harness), Phase 2b (parser tests), step 7 (shrink-to-fit), step 10 (parser toughness, continued 12 Dec), step 8 (rebuild tables) |
| Next | Step 11, finish the handoff path (save in place, bleed, page ranges) |

## Rules for one step

1. Read this note and `ROADMAP.md`. Check that the tree is clean.
2. Run the smallest check: `bun run build`, plus `bun test` or a browser check.
3. If the step touches import or export, run the auditor before the commit.
4. Commit, push, and wait for CI to pass.
5. Update the step status in `ROADMAP.md` and rewrite this note. Then stop and
   clear context.

## Check: shrink-to-fit, editor against PNG

- `bun run fitcheck <file.pub>` (`scripts/fitCheck.ts`, `scripts/fitCheckPage.ts`)
  mounts the real `PageView` in headless Chrome at scale 1, measures the text
  body of every frame that shrinks, and writes `fit-report.txt` plus
  `editor-vs-png.png` (editor frame beside the same frame cropped from the PNG)
  to `fixtures/diff/<name>/fit/`. It exits 1 when the editor wraps more lines
  than the PNG, or is more than 1.1 pt taller than the box.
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

## Last step: 10, parser toughness (continued)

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
- Still not done in this step: fuzzing the OLE and Contents readers (the tests
  use hand-cut bytes), and a real large file.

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

## Next step: 11, finish the handoff path

Goal: a `.pub` becomes a reviewed PDF, or a `.presswork` reopens as the same
file without workarounds. Start with `ROADMAP.md` section 11, then
`src/lib/files.ts` (save currently downloads a new file each time) and
`src/export/pdf.ts` (RGB and base-14 fonts today; no bleed, crop marks or page
range).

## Small follow-ups worth folding into a later step

- Horizontal overflow is not fitted and not reported. A line wider than its
  frame is cut at the right edge; page 1's subhead shows it.
- Cell fills and rules, and the TCD cell ends, wait on a real table fixture.
- While a frame is edited, `EditableText` keeps the HTML it captured at mount, so
  an inline heading size stays at the old value until blur. A table cell has the
  same rule.
- Blur does not end a table edit session; clicking the page does. Moving between
  cells keeps the session open.
- Nothing in `scripts/diffPage.ts` asserts that every text frame fits after
  import. The unit tests use a proportional stand-in for canvas measuring.
- `tsconfig.json` covers only `src`, so `tests/` is never typechecked.

## Still open

- No Publisher-exported PDF exists, so the diff harness has only produced
  plumbing numbers. The user must send the request in `fixtures/README.md`.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
