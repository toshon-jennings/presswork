<p align="center">
  <img src="docs/banner.svg" alt="Presswork — desktop publishing for the post-Publisher era" width="100%">
</p>

<p align="center">
  <a href="https://toshon-jennings.github.io/presswork/"><img src="https://img.shields.io/badge/Open_the_app-Live-c2571f?style=flat-square" alt="Open the live app"></a>
  <a href="https://github.com/toshon-jennings/presswork/actions/workflows/deploy.yml"><img src="https://github.com/toshon-jennings/presswork/actions/workflows/deploy.yml/badge.svg" alt="Deploy status"></a>
  <img src="https://img.shields.io/badge/React-19-24211b?style=flat-square" alt="React 19">
  <img src="https://img.shields.io/badge/Vite-7-646cff?style=flat-square" alt="Vite 7">
  <img src="https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square" alt="TypeScript 5">
  <img src="https://img.shields.io/badge/files-stay_on_your_device-2f7d4f?style=flat-square" alt="Files stay on your device">
</p>

<p align="center"><strong>Open Microsoft Publisher files. Edit them. Export PDF or PNG.</strong><br>
A desktop publisher that runs entirely in your browser.</p>

Presswork is a browser-based page-layout editor for the files Microsoft Publisher left behind. Drop in a `.pub` file and get editable pages: text frames, pictures, shapes, colours and page setup. Fix what the importer approximated, then export a PDF or PNG — or save a `.presswork` project that reopens cleanly.

No install. No account. No upload.

> **Honest by design.** `.pub` is a proprietary, undocumented format. Import is best-effort, not pixel-perfect. Presswork tells you what it recovered, what it approximated and what it skipped. See [Import fidelity](#import-fidelity) and the [roadmap](ROADMAP.md).

## At a glance

| Area | Details |
| --- | --- |
| **Opens** | `.pub` / `.puz` (Publisher 2002–2019), `.presswork` projects |
| **Edits** | Multi-page layouts, rich text, pictures, shapes, page setup |
| **Exports** | PDF (all pages or selected pages, with optional bleed and crop marks), PNG (current page) |
| **Runs** | 100% in the browser — documents never leave your device |
| **Tests** | `bun test` — 190 tests across 26 files |
| **Built with** | React 19, TypeScript, Vite 7, jsPDF |

## The editor

![The Presswork editor in its desktop window, above a taskbar with a Start button, showing a two-page newsletter: ribbon, page thumbnails, the layout canvas and the page inspector](docs/editor.png)

- **Pages and layout** — multiple pages, page size and orientation, margins, background colour, guides, zoom to fit.
- **Rich text** — font family and size, colour, bold/italic/underline, alignment, justification, line height, letter spacing, columns, vertical alignment.
- **Fonts** — five bundled families (Inter, Playfair Display, Source Serif 4, Archivo Black, Space Mono) for the screen and PDF, plus local TrueType files you load for the session. A font Presswork does not ship is swapped for the closest bundled family and named in the import report.
- **Objects** — text frames, pictures, rectangles, rounded rectangles, ellipses, triangles, diamonds, stars, hexagons, arrows and lines, with fills, gradients, strokes, shadows, rotation and opacity.
- **Working comfortably** — undo/redo, an inspector for exact values, drag-and-drop opening, starter templates, recent projects on the start screen, an autosaved draft you can resume, and a light or dark interface that follows your system setting. The theme only changes the interface: pages, pictures and their colours are untouched.
- **Output** — PDF for all pages or selected pages (with optional bleed and crop marks), PNG for the current page, and the editable `.presswork` format with images embedded. Save writes back to the same file where the browser allows it.

## The desktop

Presswork opens as a window on a Windows-like desktop, with a taskbar and a Start menu. Maximize the window to use the whole screen above the taskbar; on small screens it does that by itself. The wallpaper is a landscape drawn live as a four-colour halftone, and its light follows your clock; **Show desktop** at the end of the taskbar reveals it. The Start menu also holds:

- **Press Check** — splits the current page into cyan, magenta, yellow and black plates and prints them out of register. Line them up under a halftone loupe, then save the print.
- **Print Shop '97** — three period publications you can open and edit.
- **Typesetter** — catch falling type to set a headline before the press rolls. The result opens as an editable front page.
- **Shut Down…** — safe to try.

## Import fidelity

What happens to a real Publisher file today:

| Recovered | Approximate | Not imported yet |
| --- | --- | --- |
| Page size and orientation<br>Text frames and their position<br>Fonts, sizes, colour, bold, italic, underline, caps, super/subscript<br>Paragraph alignment, spacing, line spacing and indents<br>Bullets<br>Linked text frames (flowed across their frames)<br>Master page furniture (merged into pages)<br>Tables (grid, cell text, fills, rules, stored column widths and row heights, merged cells)<br>PNG, JPEG, GIF and BMP pictures<br>TIFF pictures, PICT v2 pictures, and WMF / EMF clip art drawn from its records (shapes, text and bitmaps)<br>Text wrap around objects (Square, Top and bottom; Both, Left, Right and Largest sides)<br>Solid and gradient fills<br>Outlines, shadows and rotation<br>Columns and page background<br>Live fields (`{{page}}`, `{{pages}}`, `{{date}}`, `{{title}}`) in editor, PNG and PDF | Shape geometry for some custom shapes<br>Page margins (estimated at ~7% / ~7.5%)<br>Image crop and fit<br>Pictures drawn at 144 ppi<br>Tight, through, rotated and grouped wrap outlines follow the bounding rectangle (named in the report)<br>WMF/EMF/PICT text uses a small built-in bitmap font<br>Some grouped-object nesting<br>Master objects copied per page (no linked master layer)<br>Table cell margins collapsed to one padding value<br>Missing fonts replaced by the closest bundled family (named in the report) | WordArt<br>Publisher's autofit setting (overfull frames are shrunk to fit)<br>Objects beyond 1,500 per page |

Paragraph spacing and line spacing have been checked on Apache POI's real Publisher files: referenced styles provide 1.2×–1.5× line spacing, 4.2–9 pt space after and hanging bullet indents (10.8–13.5 pt), while explicit records supply 1.25× spacing and 3.02 pt space after. The same style index restores each paragraph's named font and size. Text with no line-spacing record now uses 1.2× single spacing instead of the editor's 1.35 default, which was adding leading and clipping tight frames. Exact-point line spacing and space before use the same path but have not appeared in a sample. These settings have been compared with Publisher-exported PDFs in the tracked fixtures under `tests/fixtures/publisher/`, using `bun run diff`.

Fonts are matched by name. The app ships 15 font faces in five families for the screen and PDF. When a file asks for a family that is not shipped, Presswork uses the closest family it ships and lists the swap in the import report. You can also load your own TrueType font files from the Home tab; they stay in memory for the session, are never uploaded or saved into a `.presswork` file, and travel inside exported PDFs. Wrapping is still a risk when a font is swapped: on the sample files, substituting Gill Sans MT and Rockwell Condensed changed line breaks enough to clip tight frames.

The [import report](ROADMAP.md) on screen groups every known difference by page and frame — skipped or approximated pictures, table rebuild notes, approximated wrap outlines, guessed margins, objects dropped by the page limit, text that was shrunk or still clips, and requested versus used fonts — and can be copied or downloaded. Important notes also appear as clickable badges above the page.

Before PDF export, a preflight panel checks the chosen pages and bleed: overflowing text or cells, pictures below 150 ppi, content near the trim edge, empty pages, substituted fonts and crop marks with too little bleed. Design shows the document palette and warns when text contrast is below 4.5:1. Insert offers live fields and CSV template merge, and pasting from Word keeps headings, bold text and lists.

## Quick start

Requires [Bun](https://bun.sh) 1.4+.

```bash
git clone https://github.com/toshon-jennings/presswork.git
cd presswork
bun install
bun run dev
```

Open <http://127.0.0.1:5173>.

```bash
bun run build     # type-check + production build into dist/
bun run preview   # serve the production build locally
bun test          # unit tests (190 tests across 26 files)
```

## Checking import fidelity

`bun run diff` compares an import with a reference PDF, page by page:

```bash
bun run diff path/to/file.pub path/to/file.pdf
bun run diff path/to/file.pub --self    # reference from Presswork's own export
```

Each page is rendered by the app's PNG exporter in headless Chrome, the reference PDF is rasterised, and the command writes `page-N.png`, `contact-sheet.png` and `report.txt` into `fixtures/diff/<name>/`. It prints the mean colour difference per page (0% identical, higher is worse) and how many pixels differ. `--self` proves the wiring only: it says nothing about fidelity. The harness needs `pdftoppm` (poppler) or `mutool` (mupdf-tools), plus Chrome or Chromium (`CHROME_PATH` if needed).

## Deploying

The app is a static bundle, so any static host works.

**GitHub Pages** — already configured. Push to `main`; `.github/workflows/deploy.yml` builds with Bun and publishes `dist/`. The live site is <https://toshon-jennings.github.io/presswork/>.

**Cloudflare** — <https://presswork.studioos.dev> is a Workers static-assets site configured in `wrangler.jsonc`. The same workflow deploys it on each push to `main`, using the `CLOUDFLARE_API_TOKEN` repository secret.

Asset URLs are relative (`base: "./"`), so the same build works at a domain root or under a repository subpath.

## How it works

```mermaid
flowchart LR
  PUB[".pub file"] --> CFB["OLE2 / CFB reader"]
  CFB --> C["Contents<br/>pages + frames"]
  CFB --> Q["Quill<br/>text + runs"]
  CFB --> E["Escher<br/>shapes + pictures"]
  C --> DOC["Presswork document model"]
  Q --> DOC
  E --> DOC
  DOC --> ED["Editor"]
  ED --> PDF["PDF"]
  ED --> PNG["PNG"]
  ED --> PW[".presswork"]
```

The importer reads the compound document, reconstructs page and shape structure from `Contents`, text and formatting from `Quill`, and geometry, fills and images from `Escher`. Everything is rebuilt as native Presswork objects — there is no embedded Publisher renderer.

The editor, PNG export and PDF export share one text-layout and metrics module (`src/format/textRender.ts`), so the three views stay aligned.

## Project layout

| Path | What lives there |
| --- | --- |
| `src/format/cfb.ts`, `src/format/pub/` | `.pub` importer: compound-file reader, Contents, Quill, Escher |
| `src/format/pictures/` | TIFF, WMF and EMF picture readers and painter |
| `src/format/textRender.ts`, `tableLayout.ts` | Shared text layout, shrink-to-fit and table grid |
| `src/format/localFonts.ts`, `src/export/pdfFonts.ts` | Local font loading and PDF font embedding |
| `src/export/` | PDF and PNG exporters |
| `src/model/` | Document model, rich-text parsing and font mapping |
| `src/components/` | Start screen, ribbon, canvas, pages, inspector, dialogs |
| `src/components/desktop/` | Desktop, windows, taskbar, Start menu and its extras |
| `src/state/` | Editor state, history, autosave and recent projects |
| `src/lib/` | File limits, image compression, save in place, theme boot |
| `public/` | Icons, manifest, self-hosted fonts, privacy and What's new pages |
| `tests/` | Unit tests for import, pictures, fonts, text fit, save and security |
| `ROADMAP.md` | Ranked next steps and the fidelity trust bar |

## Privacy

Documents are read and rendered locally. There is no backend, no account and no analytics, and no document data is sent anywhere. The app makes no external requests: fonts are self-hosted and all assets come from the same site. Drafts, recent projects and the theme choice are stored in the browser's local storage. See the [privacy statement](public/privacy.html) for details.

## Status

Usable and deployed, but import fidelity is still the active problem. `bun test` runs 190 tests across 26 files — import readers, model and report, tables, pictures, text fit, fonts, save in place, security and theme boot — and the deploy workflow runs them before each build. It then runs `bun run e2e`, which drives import, edit, save, reopen and export in headless Chrome. Small Publisher files with Publisher-exported PDFs are tracked in `tests/fixtures/publisher/`. Still missing: a wider set of everyday `.pub` files to compare the same way. If a file imports badly, an anonymised copy plus a Publisher-exported PDF is the most useful bug report.

## Third-party notices

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
