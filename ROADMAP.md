# Presswork roadmap

_Last updated: 4 December 2026._

Presswork's editor and exports are usable. The open question is **import fidelity**: whether a real Publisher document from someone else's machine opens with its layout, text, pictures and fonts intact. This roadmap is ordered by how much each step increases trust in that answer.

## Handoff snapshot

| | |
| --- | --- |
| Live app | <https://toshon-jennings.github.io/presswork/> |
| Repository | <https://github.com/toshon-jennings/presswork> |
| Canonical working copy | `~/projects/presswork` |
| Deploy | Push to `main` → GitHub Actions → GitHub Pages |
| Local development | `bun install && bun run dev` (http://127.0.0.1:5173) |
| Build | `bun run build` → `dist/` |

### Verified so far

- Rich-text toolbar formatting while editing: font, size, colour, bold and alignment preserve the selection and survive save/reopen.
- PNG and PDF exports share the same layout engine, metrics, justification, columns and clipping.
- PDF landscape orientation, per-frame clipping and A5 output verified.
- `.presswork` save/reopen and Page Setup (size, margins, background, scaled type) verified.
- Paragraph spacing, line spacing and indents are imported and applied through one layout path shared by the editor, PNG and PDF. Checked on Apache POI's real Publisher files: referenced styles contribute 1.2×–1.5× line spacing, 4.2–9 pt space after and hanging bullet indents, alongside explicit 1.25× spacing and 3.02 pt space after. The same style index restores each paragraph's named font and size. Imported text with no spacing record now uses 1.2× single spacing instead of the editor's 1.35 default, removing unwanted leading and clipping. Exact-point spacing and space before have not been exercised yet.
- Both samples were loaded into the editor and checked visually: referenced Gill Sans MT, Rockwell Condensed, Franklin Gothic and Sylfaen sizes reach the DOM, and hanging bullets sit 10.8–13.5 pt outside their text block. Missing fonts substitute, linked text frames repeat the full story in every column, and text autofit is still absent, so tight frames can still clip.
- Production build passes; the GitHub Pages deployment succeeds.

### Not yet proven

- No committed `.pub` fixture corpus (a handful of Apache POI samples were used for spot checks), and no comparison against Publisher-exported PDFs.
- No automated test suite.
- The import report is counts-and-warnings only; it cannot say which frame on which page was lost.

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
| 1 | 1. Real-file corpus + ground-truth PDFs | S (waiting) | Nothing else can be evaluated without it. |
| 2 | 3. Itemised report, labelled placeholders, honest limits | S–M | Cheapest trust win; needs no corpus; surfaces silent loss. |
| 3 | 4. Paragraph spacing and indents | S | The data was already parsed; biggest text-fidelity gain per hour. **Done; spot-checked on real files.** |
| 4 | 2. Page-by-page visual diff harness | M | Makes every later fidelity change measurable and regression-proof. |
| 5 | 5. Merge master pages | M | Biggest remaining structural gap on multi-page documents. |
| 6 | 7. Text fit instead of clipping | M | Invisible data loss; rank rises once the report shows how often. |
| 7 | 10. Survive a hostile file (worker, guards, reported limits) | M | A frozen tab loses a user faster than a missing font. |
| 8 | 6. Font honesty (disclose now, embed later) | S / L | Disclosure is cheap; PDF embedding is not. Split the item. |
| 9 | 8. Rebuild tables | L | High visibility, only worth it if the corpus shows tables. |
| 10 | 11. Finish the handoff (save in place, bleed, page ranges) | M–L | Matters after the first review, not during it. |
| 11 | 9. Decode TIFF/WMF/EMF for real | L | Placeholders already cover the trust problem. |

Two cheap items outside the numbered work:

- **Add a `LICENSE`.** There is none today, so a colleague receiving the repository has no right to reuse it. MIT is one file.
- **Ship one runnable sample `.pub`.** The live app has templates but nothing that exercises the headline feature, so a visitor cannot test an import without finding a file first.

If only three things can happen this month: chase the files, ship the itemised report and placeholders, and wire paragraph spacing. Together they give an auditable demo and visibly better text without waiting on the corpus.

## Step 0 — build the fidelity corpus (blocking)

Everything below is guesswork until real files exist. Ask the coworker for **3–5 representative `.pub` files** plus **PDFs exported from Publisher** for each. The PDF is the ground truth; the `.pub` is the input.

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

### 2. Page-by-page visual diff harness — M

**Why:** makes "looks close" measurable and turns every later fix into a regression test.

**Work:** a dev-only script that imports each fixture, renders PNGs, rasterises the Publisher PDF (`pdftoppm`), and produces a side-by-side, an overlay and a simple difference score per page. Run it in CI once the corpus exists; add unit tests for CFB/Contents/Quill/Escher as bugs surface.

**Done when:** each fixture produces a contact sheet and a per-page score, and a layout regression is visible without opening the app.

**Touches:** `scripts/`, `src/format/pub/`, CI workflow.

### 3. Make every loss visible: itemised report + placeholders — S–M

**Why:** the current modal reports counts, a font list truncated at 12 entries, and generic warnings. It cannot answer "which logo disappeared?" Silent loss is the fastest way to lose trust.

**Work:** report per page and per frame:

- skipped WMF/EMF/TIFF/PICT pictures, with page and frame position
- tables flattened to text
- master pages ignored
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

**Still approximate:** bullet glyphs remain inline text rather than a real list, so the marker follows the paragraph indent but gets no list semantics. Reference fonts are not installed on every machine: the sample check substituted Gill Sans MT and Rockwell Condensed, changing wrapping. Linked text frames also still repeat the whole story in each column, and autofit is not implemented, so tight frames can still clip.

**Touches:** `src/format/pub/index.ts`, `src/model/html.ts`, `src/format/textRender.ts`, `src/format/textLayout.ts`, `src/export/`.

### 5. Merge master pages — M

**Why:** the importer detects master pages but only warns. Page numbers, rules, headers and logos vanish from every page, so a correct body still looks structurally wrong.

**Work:** merge master-page background and furniture objects into each page at the correct z-order, without duplicating page-specific objects. Preserve editability; consider a "master" layer if the model gains one.

**Done when:** page furniture appears on every page of the newsletter fixture and can still be edited or hidden.

**Touches:** `src/format/pub/index.ts`, `src/format/pub/contents.ts`, `src/model/types.ts`.

### 6. Make font handling honest — then better — M (L for PDF embedding)

**Why:** CSS falls back silently, and PDF maps everything to Helvetica/Times/Courier. Real files often use fonts the browser does not have.

**Work, in order:**

1. Detect which requested fonts are available and show a "requested → used" list.
2. Map unknown fonts to the closest available family instead of a generic fallback.
3. Let the user load licensed font files locally through `FontFace`; keep them in memory, never upload or redistribute them.
4. Embed those loaded fonts in PDF export rather than substituting base-14.

**Done when:** no font substitution happens without being listed, and a loaded font renders and exports identically to the editor.

**Touches:** `src/export/pdf.ts`, `src/model/types.ts`, `src/components/`, font-loading UI.

### 7. Handle text fit instead of clipping — M

**Why:** Publisher's autofit shrinks text to fit; Presswork clips at the frame edge (`overflow: hidden`, plus clipping in both exporters). Clipped text is invisible data loss.

**Work:** implement shrink-to-fit within the frame, honour Publisher's autofit mode where it can be read, and badge frames where content still overflows.

**Done when:** no corpus file loses a line of text without a visible warning.

**Touches:** `src/format/textRender.ts`, `src/components/PageView.tsx`, `src/export/pdf.ts`, `src/export/png.ts`.

### 8. Rebuild tables as tables — L

**Why:** tables currently become paragraphs, losing cell borders, column widths and alignment. Common in newsletters and price lists, and very visible.

**Work:** reconstruct a cell grid from the Escher/Contents records; render a real table object with borders, padding and column widths. Fall back to positioned text when the grid cannot be recovered.

**Done when:** a table fixture matches the original structure and remains editable.

**Touches:** `src/model/types.ts`, `src/format/pub/`, `src/components/`, exporters.

### 9. Unsupported pictures: placeholder now, rendering later — S now, L later

**Why:** WMF/EMF/TIFF/PICT frames are currently left out entirely, which reads as missing content.

**Work:** first, place a labelled placeholder at the correct frame. Then add TIFF decoding (WASM) and, if the corpus justifies it, WMF/EMF rendering.

**Done when:** no picture disappears without a visible trace; common formats render.

**Touches:** `src/format/pub/index.ts`, `src/format/pub/escher.ts`, image pipeline.

### 10. Toughen the parser for real-world files — M

**Why:** real files can be tens of megabytes with malformed or unusual records. A frozen tab destroys trust faster than a missing font.

**Work:** parse in a Web Worker with progress and a timeout; wrap per-object conversion so one bad record cannot abort a page; replace the silent `page.objects.length > 1500` break with a reported limit; fuzz the OLE/Contents readers.

**Done when:** a large or damaged file either imports with warnings or fails with a clear message, and never freezes the UI.

**Touches:** `src/format/pub/`, `src/format/cfb.ts`, `src/App.tsx`.

### 11. Finish the handoff path — L / M

**Why:** the result has to leave Presswork usefully.

**Work:** if the output is print, embed fonts in PDF, add bleed/crop marks and a page-range option (it is RGB and base-14 today). If the coworker will keep editing, add File System Access "Save" in place plus autosave/recovery; saving currently downloads a new file each time (`src/lib/files.ts`).

**Done when:** a user can go from `.pub` to a reviewed PDF, or from `.presswork` back to the same file, without workarounds.

## Suggested sequence

`0 → 1 → 2 → 3 → 5 → 6 → 7 → 8 → 9 → 10 → 11` (item 4 done 3 Dec 2026)

Item 3 can proceed in parallel with 1–2. Do not start 6–9 before the report makes their impact visible; otherwise it is impossible to tell whether they helped.

## Deliberately not next

- **`.pub` export.** Very high effort and legally/technically risky; PDF is the practical handoff.
- **WordArt and pixel-exact exotic shapes.** Low frequency, high cost.
- **Collaboration, accounts or cloud storage.** The local-only design is a feature.
- **Expanding the font list** before substitution is disclosed and local font loading exists.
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
| `src/format/textRender.ts` | Shared text layout and metrics for screen, PNG and PDF |
| `src/export/pdf.ts` | PDF export (base-14 fonts today) |
| `src/export/png.ts` | PNG export of the current page |
| `src/format/project.ts` | `.presswork` serialise/parse |
| `src/components/` | Ribbon, canvas, pages, inspector, dialogs |
| `src/state/useEditor.ts` | Document state, history, autosave |
| `.github/workflows/deploy.yml` | Build and publish to GitHub Pages |

## Picking this up in a new session

1. Open `~/projects/presswork` and run `git pull`.
2. Run `bun install && bun run dev`.
3. Read this file, then `src/format/pub/index.ts`.
4. Ask for the corpus before changing importer behaviour.
5. Record what a change fixed against a fixture, not against a hand-made sample.
