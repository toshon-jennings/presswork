# Fixtures

Ground-truth Publisher files go here. Git ignores everything in this folder
except this note, so a sensitive document can sit here without reaching the
repository.

Put each `.pub` file next to the PDF that Publisher exported from it, with the
same name:

```
newsletter.pub
newsletter.pdf
```

The PDF is the ground truth. The `.pub` file is the input.

Then run `bun run diff fixtures/newsletter.pub fixtures/newsletter.pdf`. It
writes a per-page score, a contact sheet and a report into
`fixtures/diff/newsletter/`. That folder is ignored by git too.

## What to collect

Three to five files, covering:

| Kind of file | What it exercises |
| --- | --- |
| One-page flyer with photos and display type | Pictures, large type, colour |
| Multi-page newsletter with master pages and page numbers | Linked frames, master furniture, page setup |
| Table-heavy document (price list, schedule, roster) | Table structure, column widths |
| Picture- or clip-art-heavy document | Picture formats, crop and fit |
| The oldest and the newest Publisher version you have | Format differences |

## What to record with each pair

| File | Publisher version | Fonts used | Print or screen | Can it be shared? | Notes |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Add any file the coworker mentions but cannot send. A named example is still
useful.

## The message to send

Send this unchanged:

> Hello — I am building a tool that opens Microsoft Publisher files. To test it
> honestly, I need a few real documents, not made-up ones.
>
> Could you send me 3 to 5 `.pub` files that you use, and for each one a PDF
> exported from Publisher? The PDF is my reference, so please export it from the
> same file without changes.
>
> Useful kinds: a one-page flyer with photos, a multi-page newsletter with page
> numbers, something with tables, and anything picture-heavy. One old file and
> one new file would help too.
>
> For each file, please tell me: the Publisher version, the fonts it uses, and
> whether it is for print or screen. If a file is confidential, tell me and I
> will not use it.
>
> Thank you.

## Until the files arrive

Every result that needs a Publisher-exported PDF as its reference must say
"unverified against Publisher PDFs". Apache POI's sample files are the fallback
for structural work.
