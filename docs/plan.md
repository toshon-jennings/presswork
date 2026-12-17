# Presswork plan — recent projects, security, branding and pages

_Recorded: 17 December 2026. Work up to commit `9cee340` (footer, privacy statement, What's new and profile links) is committed and pushed. This documentation cleanup is in the working tree until the user asks for a commit._

This plan keeps the whole thread in one place: what was built, the decisions
made, the answers given, and what is still open. Read it with `ROADMAP.md`
(import fidelity) and `docs/handoff.md` (step handoff notes).

---

## 1. Constraints

- Commit or push only when the user asks.
- Keep the app local-only: no accounts, no cloud storage, no uploaded data.
- Keep the existing `presswork.draft.v1` draft key and its behaviour.
- Follow project conventions; add a library only if the project already uses it
  (except test-only tooling, where `jsdom@26.1.0` is pinned).

---

## 2. Recent projects — done

**Goal:** up to 5 recent projects listed below Templates on the start screen;
hide the section when empty; no duplicate lists.

**What was built**

- New storage key: `presswork.recent.v1`. The draft key `presswork.draft.v1`
  is unchanged.
- Each recent row stores a full normalized document snapshot (not just a file
  name), so opening a row restores the document without the original file.
- Row ids:
  - `pub:<file name>` for imported Publisher files
  - `file:<file name>` for opened `.presswork` files
  - `draft` for the autosaved draft
  - `uid("rc")` for documents created from templates or new pages
- The list is capped at 5 rows, newest first; re-opening an existing document
  updates its row instead of adding a duplicate.
- The Recent section on `StartScreen` and the Recent entry in the nav share one
  list — no second copy of the data.
- `loadDraftRecord` and `loadRecents` are exported from `src/state/useEditor.ts`
  so tests can call them directly.

**Files:** `src/state/useEditor.ts`, `src/components/StartScreen.tsx`,
`src/App.tsx`, `src/styles.css`.

---

## 3. Security hardening — done

**Approach:** allow-list validation and normalization at every entry point.
Reject or strip anything not on the list. Never rely on one check at render
time.

### 3.1 Sanitizer (`src/model/html.ts`)

- `sanitizeRichHtml` keeps only allowed tags, attributes and URL schemes.
- `href`/`src`-style links allow only safe schemes (no `javascript:`, no
  `data:` except images where allowed).
- Inline styles are filtered to known safe properties.
- Sanitized HTML is used on every path where rich HTML enters the app: editor
  paste/import, `.presswork` load, draft restore, `.pub` import.

### 3.2 Image sources (`src/lib/files.ts`)

- `safeImageSrc` accepts only base64 `data:image/...;base64,...` URLs (plus
  app-relative/local sources where needed). External URLs, `javascript:` URLs,
  SVG script payloads and other data types are rejected.
- Image file checks validate type and size before reading.
- Exporters (`src/export/pdf.ts`, `src/export/png.ts`) guard image sources
  again, so a bad source can never reach PDF/PNG output.

### 3.3 Colours (`src/model/render.ts`)

- `safeColor` accepts only hex colours with 3, 6 or 8 digits (`#rgb`, `#rrggbb`,
  `#rrggbbaa`). **4-digit hex (`#rgba`) is rejected.**
- Fill and stroke CSS generated from document colours pass through `safeColor`;
  invalid values fall back to a safe default instead of being written into CSS.

### 3.4 Project and storage normalization

- `src/format/project.ts`: `normalizeDoc` validates and normalizes every field
  of a loaded project (colours, image sources, HTML, shapes, page sizes,
  ranges). `parseProject` reads `.presswork` through it. Bad values are dropped
  or replaced, not passed through.
- `src/state/useEditor.ts`: draft and recent records are normalized on read
  (`loadDraftRecord`, `loadRecents`). Corrupt or hostile values in
  `localStorage` cannot inject HTML, scripts, URLs or colours into the editor.

### 3.5 `.pub` reader and generated output

- `src/format/cfb.ts`: compound-file reader hardened against hostile input:
  bounds and size checks on sector allocations, directory chains, mini-stream
  reads, stream lengths and chain loops. Failures give a readable message that
  names the stream.
- `src/format/pub/index.ts`: all text and values placed into generated `.pub`
  HTML and styles are escaped; font names are cleaned before use.

### 3.6 Tests

- `tests/security/dom.ts` — installs jsdom `DOMParser`, `Node` and `document`
  for the Bun test runner.
- `tests/security/html.test.ts` — 5 sanitizer cases.
- `tests/security/images-colors.test.ts` — 5 image and colour cases.
- `tests/security/project.test.ts` — 6 project normalization/parsing cases.
- `tests/security/storage.test.ts` — 4 draft and recent storage cases (mocks
  `globalThis.localStorage` with an in-memory map).
- `tests/format/cfb.test.ts` — 4 added CFB hardening cases.
- Dev dependency added: `jsdom@26.1.0` (pinned). **jsdom 31 fails under Bun**
  with `TypeError: undiciInterceptors.decompress is not a function`; do not
  upgrade without re-testing. `package.json` and `bun.lock` updated; an
  accidental `package-lock.json` was removed.

**Verification:**

- At the time of this work: `bun test` — 144 pass, 0 fail, 673 expect calls,
  20 files. Current suite (17 Dec 2026): **151 pass, 0 fail, 698 expect calls,
  across 21 files**.
- `npm run build` (`tsc -b && vite build`) — pass; only the existing
  large-chunk warning.
- Focused run used during work: `bun test tests/security tests/format/cfb.test.ts`.

---

## 4. Questions answered — record of decisions

### 4.1 Self-hosting the fonts — done 16 Dec 2026

- The app ships 15 OFL TrueType faces in `public/fonts/` (the 12 PDF faces
  plus Inter Medium/SemiBold and Playfair Display Black for the screen weights):
  Inter Regular/Medium/SemiBold/Bold/Italic, Playfair Display
  Regular/Bold/Black/Italic, Source Serif 4 Regular/SemiBold/Italic, Archivo
  Black Regular, Space Mono Regular/Bold.
- `index.html` used to load Google Fonts over the network. The two `preconnect`
  links and the Google Fonts stylesheet are removed.
- `src/styles.css` declares local `@font-face` rules for all 15 files with
  `font-display: swap`. Vite rewrites the font URLs to `../fonts/...` in the
  built CSS, so they resolve under the app's own path.
- **Weights match the old Google Fonts request (done 16 Dec 2026):** added
  `Inter-Medium.ttf` (500), `Inter-SemiBold.ttf` (600) and
  `PlayfairDisplay-Black.ttf` (900), static TrueType cuts from Google Fonts
  with the same font versions as the files already shipped. Added the matching
  `@font-face` rules and listed every file in `THIRD_PARTY_NOTICES.md`. PDF
  embedding still carries the four styles it uses (normal/bold/italic); the new
  faces are for the screen weights.
- **Why:** no third-party request at load, works offline, matches the fonts
  embedded in PDF export, and makes a strict `font-src 'self'` CSP possible.

### 4.2 CSP — done 16 Dec 2026

- **Decision:** CSP is the app's job, not the user's. It now ships in the app.
- `vite.config.ts` inserts the `<meta http-equiv="Content-Security-Policy">`
  tag into `index.html` after Vite's own HTML transforms. Every inline script
  in the final HTML is hashed with SHA-256, so the pre-paint theme script and
  the dev server's inline preamble are allowed without `'unsafe-inline'`.
- Policy in the meta tag:
  - `default-src 'self'`
  - `script-src 'self' 'sha256-…'` (theme script hash, plus any other inline
    script present in the final HTML)
  - `style-src 'self' 'unsafe-inline'` (React inline styles are used widely)
  - `img-src 'self' data:` (documents embed base64 data images)
  - `font-src 'self'`
  - `connect-src 'self'`
  - `worker-src 'self'` (import runs in a Web Worker)
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`
- `frame-ancestors 'none'` cannot be set from a meta tag. `public/_headers`
  adds it as a response header for hosts that read `_headers` files (Netlify,
  Cloudflare Pages). **GitHub Pages ignores `_headers`, so the live GitHub
  Pages site does not get `frame-ancestors` until the host or deploy target
  changes.**
- **Checked 16 Dec 2026** with headless Chrome against the built app served
  with the `_headers` CSP header: app booted with the theme set and no CSP
  violations or console errors; every self-hosted font face present at that
  check (12; the stylesheet now declares 15) loaded with widths distinct from
  the fallbacks; same-origin and `data:` images loaded
  and rendered in the editor; the import worker started and imported a
  synthetic `.pub` (worker script fetched from the app origin, 1 page); PNG
  export produced a valid 173,591-byte PNG and PDF export a valid
  188,887-byte PDF; no external requests were made. The dev server HTML also
  hashed both inline scripts correctly. `bun test` passed 144 tests and
  `npm run build` passed.

### 4.3 Size limits — done 16 Dec 2026

- **Caps implemented in `src/lib/files.ts`:**
  - `.pub` / `.presswork` open or import: **50 MB** (`MAX_DOCUMENT_BYTES`).
    `checkDocumentSize` runs in `App.tsx` before the file is read or parsed.
    Message: `<name> is too large to open (<size>). The limit is 50 MB.`
  - Single image: **10 MB** (`MAX_IMAGE_BYTES`). When a picture is over the
    limit, `readImageFile` asks: `That picture is too large (<size>). The limit
    is 10 MB. Do you want Presswork to compress it?` If the user agrees,
    `compressImageFile` redraws the picture on a canvas and lowers quality and
    size until it fits (WebP first to keep transparency, then JPEG on white).
    If the user declines, the picture is not added and the toast says so. The
    error is shown as a toast from the Ribbon, the Inspector and canvas drops.
  - **Checked in headless Chrome 16 Dec 2026** against the built app served
    with the CSP header: a 21.05 MB (2600 × 2600) noise PNG opened the dialog
    (`That picture is too large (20.1 MB). The limit is 10 MB. Do you want
    Presswork to compress it?`); accepting added a `data:image/webp;base64`
    picture of 1.86 MB (1950 × 1950, rendered in the page) and the autosaved
    draft contained the picture (data URL 2.48 MB), with no storage-full
    message. No CSP violations, no `blob:` requests and no console errors. The
    source is read as a `data:` URL so `img-src 'self' data:` allows it.
    - Compression now stops below `MAX_DRAFT_IMAGE_BYTES` (2 MB), so the
      picture's data URL fits the ~5 MB `localStorage` quota. If a draft still
      hits the quota (for example an uncompressed picture), `storeDraft` retries
      without the largest pictures and reports how many were left out. The
      status bar shows `Draft saved without large pictures` and the toast says:
      `Browser storage is full. The draft was saved without 1 large picture.
      Save a .presswork file to keep the full document.` If even that fails, the
      draft is not saved and the full-storage message stays.
  - `localStorage` drafts/recents: browser quota is roughly **5–10 MB per
    origin** across all keys. Do not rely on it for big documents.
- **Quota errors on save:** `storeDraft` returns `false` when `setItem` throws
  (quota or storage unavailable). `useEditor` sets `saveError` with
  `SAVE_FULL_MESSAGE` ("Browser storage is full, so the draft was not saved.
  Save the publication as a .presswork file to keep your changes."). The
  status bar shows `Draft not saved: storage full`, and `App` shows the full
  message as an error toast once. A later successful save clears the warning.
  The recent list still drops its oldest row to fit.
- **How users manage them:** compress or resize images before import, export a
  `.presswork` file and keep recents/drafts small (the 5-row recent list already
  trims old entries), or clear drafts.

### 4.4 Unencrypted `localStorage` snapshots — is it resolved?

- **Active-content risk: resolved.** Draft and recent snapshots are sanitized
  and normalized when read, so a tampered entry cannot run scripts, load
  external resources or inject unsafe colours/HTML. Combined with the CSP, the
  impact of tampering is contained.
- **Confidentiality: not resolved.** Snapshots remain plain text in
  `localStorage`; any script on the origin (including a future XSS) or anyone
  with access to the browser profile can read document contents.
- **If confidentiality is needed later:**
  - passphrase-based encryption with WebCrypto (AES-GCM, key derived with
    PBKDF2/Argon2 via `crypto.subtle`), unlocked per session, or
  - OS-level secure storage (Keychain/DPAPI/libsecret via the desktop shell),
    which does not fit a plain web app.
  - Either way: encrypt the whole snapshot (including metadata), store a
    version tag, and handle wrong passphrase / corrupt ciphertext without
    losing the draft. This is a new feature, not a bug fix.

### 4.5 Brand mark and app icons — done 16 Dec 2026

- The old mark (a rounded-corner document outline with three lines on an
  orange tile) was replaced by a letterpress colophon: a Didone `P` on an
  engraved plate with a clipped-corner frame and a shallow deboss.
- The `P` has the thick-thin strokes of Playfair Display (the wordmark face),
  with a heavy slab serif and foot. The frame is an octagonal clipped-corner
  rule (51 × 51 in a 64-unit grid, stroke 1.6, opacity 0.55). A dark rust copy
  of the `P`, offset by 0.55 units, gives the pressed-into-ink shadow.
- The mark is drawn once in a 64-unit grid: `public/favicon.svg` is the source
  and `Icon.tsx` (`logo`) carries the same paths scaled to the 24-unit icon
  box. `StartScreen` and `Ribbon` render it at 30 px inside `.brand-mark`;
  the CSS tile is now `border-radius: 6px` with the SVG filling the tile, so
  the frame keeps the same proportion as the favicon.
- Icons were rasterized from the same artwork with headless Chrome:
  `icon-192.png` and `icon-512.png` (rounded tile, transparent corners) and
  `icon-maskable-512.png` (full-bleed tile, mark scaled 0.72 to stay inside
  the maskable safe zone).
- **Checked:** `npm run build` and `bun test`; the icon PNGs are 192, 512 and
  512 px, and the start screen and titlebar show the new mark (headless Chrome
  screenshot).

### 4.6 Landing footer, privacy statement and repo link — done 17 Dec 2026

- The start screen has a footer strip at the bottom (`StartScreen.tsx`,
  `.start-footer` in `styles.css`): left shows `Presswork 1.0.0 · © 2026
  Toshon Jennings`; right links to Privacy, What's new, Third-party notices,
  Licence, GitHub repo and GitHub profile (`https://github.com/toshon-jennings`).
  External links open in a new tab with `rel="noopener noreferrer"`.
  The privacy page footer also links the author name and profile.
- New static page `public/privacy.html` (copied to `dist/privacy.html`): plain
  English statement covering local file handling, the three `localStorage` keys
  (`presswork.draft.v1`, `presswork.recent.v1`, `presswork.theme.v1`), no
  cookies/analytics/external requests, GitHub Pages hosting logs, bundled
  third-party code/fonts, changes and contact. Shared CSS in `public/page.css`
  with light/dark `prefers-color-scheme` and bundled fonts, a strict meta CSP
  (`default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'`),
  and links back to the app and repo.
- Footer privacy link uses `./privacy.html`, so it works under the GitHub Pages
  subpath and in local preview/dev.
- `README.md` privacy section corrected (it still mentioned Google Fonts) and
  now links the privacy statement.
- Footer also links **GitHub profile** (`https://github.com/toshon-jennings`),
  and the privacy page footer links the author name to it.

### 4.7 What's new — done 17 Dec 2026

- New static page `public/whats-new.html`, listed first in the start-screen
  footer (after Privacy). It lists recent changes newest first: 17 Dec 2026
  (logo, footer, privacy statement, What's new page) and 16 Dec 2026
  (self-hosted fonts, recent projects, size limits, stricter checks and
  security policy).
- **Plain-language rule:** every entry is written in plain language (short
  sentences, common words, active voice, what changed for the user). The rule
  is recorded in a comment at the top of `whats-new.html` and here: add a new
  entry at the top for each release, and keep the wording plain.
- Shared styling moved from inline `<style>` in `privacy.html` to
  `public/page.css`, used by both pages. Their CSP meta tags now allow
  `style-src 'self'` instead of inline styles.
- No scrolling ticker: motion would distract on the start screen, needs pause
  and reduced-motion handling, and implies a live feed while the app is static
  and offline-first.

### 4.8 In-app info modals and Oxford commas — done 17 Dec 2026

- Privacy and What's new in the start-screen footer are now buttons that open
  `InfoDialog` (`src/components/InfoDialogs.tsx`) as modal windows instead of
  new tabs. The static pages remain at `public/privacy.html` and
  `public/whats-new.html` for direct links.
- Privacy wording fixed: "or run a script on this site" (was "or run script on
  this site").
- Oxford commas applied across the privacy statement, What's new, footer copy,
  and visible app strings (start screen, page setup, PDF export, template
  blurbs, import report text).

---

## 4.9 Approved plan: fixtures, wrap, tables, preflight and helpers — done 17 Dec 2026 (uncommitted)

All four phases of the approved plan are implemented in the working tree:

- **Phase 0:** tracked fixtures under `tests/fixtures/publisher/` (OfficeIMO MIT, Apache POI Apache 2.0), SHA-256 list, notices, diff baseline. See `docs/handoff.md` and `tests/fixtures/publisher/README.md`.
- **Phase 1:** text wrap end to end: Contents fields 0x04/0x05/0x46/0x47 and Escher 0x383–0x387, `WrapStyle` + `wrapAround`/`wrapIds`, `src/format/textWrap.ts`, wrapped line layout and shrink-to-fit, editor painting, PNG/PDF, Inspector controls, save/reopen. Tight, through, rotated and grouped outlines use the bounding rectangle and say so in the report.
- **Phase 2:** start-screen sample `.pub`, browser end-to-end script (`bun run e2e`).
- **Phase 3:** table cell fills and rules from CELLS type `0xa0`, merged cells, drawn in editor/PNG/PDF, save/reopen, Publisher PDF diffs recorded.
- **Phase 4:** preflight in the PDF export dialog, on-page import badges, live fields (`{{page}}`, `{{pages}}`, `{{date}}`, `{{title}}`), PICT v2 and WMF/EMF text and bitmaps, Word paste cleanup, document palette with contrast warnings, and CSV template merge.

Remaining approximations are listed under “Still open after this work” in `docs/handoff.md`.

## 5. Open follow-ups (not started)

Ordered by value:

1. ~~**Self-host fonts** in `index.html` / CSS~~ — **done 16 Dec 2026**;
   Inter 500/600 and Playfair Display 900 faces added and listed in
   `THIRD_PARTY_NOTICES.md`.
2. ~~**Add the CSP** as a `<meta>` policy with the theme-script hash and
   `_headers`~~ — **done 16 Dec 2026**; verified in headless Chrome (boot,
   fonts, images, worker import, PDF/PNG export, no violations).
   Remaining: GitHub Pages ignores `_headers`, so `frame-ancestors 'none'` is
   not applied on the current host. Move to a host that reads `_headers` or
   add a response header at the CDN/proxy if clickjacking protection is
   needed there.
3. ~~**File and image size caps** (50 MB document, 10 MB image) with clear
   rejection messages and handling for `localStorage` quota errors on save~~
   — **done 16 Dec 2026**; tests in `tests/security/limits.test.ts` and
   `tests/security/storage.test.ts`.
4. **Optional at-rest encryption** for draft/recent snapshots (WebCrypto
   passphrase design); decide whether to build it.
5. ~~**Re-run checks and add a browser smoke test**~~ — **done 17 Dec 2026**;
   `bun test` (179 tests across 23 files), `bun run build` and `bun run e2e`
   (headless Chrome: start screen, sample `.pub`, edit, PDF/PNG export) pass.
   Optional at-rest encryption (item 4) is still undecided.

---

## 6. File map (this body of work)

| Path | Change |
| --- | --- |
| `src/state/useEditor.ts` | Recent projects (`presswork.recent.v1`), draft/recent normalization on read, exported `loadDraftRecord` and `loadRecents` |
| `index.html` | Google Fonts links removed; placeholder for the CSP meta tag |
| `vite.config.ts` | Injects the theme script and the CSP meta tag; hashes every inline script |
| `src/styles.css` | Local `@font-face` rules for the 15 shipped fonts; recent list and footer styles |
| `public/_headers` | `Content-Security-Policy: frame-ancestors 'none'` for hosts that read `_headers` |
| `src/components/StartScreen.tsx` | Up to 5 recent projects below Templates; hidden when empty |
| `src/App.tsx` | Unified Recent list; wiring for recents and draft |
| `src/styles.css` | Recent list styles |
| `src/model/html.ts` | Allow-list `sanitizeRichHtml` and safe URL/style filtering |
| `src/lib/files.ts` | `safeImageSrc`, image type checks, 50 MB document and 10 MB image limits |
| `src/state/useEditor.ts` | `storeDraft` quota handling and `saveError` state |
| `src/components/StatusBar.tsx` | Shows the storage-full warning |
| `tests/security/limits.test.ts` | Document and image size limit tests |
| `src/model/render.ts` | `safeColor` (3/6/8-digit hex only) and fill/stroke guards |
| `src/format/project.ts` | `normalizeDoc`, hardened `parseProject` |
| `src/format/cfb.ts` | Bounds/loop/size hardening of the CFB reader |
| `src/format/pub/index.ts` | Escaped HTML/styles, cleaned font names |
| `src/export/pdf.ts`, `src/export/png.ts` | Safe image source guards |
| `src/components/Canvas.tsx`, `src/components/PageView.tsx`, `src/components/Ribbon.tsx`, `src/lib/theme.ts`, `src/lib/themeBoot.ts` | Earlier theme and editor work, now committed; `Ribbon.tsx` also uses the new brand mark |
| `tests/security/dom.ts` | jsdom DOM setup for tests |
| `tests/security/html.test.ts` | 5 sanitizer tests |
| `tests/security/images-colors.test.ts` | 5 image/colour tests |
| `tests/security/project.test.ts` | 6 normalization/parsing tests |
| `tests/security/storage.test.ts` | 4 storage tests |
| `tests/format/cfb.test.ts` | 4 added CFB hardening tests |
| `package.json`, `bun.lock` | `jsdom@26.1.0` dev dependency |
| `public/favicon.svg` | New letterpress `P` colophon mark |
| `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | Rasterized from the new mark |
| `src/components/Icon.tsx` | `logo` icon uses the colophon paths |
| `src/components/StartScreen.tsx`, `src/components/Ribbon.tsx` | Brand icon sized to fill the tile |
| `src/styles.css` | `.brand-mark` fills the tile and matches the favicon corner radius |
| `public/privacy.html` | Privacy statement page (static, light/dark, CSP meta) |
| `public/whats-new.html` | What's new page (static, plain language, newest first; plain-language rule at the top) |
| `public/page.css` | Shared styles for the privacy and What's new pages (light/dark) |
| `src/components/InfoDialogs.tsx` | Privacy and What's new modal windows opened from the footer |
| `src/components/StartScreen.tsx`, `src/styles.css` | Start-screen footer with version/copyright and links (Privacy, What's new, Third-party notices, Licence, GitHub repo, GitHub profile) |
| `README.md` | Privacy section updated to match self-hosted fonts and local storage |

All files above are tracked and committed. `public/icons/` and
`public/manifest.webmanifest` are in the repo (the icons use the new mark), and
`index.html` no longer loads Google Fonts; the 15 faces are self-hosted in
`public/fonts/`. Current checks (17 Dec 2026): `bun test` 151 pass across 21
files; `npm run build` pass.
