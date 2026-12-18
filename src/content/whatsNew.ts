/**
 * Shared What's new content for the static page and the in-app window.
 *
 * Keep entries in plain language: short sentences, common words, and the
 * active voice. Write dates as "17 December 2026". Say what changed for the
 * user, not how the code works. Add new entries at the top.
 */
export interface WhatsNewEntry {
  date: string;
  title: string;
  items: string[];
}

export const WHATS_NEW_UPDATED = "17 December 2026";

export const WHATS_NEW_ENTRIES: WhatsNewEntry[] = [
  {
    date: "17 December 2026",
    title: "Closer Publisher imports and publishing helpers",
    items: [
      "Tables with cell fills and rules now import as editable tables. Merged cells keep their shape too.",
      "Text can wrap around objects. Set wrap mode, sides, and distances in the Inspector, and the editor, PNG, and PDF all use the same flow.",
      "Live fields for page number, page count, date, and title. Insert them from the Insert tab, edit their source text, and see the current value on the page and in exports.",
      "Preflight in the PDF export window lists overflowing text, low-resolution pictures, content near the trim edge, empty pages, substituted fonts, and crop marks with too little bleed.",
      "Import notes such as table rebuilds, skipped pictures, and approximated wrap outlines now appear as small clickable badges above the page. They are never saved in the document.",
      "PICT pictures now draw, and WMF and EMF clip art now draws text and inline bitmaps instead of losing them.",
      "Paste from Word keeps headings, bold text, and simple bulleted or numbered lists.",
      "The Design tab shows the document palette and warns when text contrast is below 4.5:1.",
      "Merge a CSV into a template from the Insert tab. Each row becomes a page, with column values filled into placeholders such as {{Name}}.",
      "The start screen sample is now a real Publisher file, and a browser end-to-end check exercises the start screen, import, editing, PDF export, and PNG export.",
      "The File tab is now compact. Its seven buttons fit in one row on common screen widths, and no label is cut off.",
    ],
  },
  {
    date: "17 December 2026",
    title: "New logo and clearer information",
    items: [
      "New logo: a large P on a rust plate, in the style of letterpress printing. It shows in the app, in the browser tab, and on the app icons.",
      "New footer on the start screen. Privacy and this page open in a window inside the app. The footer also links to the licence, third-party notices, the GitHub repo, and the author's GitHub profile.",
      "New privacy statement. It explains in plain words what stays on your device and what the app stores in your browser.",
      "New What's new window, so changes are easy to find.",
    ],
  },
  {
    date: "16 December 2026",
    title: "Faster loading and safer files",
    items: [
      "Fonts now come with the app. Presswork no longer loads fonts from Google, so it starts faster and works offline.",
      "New Recent projects list on the start screen. Reopen a recent project with one click.",
      "Large picture or file? When a picture is over 10 MB, Presswork offers to make it smaller. Files over 50 MB are stopped with a clear message.",
      "Stricter checks on opened files and saved drafts. Bad data cannot add scripts or links to other sites to the app.",
      "The app now has a stricter security policy. When browser storage is full, Presswork says so and tells you how to save your work as a file.",
    ],
  },
];
