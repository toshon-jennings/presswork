# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | | 
| --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief), Phase 2a (diff harness), Phase 2b (parser tests), step 7 (shrink-to-fit) |
| Next | Step 10, toughen the parser for real-world files |

## Rules for one step

1. Read this note and `ROADMAP.md`. Check that the tree is clean.
2. Run the smallest check: `bun run build`, plus `bun test` or a browser check.
3. If the step touches import or export, run the auditor before the commit.
4. Commit, push, and wait for CI to pass.
5. Update the step status in `ROADMAP.md` and rewrite this note. Then stop and
   clear context.

## Last step: 2b, parser unit tests

- `tests/format/` holds four test files, one per reader, plus a shared
  `synthetic.ts` byte builder. The suite uses synthetic bytes only, so it stays
  in git and runs on CI with no fixtures. 22 cases.
- `cfb.test.ts` builds a version-3 compound file: header, one FAT sector, one
  directory sector, then the stream. It finds a stream by full path and by bare
  name in any case, and checks the signature.
- `contents.test.ts` builds a Contents stream with a chunk directory trailer and
  four chunks: document (page size and page list), palette, page (background
  shape and two shape seqnums) and shape (size and text id).
- `quill.test.ts` builds a Quill stream with a chunk reference table and seven
  chunks. The story carries a bold 18 pt run and an italic 12 pt run, one
  paragraph with align 2 and 1.2 pt space after, one font and one colour.
- `escher.test.ts` builds a drawing with one shape: FSP, FOPT, client anchor and
  client data, so geometry, solid fill, line and margins are read. A second case
  reads a PNG picture from a delay stream.
- Damaged input, one case per reader:
  - `readCfb` throws `CfbError` on a wrong signature and on a file cut before
    its directory. A cut stream is returned empty and named in
    `cfb.warnings` (`Stream "Quill/QuillSub/CONTENTS" is truncated: …`), which
    is the same answer for a FAT stream and a mini stream.
  - `parseContents` throws `StreamFormatError` when the trailer offset points
    past the end, when the trailer runs past the end, or when a record claims
    more bytes than the stream holds. The `0` and `0xffffffff` sentinels still
    return an empty result, and so does a stream with no trailer.
  - `parseQuill` throws `StreamFormatError` only for a cut `TEXT` chunk. A cut
    optional chunk (formatting, fonts, colours) is skipped, so the text still
    arrives; there is a test for that.
  - `parseEscherStm` and `parseEscherDelayStm` throw `StreamFormatError` when a
    drawing, shape group, picture store or picture record runs past the end.
- Checked: `bun test` 22 pass, `bun run build` clean. `SampleNewsletter.pub`
  gives the same parse as before the guards (no CFB warnings, 8 page records,
  99 shapes, 44 stories, 26 fonts, 9 pictures), and the `--self` diff report is
  unchanged at 3.16 / 2.75 / 2.63 / 2.26 / 0.00 / 0.00% with 9 placeholders and
  19 issues.

## Last step: 7, shrink-to-fit instead of clipping

- `fitText(paragraphs, obj, colW, columns, boxH)` in `src/format/textRender.ts`
  lays the text out at 100%, and if it overflows the frame bisects the largest
  scale between `MIN_FIT_SCALE` (50%) and 100% that fits. Fit means the whole
  column height is at or under the box, with no tolerance: the old `+1` let the
  last descender clip by a point. It returns the scale, the object with a scaled
  base font size, the scaled paragraphs, the layout and a `clipped` flag, so
  callers paint exactly what was measured. It never enlarges. Spacing, fixed
  line heights, indents and tracking scale with the text; the frame, its padding
  and its background do not. A frame that still overflows at 50% comes back at
  50% so the caller can report it.
- `src/export/pdf.ts` and `src/export/png.ts` call `fitText` and paint from the
  result. The old clipping stays as a backstop for that 50% case.
- `src/components/PageView.tsx` measures with the same function and applies the
  scale through `scaleHtmlLengths` plus a scaled base font size, so the editor
  wraps at the size that prints. It is memoised per object.
- `src/format/pub/index.ts` now reports both outcomes from `fitText.clipped`,
  with no second copy of the tolerance: "Text was shrunk to N% of its set size to
  fit the frame." or, at the floor, "Text still needs X pt at 50%; the frame
  holds Y pt, so the rest is clipped."
- `layoutText` now falls back to a 1.35 line-height when a style has none. A
  missing multiplier used to make every height NaN, which also broke the fit
  search.
- Checked: `bun test` 31 pass, including 6 `textFit` cases (kept at 100% when it
  fits, shrunk until it fits, the chosen scale is the largest that fits, source
  untouched, floor case, spacing in proportion). Build clean. Before: `--self`
  diff 3.16 / 2.75 / 2.63 / 2.26 / 0.00 / 0.00%, 9 placeholders, 19 issues, 7 of
  them clipped frames. After: 2.94 / 2.76 / 2.64 / 2.26 / 0.00 / 0.00%, 9
  placeholders, 19 issues, 9 shrink notes and no clipped frames. Page 1 renders
  the three headlines whole; the before render clipped them.
- The editor screen was not opened by me. An auditor probed it in headless
  Chrome and measured the same size as the canvas layout (6.07 px computed
  against 6.07 expected), but nobody has looked at it.
- Publisher's own autofit setting is not read from the file; every overflowing
  frame is fitted. A user-made frame shrinks too, with no opt-out.
- A line that is wider than its frame is still cut at the right edge, and the
  report says nothing about it. Shrink-to-fit only works on height. Page 1's
  "Our Excursion to the Zoo" subhead is cut in both the before and after
  renders, so this change did not cause it and did not fix it.

## Next step: 10, toughen the parser for real-world files

Goal: a large or damaged file either imports with warnings or fails with one
clear sentence, and never freezes the tab.

- Read: `src/format/pub/index.ts` (the per-object loop and the 1,500-object
  cap), `src/format/cfb.ts`, `src/format/pub/binary.ts`, and `src/App.tsx` for
  the import path.
- Build: parse in a Web Worker with progress and a timeout; wrap per-object
  conversion so one bad record cannot abort a page; replace the silent object
  cap with a reported one; add a guard that stops a runaway chain.
- Done when: a cut file fails with a named stream (the readers already do this),
  a large file reports its cap, and the UI stays responsive.
- Watch out: the readers throw `StreamFormatError` for cut records. The worker
  must turn that into one readable message, not a minified stack.

## Small follow-ups worth folding into the next step

- The three truncation checks (`assertChunkFits`, the Quill reference check and
  `assertRecordFits`) repeat one idea. One shared helper in `binary.ts` would do.
- Horizontal overflow is not fitted and not reported. A line wider than its
  frame is cut at the right edge; page 1's subhead shows it. Find out why
  wrapping did not break that line before adding a report line.
- While a frame is being edited, `EditableText` keeps the HTML it captured at
  mount, so an inline heading size stays at the old value until blur even when
  the base size shrinks. The text can clip mid-edit and jump on blur.
- Nothing in `scripts/diffPage.ts` asserts that every text frame fits after
  import. The unit tests use a proportional stand-in for canvas measuring, so
  they cannot catch a one-pixel clip. Add the assertion there.
- `tsconfig.json` covers only `src`, so `tests/` is never typechecked. A second
  tsconfig for tests would catch a bad cast.

## Still open

- No Publisher-exported PDF exists, so the diff harness has only produced
  plumbing numbers. The user must send the request in `fixtures/README.md`.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
