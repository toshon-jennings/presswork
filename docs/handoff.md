# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | |
| --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0 (clean start), Phase 1 (corpus brief) |
| Next | Phase 2a, the page-by-page diff harness |

## Rules for one step

1. Read this note and `ROADMAP.md`. Check that the tree is clean.
2. Run the smallest check: `bun run build`, plus `bun test` or a browser check.
3. If the step touches import or export, run the auditor before the commit.
4. Commit, push, and wait for CI to pass.
5. Update the step status in `ROADMAP.md` and rewrite this note. Then stop and
   clear context.

## Last step: 1, corpus brief

- `fixtures/README.md` holds the list of files to collect, the table to fill in
  per pair, and a message that can be sent unchanged.
- `fixtures/` is ignored except that note, so real documents stay local.
- `ROADMAP.md` step 1 now has a status line.

## Next step: 2a, the page-by-page diff harness

Goal: make "looks close" measurable.

- Read: `ROADMAP.md` step 2, then `src/format/pub/index.ts` entry points and
  `src/export/png.ts` for how a page becomes pixels.
- Build: `scripts/diff.ts`. It imports a `.pub` file, renders each page to PNG,
  rasterises the reference PDF with `pdftoppm`, and writes a contact sheet plus a
  per-page difference score. Keep it dev-only; it is not part of the app bundle.
- Testing without fixtures: make a pair from one Publisher file by hand, or run
  the harness against a PDF that the app itself exported, which proves the
  plumbing but says nothing about fidelity. Label that run as such.
- Needs: `pdftoppm` from poppler on the machine that runs it. Check for it and
  print a clear message when it is missing.
- Done when: one command prints a contact sheet path and a score per page.

## Still open

- No fixture files yet, and the request message has not been sent. The user must
  send it from `fixtures/README.md`.
- The only test is the theme boot check. Phase 2b adds the parser tests.
- A few interface text greys share one token, so some light-mode labels are one
  shade off. Not urgent.
