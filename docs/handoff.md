# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | |
| --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief), Phase 2a (diff harness), Phase 2b (parser tests), step 7 (shrink-to-fit), step 10 (parser toughness) |
| Next | Step 8, rebuild tables |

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

## Last step: 10, parser toughness

- `src/format/pub/importWorker.ts` and `src/lib/pubImport.ts` import the file in
  a Web Worker. The worker posts `{stage, done, total}` and the app shows
  "Reading <file>…" or "Importing <file>… page N of M". A 90-second timer stops
  the worker with one sentence. If a browser cannot start a worker, the same
  import runs on the page through a dynamic import.
- The app no longer imports the parser into its main bundle: `pub-*.js` and
  `importWorker-*.js` are separate chunks.
- The worker has no HTML parser, so it imports with `measureText: false` and
  adds no shrink notes. `finishImportOnPage(result)` runs once on the page
  before the document is handed over, adds the notes and re-answers font
  availability against the page's loaded fonts. Measurement inside the worker
  uses `OffscreenCanvas` through `metricsContext()`, so linked-frame flow still
  wraps. The timeout is cancelled as soon as the worker answers, before that
  final page work, so a slow measure cannot report a finished import as timed
  out.
- The page loop's object body is now `convertObject`, wrapped in `try/catch`: a
  bad record costs one object. Counters and table notes are added only after
  the object is pushed, so a skipped record cannot inflate the report. Up to 10
  failures are listed by frame on that page, then one count.
- The 1,500-object page cap is `MAX_PAGE_OBJECTS` and now trips at 1,500 (the
  old `>` kept 1,501). Its issue still says how many objects were dropped.
- Runaway-chain guards: the Escher group walk visits each group once and stops
  at depth 64; a linked story longer than `MAX_LINKED_FRAMES` (200) is cut, the
  cut is reported, and frames past it are emptied so they do not show the
  whole story.
- Checked: `bun test` 32 pass (new: 1,605 shapes keep 1,500 and report 105
  dropped). `bun run build` clean. `--self` diff unchanged at 2.94 / 2.76 /
  2.64 / 2.26 / 0.00 / 0.00%, 9 placeholders, 19 issues.
- Checked in headless Chrome against the built app (`vite preview`):
  - the newsletter imports through the worker: 6 pages, 58 text frames, 9
    placeholders, 19 differences, and the page kept painting (16 animation
    frames in 357 ms);
  - a copy cut to 3,000 bytes fails with "This Publisher file is damaged and
    cannot be opened. Stream \"Contents\" is truncated: sector 39 is past the
    end of the file.";
  - a copy cut to 150,000 bytes imports with three named truncated streams
    (Quill, EscherDelayStm, EscherStm) and the "No drawable objects were
    found" warning.
- Not exercised: the 90-second timeout (no fixture hangs), and a file with
  thousands of pages (the cap is per page, not per document).
- Web fonts (Inter, Playfair Display, Source Serif 4, Archivo Black, Space
  Mono) load only in the page, not the worker. Text in one of those families
  could flow across linked frames differently there. No sample font is one of
  them.

## Next step: 8, rebuild tables

Goal: a Publisher table imports as a table, not flattened text. Start with
`ROADMAP.md` section 8, then the table record in `contents.ts` and the
`isTable` branch in `src/format/pub/index.ts`.

## Small follow-ups worth folding into a later step

- Horizontal overflow is not fitted and not reported. A line wider than its
  frame is cut at the right edge; page 1's subhead shows it.
- While a frame is edited, `EditableText` keeps the HTML it captured at mount, so
  an inline heading size stays at the old value until blur.
- Nothing in `scripts/diffPage.ts` asserts that every text frame fits after
  import. The unit tests use a proportional stand-in for canvas measuring.
- `tsconfig.json` covers only `src`, so `tests/` is never typechecked.

## Still open

- No Publisher-exported PDF exists, so the diff harness has only produced
  plumbing numbers. The user must send the request in `fixtures/README.md`.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
