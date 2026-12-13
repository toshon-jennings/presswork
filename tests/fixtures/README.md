# Test fixtures

Small files that another program wrote, so the readers in `src/format/pictures/`
are not checked only against bytes the tests write themselves. The expected
pixels are in `tests/pictures.test.ts`. Git tracks this folder; the `.pub`
fixtures in the top-level `fixtures/` folder stay local.

## The files

| File | Where it comes from | What it holds |
| --- | --- | --- |
| `libtiff-rgb-lzw.tif` | ImageMagick 7 with libtiff 4.7.2 | A 4 × 3 picture of twelve known colours: red, green, blue, white; black, grey, yellow, cyan; and four tints. LZW compression with predictor 2 |
| `libtiff-rgb-msb.tif` | The same picture, written again | Uncompressed, and every value stored high byte first |
| `libtiff-palette.tif` | The same picture, reduced to four colours | 2-bit palette with the colour map libtiff wrote |
| `poi-file-45.wmf` | Apache POI test data (`test-data/slideshow/file-45.wmf`), Apache-2.0 | A Windows metafile stored in a PowerPoint file: a placeable header, 60 ellipses, 35 polylines, one bitmap and some text |
| `poi-vector-image.emf` | Apache POI test data (`test-data/document/vector_image.emf`), Apache-2.0 | An Enhanced Metafile stored in a Word file: a 706 × 578 window, one black pen, four solid #b2b2b2 brushes, five ellipses, five rectangles, eight polygons and some text |

## How the TIFF files were made

```sh
printf 'P3\n4 3\n255\n255 0 0  0 255 0  0 0 255  255 255 255\n0 0 0  128 128 128  255 255 0  0 255 255\n10 20 30  40 50 60  70 80 90  200 150 100\n' > src.ppm
magick src.ppm -compress lzw rgb-lzw.tif
magick src.ppm -compress none -define tiff:endian=msb rgb-msb.tif
magick src.ppm -type palette -colors 4 -compress none palette.tif
```

## What the metafile holds

The WMF draws its picture with solid black brushes and one-unit black pens. It
also asks for text and for a bitmap, which this reader does not draw; the tests
check that it says so. Thirty of its ellipses are drawn with a hollow brush
(style 1), which leaves no fill, and the tests check that the painter keeps it
empty. A hatched or patterned brush fills nothing either, and the report says
that the pattern was lost.

The EMF names its own starting point: its header is 88 bytes, and a header that
carries a description is longer, so the tests also read one with a 112-byte
header. Every drawing record in it uses the [MS-EMF] numbers, which is how the
fixture found that this reader had several of them wrong.
