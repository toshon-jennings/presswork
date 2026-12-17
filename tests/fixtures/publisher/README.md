# Publisher fixtures

Small, licensed `.pub` files from other authors, kept so the importer, text
wrap and export code can be checked against real files and, for the OfficeIMO
set, against PDFs exported by Microsoft Publisher itself.

All files here are redistributable under the licences beside them. Personal or
private files stay in the ignored top-level `fixtures/` folder.

## Sources

- **EvotecIT/OfficeIMO** — `Sources/OfficeIMO.Publisher.Tests/Fixtures` at commit
  `cf50651d0416a603b85fe0e339a83109bc5b66da`.
  <https://github.com/EvotecIT/OfficeIMO/tree/cf50651d0416a603b85fe0e339a83109bc5b66da/Sources/OfficeIMO.Publisher.Tests/Fixtures>
  The Publisher-authored controls use OfficeIMO's MIT licence (© 2022 Evotec;
  copy in `officeimo/LICENSE.txt`). The upstream POI terms in the OfficeIMO
  folder are retained in `apache-poi/LICENSE.txt` and `apache-poi/NOTICE.txt`.
- **Apache POI** — `test-data/publisher` at commit
  `66109187d12b72696ea02101cec765d77d9bbdc9`.
  <https://github.com/apache/poi/tree/66109187d12b72696ea02101cec765d77d9bbdc9/test-data/publisher>
  Apache License 2.0; notices copied into `apache-poi/`.

## What is here

| File(s) | Origin | What it covers |
| --- | --- | --- |
| `officeimo/native-authored.pub` + `.pdf` + `.json` | Microsoft Publisher 16.0, OfficeIMO MIT | One page: text frame, two-colour gradient, dashed line, rotated diamond and 2 × 2 table. Used as the start-screen sample. |
| `officeimo/WrapObjectOrderLargerLeft/` | Publisher 16.0, OfficeIMO MIT | One column, two obstacles (rectangle and picture), 6 pt wrap distances, largest-side wrap. Text stays on the larger left side. |
| `officeimo/WrapObjectOrderLargerTie/` | Publisher 16.0, OfficeIMO MIT | Largest-side wrap with equal free widths; Publisher chooses the left side. |
| `officeimo/WrapObjectOrderLargerColumns/` | Publisher 16.0, OfficeIMO MIT | Two-column frame with two obstacles; first column chooses left, second is unobstructed. |
| `officeimo/WrapObjectOrderLeft/` | Publisher 16.0, OfficeIMO MIT | Left-only wrap; the right side stays blank. |
| `officeimo/WrapObjectOrderRight/` | Publisher 16.0, OfficeIMO MIT | Right-only wrap. |
| `officeimo/WrapObjectOrderNone/` | Publisher 16.0, OfficeIMO MIT | Wrap off for both obstacles. |
| `officeimo/WrapObjectOrderDefaults/` | Publisher 16.0, OfficeIMO MIT | Publisher's default obstacle wrap settings. |
| `officeimo/WrapObjectOrderOutside/` | Publisher 16.0, OfficeIMO MIT | Obstacles sit outside the frame; text is unchanged. |
| `officeimo/TableMergedDecoration/` | Publisher 16.0, OfficeIMO MIT | Three-row, four-column merged table with fills and rules. |
| `officeimo/TableUtilityPairFills/` | Publisher 16.0, OfficeIMO MIT | Two tables; second table gets solid cell fills. |
| `officeimo/TableUtilityPairBorders/` | Publisher 16.0, OfficeIMO MIT | Two tables; second table gets shared cell borders. |
| `officeimo/TableUtilityPairStyled/` | Publisher 16.0, OfficeIMO MIT | Combined table fills and borders. |
| `officeimo/MultipleMasters/` | Publisher 16.0, OfficeIMO MIT | Two single-page masters applied A/B/A across three pages. |
| `officeimo/TwoPageMaster/` | Publisher 16.0, OfficeIMO MIT | Default first-page master plus a two-page left/right master. |
| `officeimo/Newsletter/` | Publisher 16.0, OfficeIMO MIT | Two-page linked story and a picture. |
| `officeimo/LinkedStory/` | Publisher 16.0, OfficeIMO MIT | Linked text frames. |
| `officeimo/Brochure/` | Publisher 16.0, OfficeIMO MIT | Two landscape pages with three panels each. |
| `officeimo/PictureCropped/` | Publisher 16.0, OfficeIMO MIT | Picture with non-zero crop and a shared master picture. |
| `apache-poi/SampleNewsletter.pub` | Apache POI, Apache 2.0 | Six-page newsletter with linked frames, master furniture, pictures and tables. |
| `apache-poi/SampleBrochure.pub` | Apache POI, Apache 2.0 | Brochure with linked stories and pictures. |

`SHA256SUMS` holds the SHA-256 of every `.pub` and `.pdf` file. The OfficeIMO
contract JSON beside `native-authored.pub` records the Publisher version (16.0)
and the hashes of the file and its reference PDF.

## How to run a comparison

```sh
bun run diff tests/fixtures/publisher/officeimo/WrapObjectOrderLargerLeft/native-wrapobjectorderlargerleft.pub \
  tests/fixtures/publisher/officeimo/WrapObjectOrderLargerLeft/native-wrapobjectorderlargerleft.pdf
bun run fitcheck tests/fixtures/publisher/officeimo/WrapObjectOrderLargerLeft/native-wrapobjectorderlargerleft.pub
```

The diff writes its score, contact sheet and report under `fixtures/diff/`.
