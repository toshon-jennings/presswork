# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`
and `docs/plan.md`, then open the files the current step names. Old
conversations are not needed.

## Where we are (17 December 2026)

| | |
| --- | --- |
| Last pushed commit | `8740fc4` Open Privacy and What's new in modals, fix privacy wording and commas |
| Approved next plan | Online `.pub` fixtures, text wrap first, sample `.pub`, browser end-to-end test, table cell fills and rules, then preflight, import badges, live fields, picture gaps and workflow helpers |
| Current phase | Phases 0–4 done in the working tree (uncommitted); `bun test`, `bun run build` and the expanded `bun run e2e` pass |
| Commit rule | Do not commit or push unless the user asks |

## Decisions from the latest exchange

- We can use `.pub` files online now. No need to dust off the old laptop yet.
  - Apache POI `test-data/publisher` (Apache 2.0): `SampleNewsletter.pub`,
    `SampleBrochure.pub`.
  - EvotecIT/OfficeIMO `Sources/OfficeIMO.Publisher.Tests/Fixtures` (MIT for
    authored files; Apache 2.0 for its POI subset) has Publisher 16.0 files with
    **Publisher-exported PDFs**: `native-authored`, wrap cases, table fill and
    border cases, masters, linked stories and a cropped picture.
  - Direct links worked; files are about 90–110 KB each.
- Table cell fills and rules will be checked against real Publisher tables with
  matching Publisher PDFs (`TableMergedDecoration`, `TableUtilityPairFills`,
  `TableUtilityPairBorders`), not only synthetic bytes.
- **Text wrap is the first feature priority.** It must work from `.pub` import,
  in the editor, in the PNG and PDF exports, and for new documents saved as
  `.presswork`.
- Default start-screen sample: `native-authored.pub` (MIT, Publisher 16.0, one
  page, text frame, gradient, dashed line, rotated diamond and 2 × 2 table).
- All ten follow-up ideas were approved in this order:
  1. real-file corpus with Publisher PDFs (started with the online set);
  2. sample `.pub` in the app;
  3. browser end-to-end test;
  4. preflight before export;
  5. import guesses on the page;
  6. table cell fills and rules;
  7. live fields;
  8. text wrap (priority before the rest of the feature work);
  9. last picture gaps (PICT, text and bitmaps in WMF/EMF);
  10. workflow helpers (paste from Word, document palette, CSV mail merge).

## Licensed fixtures (Phase 0)

Tracked under `tests/fixtures/publisher/`:

- `officeimo/` — 19 `.pub`/`.pdf` pairs plus `native-authored.json`, source
  commit `cf50651d0416a603b85fe0e339a83109bc5b66da`, MIT licence in
  `officeimo/LICENSE.txt` (© 2022 Evotec). Pairs: `native-authored`, eight
  `WrapObjectOrder*` cases, four `Table*` cases, `MultipleMasters`,
  `TwoPageMaster`, `Newsletter`, `LinkedStory`, `Brochure`, `PictureCropped`.
- `apache-poi/` — `SampleNewsletter.pub`, `SampleBrochure.pub` from commit
  `66109187d12b72696ea02101cec765d77d9bbdc9`, Apache 2.0 licence and NOTICE.
- `README.md` records origins, licences and coverage; `SHA256SUMS` has every
  published hash. Private or personal files still go in the ignored top-level
  `fixtures/` folder.
- `THIRD_PARTY_NOTICES.md` lists OfficeIMO and Apache POI attribution.

## How Publisher stores text wrap (checked in OfficeIMO source and fixtures)

- A text frame lists the objects it wraps around in Contents fields **0x46**
  (count) and **0x47** (a container of child blocks type `0x68`, id `0`, value
  = shape sequence number). `WrapObjectOrder*` frames list their rectangle and
  picture.
- Each obstacle's wrap mode is in Contents field **0x04** (u16):
  `0x100` = none; absent or `0x103` = rectangular square wrap. Side is field
  **0x05** (u16): `0x101` = left only, `0x102` = right only,
  `0x103` = largest side, absent/other = both sides. In these cases the wrap
  distances are Escher properties **0x384–0x387** (left, top, right, bottom,
  signed EMU); property **0x383** marks a tight/outline wrap.
- Publisher's qualified rectangular rule: exclude the object's transformed
  rectangle plus its distances. `Both` uses successive free intervals on one
  baseline; `Left`, `Right` and `Larger` select a side per text column, with
  left chosen on an equal `Larger` tie. Tight/through paths and non-rectangular
  outlines use the bounding rectangle and are reported as approximations.
- The fixtures show: `WrapObjectOrderLargerLeft` is side 3 with 6 pt distances;
  `LargerColumns` has two columns and two obstacles; `Left` keeps text only on
  the left; `Outside` places both obstacles outside the frame; `None` turns
  wrap off. Reference PDFs are in each fixture folder.

## Text wrap touch points

- `src/model/types.ts`, `src/model/doc.ts`, `src/format/project.ts`: `WrapStyle`
  on objects, `wrapAround` and optional imported `wrapIds` on text frames.
- `src/format/pub/escher.ts`: read properties 0x383–0x387.
- `src/format/pub/contents.ts`: read fields 0x04, 0x05, 0x46 and 0x47.
- `src/format/pub/index.ts`: map wrap data to model objects and frame
  references; keep the import report honest.
- `src/format/textWrap.ts` (new): exclusion rectangles and free intervals.
- `src/format/textRender.ts`: `layoutText` / `fitText` wrap each line into a
  free interval and record offsets; linked-frame flow uses the same rule.
- `src/export/png.ts`, `src/export/pdf.ts`: pass page exclusions to `fitText`.
- `src/components/PageView.tsx`: paint wrapped text in the editor and edit it.
- `src/components/Inspector.tsx`: Text wrap section (mode, sides, distances,
  frame switch).

## Phases 2–4 landed (17 December 2026, uncommitted)

- **Phase 2:** start-screen sample uses `public/samples/native-authored.pub`; `scripts/e2e.ts` drives the full Phase 2–4 UI flow in headless Chrome (see “Browser-verified” below).
- **Phase 3:** `TableCell.fill` and `borders` (top/right/bottom/left colour and width) are parsed from CELLS type `0xa0`, normalized in `src/format/project.ts`, drawn in the editor, PNG and PDF, and kept through save/reopen. Merged cells rebuild correctly. Tests in `tests/format/table.test.ts`; Table fixtures diff at 0.4–1.4% against Publisher PDFs.
- **Phase 4:**
  - Live fields `{{page}}`, `{{pages}}`, `{{date}}` (en-GB) and `{{title}}` resolve per page in editor, PNG and PDF; Insert ribbon buttons insert them; tokens stay in saved HTML; Publisher field codes import as fixed text with a report warning.
  - Preflight in the PDF export dialog uses the chosen pages, bleed and crop marks: overflowing text/cells, pictures below 150 ppi, margins under 0.25 in, empty pages, substituted fonts, and crop marks with too little bleed.
  - Import badges are built from tagged report issues (`src/format/importBadges.ts`) and shown above objects or the page; clicking picks the object or reopens the report. They are never saved.
  - Pictures: PICT v2 (`src/format/pictures/pict.ts`) draws lines, shapes, text, indexed/direct pixmaps; WMF/EMF draw text with a built-in 3×5 bitmap font and inline bitmaps; the old ‘cannot draw text/bitmap’ notes are gone, and empty blits are skipped silently.
  - Workflow helpers: Word paste (`cleanWordHtml` in `src/model/html.ts`) turns `mso-list` paragraphs into real lists while keeping headings and bold; Design ribbon shows the document palette and warns on text/background pairs below 4.5:1; Insert ribbon ‘Merge CSV’ fills `{{Header}}` / `<<Header>>` tokens from the first CSV row and makes one page per record (reserved live-field names are skipped).
- Tests added in `tests/phase4.test.ts` and updated in `tests/pictures.test.ts`; `tests/format/quill.test.ts` now expects TCD ends as exclusive character offsets (`[11, 22]`).

## Browser-verified (17 December 2026, `bun run e2e`)

`scripts/e2e.ts` starts Chrome headless against the built app and drives the real UI on `native-authored.pub`:

- **Import badges:** real mouse clicks on the on-page `table rebuilt` badge select the table (selection box appears); clicking `margins estimated` reopens the import report with its margins note.
- **Preflight:** opening File → Export as PDF renders the preflight list with the substituted Arial/Calibri font warnings and the “2 warnings” summary.
- **Palette:** choosing the dark page swatch on Page Design renders `.contrast-warning` below 4.5:1; restoring white clears it.
- **Live fields:** the Insert ribbon Date button inserts `{{date}}` into the normal text frame and the Title button inserts `{{title}}` into a table cell, with `{{Name}}` typed into that cell. The saved `.presswork` stores the raw tokens; reopening shows the resolved date (`17 December 2026` in en-GB) and title (`native authored`) in the editor. The exported PDF contains both resolved values (checked with `pdftotext`, whitespace-tolerant because glyph placement can omit spaces); the exported PNG changes inside the text-frame and table regions compared with the pre-field PNG.
- **CSV merge:** the hidden CSV input is fed two rows; the app makes 2 pages, page 1 shows `Ada`, page 2 shows `Ben`, the saved project has 8 objects with 8 unique ids, and the table cell keeps `{{title}}` resolved alongside the CSV value.
- **Word paste:** a new text box receives a real `paste` event with Word `mso-list` HTML through the app handler. While editing, the DOM has `h1` at 24px bold and a `ul` with two `list-item` entries. After blur, PNG diff bands show a heading band at least 1.5× the body band height and two list bands whose narrow bullet marker is separated by a gap and sits right of the plain body line; the PDF text contains `• WORD BULLET ONE/TWO`, and `pdftohtml` reports the heading font larger than the body font. The exported PNG size stays valid and the PDF starts with `%PDF-`.

**Still only unit-tested or not browser-exercised:**

- Inspector text-wrap controls and wrapped editing (shared layout, persistence, PNG/PDF agreement and fitcheck are tested; the browser script does not open the wrap section or drag obstacles).
- PICT/WMF/EMF picture rendering in the app (unit tests cover decoders and notes; the e2e sample has no PICT/WMF/EMF picture).
- Table fill/rule and merged-cell appearance in the browser (unit tests and Publisher PDF diffs cover them).
- Preflight checks other than substituted fonts (overflow, low ppi, margins, empty page, bleed) are unit-tested.
- The Word paste test synthesizes the browser `paste` event rather than using the OS clipboard; the app's paste handler runs unchanged.
- CSV merge is fed through the real hidden file input, not the OS file picker; the native OS Save picker is bypassed with the download fallback as before.
- Real Save picker click still needs a manual desktop check.

## Checks

- Build: `bun run build`
- Tests: `bun test` (183 tests across 24 files; all pass). `tests/whatsNew.test.ts` fails if the static `public/whats-new.html` or the in-app What's new window drifts from `src/content/whatsNew.ts` in wording, punctuation, entry order or updated date, and checks the window holds no hardcoded copy.
- Browser: `bun run build && bun run e2e`; needs Chrome/Chromium (`CHROME_PATH` if not in the usual place) and Poppler `pdftotext`/`pdftohtml` on PATH (or `/opt/homebrew/bin`). It runs the badge, preflight, palette, live-field, save/reopen, PDF/PNG, CSV and Word paste checks above.
- Fidelity: `bun run diff <fixture.pub> <fixture.pdf>`
- Text fit: `bun run fitcheck <fixture.pub>`
- Previous manual cases: Privacy and What's new modals in light and dark, Escape
  closes them, URL stays `/`.

## Still open after this work

- Text wrap uses each shape's rectangle; tight, through, rotated and grouped
  outlines are approximations and are named in the import report.
- Word paste handles headings, bold and simple `mso-list` lists; nested list
  levels and Word table styles become plain text/paragraphs.
- CSV merge copies page one per row and does not preview rows before applying;
  undo restores the previous pages.
- PICT text uses the same small built-in bitmap font, not the original Mac
  font; complex PICT regions and JPEG-compressed pixmaps are skipped.
- Browser coverage for wrap controls, picture decoders and non-font preflight
  items is still unit-only (see above).
- GitHub Pages ignores `public/_headers`, so `frame-ancestors 'none'` is not
  sent there.
- A real Save picker click still needs a manual check in a desktop browser.
