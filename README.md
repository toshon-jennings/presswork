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
| **Exports** | PDF (all pages), PNG (current page) |
| **Runs** | 100% in the browser — documents never leave your device |
| **Built with** | React 19, TypeScript, Vite 7, jsPDF, html2canvas |

## The editor

![The Presswork editor showing a two-page newsletter: ribbon, page thumbnails, the layout canvas and the page inspector](docs/editor.png)

- **Pages and layout** — multiple pages, page size and orientation, margins, background colour, guides, zoom to fit.
- **Rich text** — font family and size, colour, bold/italic/underline, alignment, justification, line height, letter spacing, columns, vertical alignment.
- **Objects** — text frames, pictures, rectangles, rounded rectangles, ellipses, triangles, diamonds, stars, hexagons, arrows and lines, with fills, gradients, strokes, shadows, rotation and opacity.
- **Working comfortably** — undo/redo, an inspector for exact values, drag-and-drop opening, starter templates, an autosaved draft you can resume, and a light or dark interface that follows your system setting. The theme only changes the interface: pages, pictures and their colours are untouched.
- **Output** — PDF for every page, PNG for the current page, and the editable `.presswork` format with images embedded.

## Import fidelity

What happens to a real Publisher file today:

| Recovered | Approximate | Not imported yet |
| --- | --- | --- |
| Page size and orientation<br>Text frames and their position<br>Fonts, sizes, colour, bold, italic, underline, caps, super/subscript<br>Paragraph alignment, spacing, line spacing and indents<br>Bullets<br>Linked text frames (flowed across their frames)<br>Master page furniture (merged into pages)<br>PNG, JPEG, GIF and BMP pictures<br>TIFF pictures, and WMF / EMF clip art drawn from its records<br>Solid and gradient fills<br>Outlines, shadows and rotation<br>Columns and page background | Shape geometry for some custom shapes<br>Page margins (estimated at ~7% / ~7.5%)<br>Image crop and fit<br>Pictures drawn at 144 ppi<br>Some grouped-object nesting<br>Master objects copied per page (no linked master layer) | Tables (flattened to text)<br>WordArt<br>PICT pictures<br>Table cell borders and column widths<br>Text inside a WMF or EMF<br>Bitmaps inside a WMF or EMF<br>Text wrap around objects<br>Text autofit<br>Objects beyond 1,500 per page |

Paragraph spacing and line spacing have been checked on Apache POI's real Publisher files: referenced styles provide 1.2×–1.5× line spacing, 4.2–9 pt space after and hanging bullet indents (10.8–13.5 pt), while explicit records supply 1.25× spacing and 3.02 pt space after. The same style index restores each paragraph's named font and size. Text with no line-spacing record now uses 1.2× single spacing instead of the editor's 1.35 default, which was adding leading and clipping tight frames. Exact-point line spacing and space before use the same path but have not appeared in a sample. None of this has been compared against a Publisher-rendered PDF.

Fonts are referenced by name. If a font is not available, the browser substitutes it, and PDF export currently uses Helvetica, Times or Courier. Every substitution is a fidelity risk: on the sample documents, substituting Gill Sans MT and Rockwell Condensed changed wrapping enough to clip tight frames. Loading local font files and flagging substituted fonts are **not implemented yet** — both are planned in the [roadmap](ROADMAP.md).

The [import report](ROADMAP.md) on screen now itemises each known loss by page and frame — skipped pictures (with labelled placeholders), flattened tables, guessed margins, dropped objects, frame overflow and requested-versus-installed fonts — and can be copied or downloaded.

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

**Cloudflare Pages** — connect the repo (build command `bun run build`, output `dist/`), or upload a build directly:

```bash
bunx wrangler pages deploy dist --project-name presswork
```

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
| `src/format/pub/` | `.pub` importer: CFB, Contents, Quill, Escher |
| `src/format/textRender.ts` | Shared text layout, metrics and justification |
| `src/export/` | PDF and PNG exporters |
| `src/model/` | Document model and rich-text parsing |
| `src/components/` | Ribbon, canvas, pages, inspector, dialogs |
| `src/state/` | Editor state, history and autosave |
| `ROADMAP.md` | Ranked next steps and the fidelity trust bar |

## Privacy

Documents are read and rendered locally. There is no backend, no account and no analytics, and no document data is sent anywhere. The app makes no external requests: fonts are self-hosted and all assets come from the same site. Drafts, recent projects and the theme choice are stored in the browser's local storage. See the [privacy statement](public/privacy.html) for details.

## Status

Usable and deployed, but import fidelity is still the active problem. There is no automated test suite yet, and no real-world `.pub` corpus — both are the first items in the [roadmap](ROADMAP.md). If a file imports badly, an anonymised copy plus a Publisher-exported PDF is the most useful bug report.

## Third-party notices

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
