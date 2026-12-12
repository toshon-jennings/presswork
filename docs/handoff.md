# Handoff

This note carries the work from one step to the next. Read it with `ROADMAP.md`,
then open the files the current step names. Old conversations are not needed.

## Where we are

| | |
| --- | --- |
| Plan | the approved 25-step plan, phases 0 to 10 |
| Done | Phase 0, clean start |
| Next | Phase 1, corpus brief |

## Rules for one step

1. Read this note and `ROADMAP.md`. Check that the tree is clean.
2. Run the smallest check: `bun run build`, plus `bun test` or a browser check.
3. If the step touches import or export, run the auditor before the commit.
4. Commit, push, and wait for CI to pass.
5. Update the step status in `ROADMAP.md` and rewrite this note. Then stop and
   clear context.

## Last step: 0, clean start

- Committed the master-page merge in `src/format/pub/index.ts` with its README
  row, and the roadmap status that goes with it.
- Added `LICENSE` (MIT), `fixtures/` to `.gitignore`, `bun run test` with the
  first test in `tests/themeBoot.test.ts`, a test step in
  `.github/workflows/deploy.yml`, and this note.
- Fixed the stale `~/projects/presswork` path in the roadmap's picking-up list.

## Next step: 1, corpus brief

Write the two files that ask for the files, then send the ask.

- Read: `ROADMAP.md`, section "The corpus brief for step 1".
- Write: `fixtures/README.md`, which describes what each fixture must exercise
  and what to record with it, and one short message the coworker can receive
  unchanged.
- Do not change importer code in this step.
- Done when: both files are committed. The ask then survives a context clear.

## Still open

- No fixture files yet. Until they arrive, every result that needs ground truth
  must say "unverified against Publisher PDFs".
- The only test is the theme boot check. Phase 2b adds the parser tests.
- The interface has a few text greys that share one token, so a few light-mode
  labels are one shade off. Not urgent.
