import { useEffect, useRef, useState } from "react";
import { TEMPLATES } from "../model/doc";
import type { Doc } from "../model/types";
import type { RecentProject } from "../state/useEditor";
import { Icon } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";
import { InfoDialog, type InfoKind } from "./InfoDialogs";

interface StartScreenProps {
  onTemplate: (doc: Doc) => void;
  onBlank: () => void;
  onFiles: (files: FileList | File[]) => void;
  onSample: () => Promise<void>;
  recents: RecentProject[];
  hasDraft: boolean;
  onRecent: (entry: RecentProject) => void;
}

type Section = "new" | "open" | "recent";

function formatSavedAt(timestamp: number): string {
  const date = new Date(timestamp);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(
    [],
    sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" },
  );
}

export function StartScreen({ onTemplate, onBlank, onFiles, onSample, recents, hasDraft, onRecent }: StartScreenProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const recentRef = useRef<HTMLElement>(null);
  const autoSelected = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [section, setSection] = useState<Section>("new");
  const [info, setInfo] = useState<InfoKind | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);

  useEffect(() => {
    if (autoSelected.current) return;
    // Open on Recent when a draft exists, like the old draft shortcut.
    if (hasDraft && recents.length > 0) {
      autoSelected.current = true;
      setSection("recent");
    }
  }, [hasDraft, recents.length]);

  useEffect(() => {
    if (section === "recent") recentRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [section]);

  const openPicker = () => inputRef.current?.click();

  const drop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files?.length) onFiles(event.dataTransfer.files);
  };

  return (
    <div
      className={`start-screen ${dragging ? "is-dragging" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={drop}
    >
      <div className="start-grain" />
      <header className="start-header">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="logo" size={30} />
          </span>
          <span className="brand-name">Presswork</span>
          <span className="start-tagline">Open .pub files in your browser</span>
        </div>
        <ThemeToggle className="tb-icon" />
      </header>

      <div className="start-body">
        <nav className="start-rail" aria-label="Start">
          <span className="start-rail-title">Start</span>
          <button
            type="button"
            className="start-nav"
            aria-current={section === "new" ? "page" : undefined}
            onClick={() => setSection("new")}
          >
            <Icon name="plus" size={17} /> New
          </button>
          <button
            type="button"
            className="start-nav"
            aria-current={section === "open" ? "page" : undefined}
            onClick={() => setSection("open")}
          >
            <Icon name="folder" size={17} /> Open
          </button>
          <button
            type="button"
            className="start-nav"
            aria-current={section === "recent" ? "page" : undefined}
            disabled={!recents.length}
            onClick={() => setSection("recent")}
          >
            <Icon name="file" size={17} /> Recent
          </button>
          <span className="start-rail-note">
            <Icon name="lock" size={13} /> Files stay local.
          </span>
        </nav>

        <main className="start-pane">
          {section === "new" && (
            <section className="start-pane-section">
              <div>
                <h1 className="start-pane-title">New</h1>
                <p className="start-pane-lead">Start with an empty page. Add text frames, pictures, and shapes in the editor.</p>
              </div>
              <div>
                <button type="button" className="primary-button" onClick={onBlank}>
                  <Icon name="plus" size={17} /> Blank publication
                </button>
              </div>
            </section>
          )}

          {section === "open" && (
            <section className="start-pane-section">
              <div>
                <h1 className="start-pane-title">Open</h1>
                <p className="start-pane-lead">
                  Open a Publisher file (.pub or .puz) or a Presswork project. Your file stays on this computer.
                </p>
              </div>
              <div>
                <button type="button" className="primary-button" onClick={openPicker}>
                  <Icon name="pub" size={18} /> Choose a file
                </button>
              </div>
              <div className="sample-row">
                <button
                  type="button"
                  className="ghost-button"
                  disabled={sampleBusy}
                  onClick={async () => {
                    if (sampleBusy) return;
                    setSampleBusy(true);
                    try {
                      await onSample();
                    } finally {
                      setSampleBusy(false);
                    }
                  }}
                >
                  <Icon name="pub" size={16} /> {sampleBusy ? "Loading sample…" : "Try a sample .pub"}
                </button>
                <span className="sample-note">A licensed one-page Publisher file with text, a table, a picture and shapes.</span>
              </div>
              <div
                className={`drop-card ${dragging ? "active" : ""}`}
                onClick={openPicker}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && openPicker()}
              >
                <span className="drop-icon">
                  <Icon name="upload" size={20} />
                </span>
                <div>
                  <strong>Drop a file here</strong>
                  <span>You can drop a file anywhere on this window.</span>
                </div>
              </div>
            </section>
          )}

          <section className="start-templates">
            <div className="templates-heading">
              <span>Templates</span>
              <span className="rule" />
            </div>
            <div className="template-row">
              {TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className="template-chip"
                  title={template.blurb}
                  onClick={() => onTemplate(template.build())}
                >
                  <span className="template-swatch" style={{ background: template.swatch }}>
                    <span className="template-mini-page" />
                  </span>
                  <span className="template-chip-copy">
                    <strong>{template.name}</strong>
                    <span>{template.size}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          {recents.length > 0 && (
            <section ref={recentRef} className="start-recent" aria-labelledby="start-recent-title">
              <div className="templates-heading">
                <span id="start-recent-title">Recent projects</span>
                <span className="rule" />
              </div>
              <div className="recent-list">
                {recents.slice(0, 5).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="recent-project-row"
                    onClick={() => onRecent(entry)}
                  >
                    <span className="recent-project-name">{entry.title || "Untitled publication"}</span>
                    <span className="recent-project-pages">
                      {entry.pageCount} {entry.pageCount === 1 ? "page" : "pages"}
                    </span>
                    <span className="recent-project-date">{formatSavedAt(entry.savedAt)}</span>
                    <span className="recent-project-open">
                      Continue <Icon name="chevronRight" size={15} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </main>

        <aside className="start-info" aria-label="About Presswork">
          <span className="start-info-kicker">New here?</span>
          <h2>Your .pub files still open.</h2>
          <p>Microsoft ended Publisher. Presswork opens your files here and lets you edit them.</p>
          <ul className="start-info-list">
            <li>
              <Icon name="check" size={14} /> Opens .pub and .puz files
            </li>
            <li>
              <Icon name="check" size={14} /> Saves PDF, PNG, and projects
            </li>
            <li>
              <Icon name="check" size={14} /> Nothing is uploaded
            </li>
          </ul>
        </aside>
      </div>

      <footer className="start-footer">
        <span className="start-footer-info">Presswork 1.3.0 · © 2026 Toshon Jennings</span>
        <nav className="start-footer-links" aria-label="About Presswork">
          <button type="button" onClick={() => setInfo("privacy")}>
            Privacy
          </button>
          <button type="button" onClick={() => setInfo("whatsNew")}>
            What's new
          </button>
          <a
            href="https://github.com/toshon-jennings/presswork/blob/main/THIRD_PARTY_NOTICES.md"
            target="_blank"
            rel="noopener noreferrer"
          >
            Third-party notices
          </a>
          <a
            href="https://github.com/toshon-jennings/presswork/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
          >
            Licence
          </a>
          <a
            href="https://github.com/toshon-jennings/presswork"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub repo
          </a>
          <a
            href="https://github.com/toshon-jennings"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub profile
          </a>
        </nav>
      </footer>

      <input
        ref={inputRef}
        type="file"
        accept=".pub,.puz,.presswork,.json,application/octet-stream"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />

      {info && <InfoDialog kind={info} onClose={() => setInfo(null)} />}
    </div>
  );
}
