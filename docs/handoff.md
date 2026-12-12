# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | | 
| --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief), Phase 2a (diff harness), Phase 2b (parser tests) |
| Next | Step 7, text fit instead of clipping |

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

## Next step: 7, handle text fit instead of clipping

Goal: stop losing text at the frame edge. Publisher's autofit shrinks text to
fit its frame; Presswork clips it (`overflow: hidden`, and clipping in both
exporters). The importer already reports every clipped frame, so the scale of
the loss is known.

- Read: `src/format/textRender.ts` (the one layout path for screen, PNG and
  PDF), `src/export/pdf.ts`, `src/export/png.ts`, and the overflow check in
  `src/format/pub/index.ts`.
- Build: shrink-to-fit in `layoutText`, honour Publisher's autofit mode where it
  can be read from the file, and badge frames that still overflow.
- Done when: no sample loses a line without a visible warning, and the
  `--self` diff score does not get worse on the pages that already match.
- Watch out: the newsletter has 7 frames that clip today, all with substituted
  fonts. Shrinking text changes every page score, so record the numbers before
  and after.

## Small follow-ups worth folding into the next step

- `CfbContents.warnings` is read only by the tests. Pass it into
  `report.warnings` in `parsePubModel` so a cut stream reaches the dialog, and
  stop `parsePubModel` saying "no Contents stream" when the stream exists but is
  cut.
- The three truncation checks (`assertChunkFits`, the Quill reference check and
  `assertRecordFits`) repeat one idea. One shared helper in `binary.ts` would do.
- `tsconfig.json` covers only `src`, so `tests/` is never typechecked. A second
  tsconfig for tests would catch a bad cast.

## Still open

- No Publisher-exported PDF exists, so the diff harness has only produced
  plumbing numbers. The user must send the request in `fixtures/README.md`.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
