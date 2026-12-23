import { Dialog } from "./Dialogs";
import { WHATS_NEW_ENTRIES, WHATS_NEW_UPDATED } from "../content/whatsNew";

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
            There are two public copies. The one at{" "}
            <a href="https://presswork.studioos.dev/" target="_blank" rel="noopener noreferrer">
              presswork.studioos.dev
            </a>{" "}
            is hosted by Cloudflare, and the one at{" "}
            <a href="https://toshon-jennings.github.io/presswork/" target="_blank" rel="noopener noreferrer">
              toshon-jennings.github.io/presswork
            </a>{" "}
            is hosted by GitHub Pages. Like any web host, Cloudflare and GitHub may record basic request data such as
            your IP address, browser type, and the time of your visit. The author of Presswork does not use that data to
            identify you. Cloudflare handles it under the{" "}
            <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">
              Cloudflare Privacy Policy
            </a>{" "}
            and GitHub under the{" "}
            <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" target="_blank" rel="noopener noreferrer">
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
    <Dialog title="What's new" subtitle={`Updated ${WHATS_NEW_UPDATED}`} onClose={onClose} width={620}>
      <div className="info-doc">
        <p className="info-lede">New changes are listed first. Presswork is free and open source.</p>

        {WHATS_NEW_ENTRIES.map((entry, index) => (
          <section className="info-entry" key={index}>
            <p className="info-date">{entry.date}</p>
            <h3>{entry.title}</h3>
            <ul>
              {entry.items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
