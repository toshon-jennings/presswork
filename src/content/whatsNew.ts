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

export const WHATS_NEW_UPDATED = "29 December 2026";

export const WHATS_NEW_ENTRIES: WhatsNewEntry[] = [
  {
    date: "29 December 2026",
    title: "Dashed lines look dashed",
    items: [
      "Dashed, dotted, and dash-dot lines now show their pattern on the page while you edit, the same as in PDF and PNG files.",
      "A line with its outline turned off is now hidden on the page. PDF and PNG files already left it out.",
    ],
  },
  {
    date: "27 December 2026",
    title: "A preview for shared links",
    items: [
      "When you share a link to Presswork, apps that show link previews can display a halftone sunset and a short description of the editor.",
    ],
  },
  {
    date: "24 December 2026",
    title: "A view from the print shop",
    items: [
      "The desktop background is now a landscape printed in halftone dots. It follows your clock from sunrise to moonlight, and the inks slip out of line when you move the pointer over it.",
      "A Show desktop button at the right end of the taskbar hides every window. Click it again to bring them back.",
    ],
  },
  {
    date: "24 December 2026",
    title: "Press Check and a newer desktop",
    items: [
      "Press Check in the Start menu prints your page in four inks, slightly out of line. Move the plates until they match, check the dots with a loupe, then approve the sheet. You can save the print as a PNG, misprint included.",
      "The desktop has a newer look: flat title bars, a dark taskbar with the date, and a Start menu with a tile for Press Check.",
    ],
  },
  {
    date: "23 December 2026",
    title: "A way back to StudioOS",
    items: ["The taskbar now has a link back to StudioOS. Presswork saves your draft as the page closes."],
  },
  {
    date: "23 December 2026",
    title: "A new web address",
    items: ["Presswork is now also at presswork.studioos.dev. Recent projects are saved separately for each address."],
  },
  {
    date: "23 December 2026",
    title: "Outlines and bold text show correctly",
    items: [
      "Shapes with an outline and no fill now show only the outline. Before, they showed as solid blocks.",
      "Bold, italic, and underline set on a whole text box now show on the page.",
      "Ovals now keep their true shape on the page.",
      "PDF and PNG files now match the page more closely. Rounded corners, dashed lines, and rotated text are fixed.",
    ],
  },
  {
    date: "23 December 2026",
    title: "A desktop with a Start menu",
    items: [
      "Presswork now opens as a window on a desktop, with a taskbar and a Start menu. Move, minimize, maximize, or close the window. On small screens it fills the space above the taskbar.",
      "Print Shop '97 in the Start menu has three old-style publications: a garage sale flyer, a lost cat poster, and a certificate. Open one and edit it.",
      "Typesetter in the Start menu is a small game. Catch the falling letters to set a headline before the press rolls, then open the front page in Presswork.",
      "Shut Down is in the Start menu too. It is safe to try, and your publication stays as you left it.",
    ],
  },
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
