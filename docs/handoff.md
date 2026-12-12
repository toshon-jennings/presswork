# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | |
| --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief), Phase 2a (diff harness) |
| Next | Phase 2b, parser unit tests |

## Rules for one step

1. Read this note and `ROADMAP.md`. Check that the tree is clean.
2. Run the smallest check: `bun run build`, plus `bun test` or a browser check.
3. If the step touches import or export, run the auditor before the commit.
4. Commit, push, and wait for CI to pass.
5. Update the step status in `ROADMAP.md` and rewrite this note. Then stop and
   clear context.

## Last step: 2a, page-by-page diff harness

- `scripts/diff.ts` drives the harness: it reads the `.pub`, rasterises the
  reference PDF, runs headless Chrome, and writes `page-N.png`,
  `contact-sheet.png` and `report.txt` to `fixtures/diff/<name>/`.
- `scripts/diffPage.ts` is the browser half, bundled by `Bun.build`. It imports
  the app's own importer and `exportPagePng`, scores each page against the
  reference image, and builds the contact sheet: Presswork, reference and a red
  difference overlay per page. It is not part of the app.
- Run it with `bun run diff <file.pub> <reference.pdf>`, or `--self` to use a PDF
  that Presswork exported itself. Options: `--out`, `--dpi`, `--preview`.
- The reference raster needs `pdftoppm` (poppler) or `mutool` (mupdf). The
  driver checks for both and exits with an install message when neither exists.
  Chrome is found in the usual places or through `CHROME_PATH`.
- Checked on `SampleNewsletter.pub` (in Downloads) with `--self`: 6 pages, score
  per page 0.00–4.19%, readable three-pane contact sheet, the paper-size line,
  correct "no reference page" pane and page-count note for a shorter or longer
  PDF, clean one-line errors for a corrupt `.pub` and a bad `--preview`, and the
  missing-rasteriser message. Chrome and its temp profile are removed after
  every run. No Publisher-exported PDF exists yet, so no fidelity result exists
  yet.
- `README.md` has a short "Checking import fidelity" section; `fixtures/README.md`
  says how to name a pair and run the harness.

## Next step: 2b, parser unit tests

Goal: catch importer regressions in `bun test`, without a browser or fixtures.

- Read: `src/format/cfb.ts`, `src/format/pub/contents.ts`,
  `src/format/pub/quill.ts`, `src/format/pub/escher.ts`, and
  `tests/themeBoot.test.ts` for the test style.
- Build: `tests/` cases with synthetic bytes only, so the suite stays in git and
  runs on CI. Cover the CFB header and directory, a page record in Contents, a
  paragraph and a character run in Quill, and a shape record in Escher.
- Use the real `.pub` files you have locally only to get expected values; do not
  commit them. `fixtures/*` stays ignored.
- Include one damaged-input case per reader: each must fail with a clear message
  or return empty data, never hang or throw an unexplained error.
- Done when: `bun test` covers all four readers, and a truncated record fails
  with a message that names the stream.

## Still open

- No Publisher-exported PDF exists, so the diff harness has only produced
  plumbing numbers. The user must send the request in `fixtures/README.md`.
- The PDF export drew a thin rule around every text frame. Fixed on
  12 December 2026: the clip block in `src/export/pdf.ts` now calls
  `doc.roundedRect(..., null)`; a `null` style means "do not paint", while any
  other style strokes the path. The `--self` diff confirms it: 0.00% on the two
  text-free pages, no frame outlines beside the text, and the highest page fell
  from 4.19% to 3.16%. The rest of the difference is font substitution and
  placeholder edges, not rules.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
