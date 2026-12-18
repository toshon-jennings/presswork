import { Dialog } from "./Dialogs";

export type InfoKind = "privacy" | "whatsNew";

const GITHUB_REPO = "https://github.com/toshon-jennings/presswork";

export function InfoDialog({ kind, onClose }: { kind: InfoKind; onClose: () => void }) {
  if (kind === "privacy") {
    return (
      <Dialog title="Privacy statement" subtitle="Effective 17 December 2026" onClose={onClose} width={640}>
        <div className="info-doc">
          <p className="info-lede">
            Presswork runs in your browser. It has no accounts, no server, and no analytics. It does not collect,
            sell, or share your documents or personal data.
          </p>

          <h3>Files you open, edit, and export</h3>
          <p>
            When you open a publication, the file is read inside your browser tab. Import, editing, and export (PDF,
            PNG, and <code>.presswork</code> files) all happen on your computer. Nothing you open, edit, or export is
            uploaded. Exports are saved wherever your browser downloads folder or file picker puts them.
          </p>

          <h3>What Presswork saves in your browser</h3>
          <p>Presswork uses your browser's local storage for three things:</p>
          <ul>
            <li>
              <code>presswork.draft.v1</code> — an autosaved copy of the publication you are editing, so you can
              continue after a reload.
            </li>
            <li>
              <code>presswork.recent.v1</code> — up to five recent projects (name, page count, date, and document
              content), shown on the start screen.
            </li>
            <li>
              <code>presswork.theme.v1</code> — your choice of light or dark interface.
            </li>
          </ul>
          <p>
            This data stays in this browser on this device. It is not sent to the author or to anyone else. To remove
            it, clear the site data for Presswork in your browser settings, or use a private window.
          </p>
          <p className="info-note">
            Local storage is not encrypted. Anyone who can use this browser profile or run a script on this site can
            read the saved draft and recent projects. Do not keep sensitive documents in browser storage on a shared
            computer.
          </p>

          <h3>Cookies, analytics, and other sites</h3>
          <p>
            Presswork sets no cookies and uses no analytics, advertising, or tracking. All app files, fonts, and
            images come from the same site as the app. The app makes no requests to other sites. Links in the footer
            open other sites only when you click them.
          </p>

          <h3>Hosting</h3>
          <p>
            The public copy at{" "}
            <a href="https://toshon-jennings.github.io/presswork/" target="_blank" rel="noopener noreferrer">
              toshon-jennings.github.io/presswork
            </a>{" "}
            is hosted by GitHub Pages. Like any web host, GitHub may record basic request data such as your IP
            address, browser type, and the time of your visit in its server logs. The author of Presswork does not
            receive or use that data. GitHub handles it under the{" "}
            <a
              href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub Privacy Statement
            </a>
            . If you use a copy hosted somewhere else, that host's privacy policy applies.
          </p>

          <h3>Third-party code and fonts</h3>
          <p>
            Presswork bundles third-party code and fonts (React, jsPDF, Vite, and several open-licensed font families)
            with the app. They run locally and send no data. See the{" "}
            <a href={`${GITHUB_REPO}/blob/main/THIRD_PARTY_NOTICES.md`} target="_blank" rel="noopener noreferrer">
              third-party notices
            </a>{" "}
            and the{" "}
            <a href={`${GITHUB_REPO}/blob/main/LICENSE`} target="_blank" rel="noopener noreferrer">
              MIT licence
            </a>
            .
          </p>

          <h3>Changes and contact</h3>
          <p>
            If this statement changes, the new version will be posted on this page with a new date. Questions or
            concerns? Open an issue in the{" "}
            <a href={`${GITHUB_REPO}/issues`} target="_blank" rel="noopener noreferrer">
              GitHub repository
            </a>
            .
          </p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="What's new" subtitle="Updated 17 December 2026" onClose={onClose} width={620}>
      <div className="info-doc">
        <p className="info-lede">New changes are listed first. Presswork is free and open source.</p>

        <section className="info-entry">
          <p className="info-date">17 December 2026</p>
          <h3>Closer Publisher imports and publishing helpers</h3>
          <ul>
            <li>
              Tables with cell fills and rules now import as editable tables. Merged cells keep their shape too.
            </li>
            <li>
              Text can wrap around objects. Set wrap mode, sides, and distances in the Inspector, and the editor, PNG,
              and PDF all use the same flow.
            </li>
            <li>
              Live fields for page number, page count, date, and title. Insert them from the Insert tab, edit their
              source text, and see the current value on the page and in exports.
            </li>
            <li>
              Preflight in the PDF export window lists overflowing text, low-resolution pictures, content near the trim
              edge, empty pages, substituted fonts, and crop marks with too little bleed.
            </li>
            <li>
              Import notes such as table rebuilds, skipped pictures, and approximated wrap outlines now appear as small
              clickable badges above the page. They are never saved in the document.
            </li>
            <li>
              PICT pictures now draw, and WMF and EMF clip art now draws text and inline bitmaps instead of losing
              them.
            </li>
            <li>Paste from Word keeps headings, bold text, and simple bulleted or numbered lists.</li>
            <li>The Design tab shows the document palette and warns when text contrast is below 4.5:1.</li>
            <li>
              Merge a CSV into a template from the Insert tab. Each row becomes a page, with column values filled into
              placeholders such as {"{{Name}}"}.
            </li>
            <li>
              The start screen sample is now a real Publisher file, and a browser end-to-end check exercises the start
              screen, import, editing, PDF export, and PNG export.
            </li>
            <li>
              The File tab is now compact. Its seven buttons fit in one row on common screen widths, and no label is
              cut off.
            </li>
          </ul>
        </section>

        <section className="info-entry">
          <p className="info-date">17 December 2026</p>
          <h3>New logo and clearer information</h3>
          <ul>
            <li>
              New logo: a large P on a rust plate, in the style of letterpress printing. It shows in the app, in the
              browser tab, and on the app icons.
            </li>
            <li>
              New footer on the start screen. Privacy and this page open in a window inside the app. The footer also
              links to the licence, third-party notices, the GitHub repo, and the author's GitHub profile.
            </li>
            <li>
              New privacy statement. It explains in plain words what stays on your device and what the app stores in
              your browser.
            </li>
            <li>New What's new window, so changes are easy to find.</li>
          </ul>
        </section>

        <section className="info-entry">
          <p className="info-date">16 December 2026</p>
          <h3>Faster loading and safer files</h3>
          <ul>
            <li>
              Fonts now come with the app. Presswork no longer loads fonts from Google, so it starts faster and works
              offline.
            </li>
            <li>New Recent projects list on the start screen. Reopen a recent project with one click.</li>
            <li>
              Large picture or file? When a picture is over 10 MB, Presswork offers to make it smaller. Files over
              50 MB are stopped with a clear message.
            </li>
            <li>
              Stricter checks on opened files and saved drafts. Bad data cannot add scripts or links to other sites
              to the app.
            </li>
            <li>
              The app now has a stricter security policy. When browser storage is full, Presswork says so and tells
              you how to save your work as a file.
            </li>
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
