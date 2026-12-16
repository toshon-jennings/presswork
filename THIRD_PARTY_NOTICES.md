# Third-party notices

Presswork's Microsoft Publisher (`.pub`) importer is a hand-written TypeScript port of
the approaches used by two open-source projects. No code from Microsoft Publisher is
included.

## PubBridge

- Project: PubBridge — a JavaScript reader for Microsoft Publisher files
- Author: Korbin Carter
- License: MIT
- https://github.com/korbincarter/pubbridge

The CFB/Escher/Quill parsing strategy and the mapping of Publisher records to an
editable document model are adapted from PubBridge.

```
MIT License

Copyright (c) Korbin Carter

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## libmspub

- Project: libmspub — a library for parsing Microsoft Publisher files
- License: Mozilla Public License 2.0
- https://git.libreoffice.org/libmspub

Record layouts and constants in the importer were checked against libmspub's
implementation. libmspub is licensed under the MPL-2.0; its source is not
redistributed here. A copy of the license is available at
https://www.mozilla.org/en-US/MPL/2.0/.

## Bundled fonts

The PDF export carries these families in the file, so the text keeps its own
shapes and widths. The files are the static TrueType cuts served by Google
Fonts, in `public/fonts`, and each family is under the SIL Open Font License
1.1 (a copy is in `public/fonts/OFL.txt`):

| Family | Author | Source | Files |
| --- | --- | --- | --- |
| Inter | Rasmus Andersson | https://fonts.google.com/specimen/Inter | Inter-Regular, Inter-Medium, Inter-SemiBold, Inter-Bold, Inter-Italic |
| Playfair Display | Claus Eggers Sørensen | https://fonts.google.com/specimen/Playfair+Display | PlayfairDisplay-Regular, PlayfairDisplay-Bold, PlayfairDisplay-Black, PlayfairDisplay-Italic |
| Source Serif 4 | Frank Grießhammer (Adobe) | https://fonts.google.com/specimen/Source+Serif+4 | SourceSerif4-Regular, SourceSerif4-SemiBold, SourceSerif4-Italic |
| Archivo Black | Omnibus-Type | https://fonts.google.com/specimen/Archivo+Black | ArchivoBlack-Regular |
| Space Mono | Colophon Foundry | https://fonts.google.com/specimen/Space+Mono | SpaceMono-Regular, SpaceMono-Bold |

The copyright line for each family is on its Google Fonts page. The fonts are
shipped unmodified, and they are used here only as fonts.

## Runtime libraries

- React and React DOM — MIT — https://react.dev
- jsPDF — MIT — https://github.com/parallax/jsPDF
- Vite — MIT — https://vite.dev

All product names, logos and brands are the property of their respective owners.
Microsoft and Microsoft Publisher are trademarks of Microsoft Corporation.
Presswork is not affiliated with or endorsed by Microsoft.
