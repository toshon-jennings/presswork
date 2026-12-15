import { useEffect, useRef, useState } from "react";
import { TEMPLATES } from "../model/doc";
import type { Doc } from "../model/types";
import { Icon } from "./Icon";
import { ThemeToggle } from "./ThemeToggle";

interface StartScreenProps {
  onTemplate: (doc: Doc) => void;
  onBlank: () => void;
  onFiles: (files: FileList | File[]) => void;
  onRestore: (doc: Doc) => void;
}

type Section = "new" | "open" | "recent";

export function StartScreen({ onTemplate, onBlank, onFiles, onRestore }: StartScreenProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [section, setSection] = useState<Section>("new");
  const [draft, setDraft] = useState<{ doc: Doc; savedAt: number } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("presswork.draft.v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) as { doc?: Doc; savedAt?: number };
      if (parsed.doc && Array.isArray(parsed.doc.pages) && parsed.doc.pages.length) {
        setDraft({ doc: parsed.doc, savedAt: parsed.savedAt ?? Date.now() });
        setSection("recent");
      }
    } catch {
      // ignore an unreadable draft
    }
  }, []);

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
            <Icon name="logo" size={22} />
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
            onClick={() => setSection("recent")}
          >
            <Icon name="file" size={17} /> Recent
          </button>
          <span className="start-rail-note">
            <Icon name="lock" size={13} /> Files stay on this computer.
          </span>
        </nav>

        <main className="start-pane">
          {section === "new" && (
            <section className="start-pane-section">
              <div>
                <h1 className="start-pane-title">New</h1>
                <p className="start-pane-lead">Start with an empty page. Add text frames, pictures and shapes in the editor.</p>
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

          {section === "recent" && (
            <section className="start-pane-section">
              <div>
                <h1 className="start-pane-title">Recent</h1>
                <p className="start-pane-lead">Continue the last draft that Presswork saved on this computer.</p>
              </div>
              {draft ? (
                <button type="button" className="recent-row" onClick={() => onRestore(draft.doc)}>
                  <span className="recent-icon">
                    <Icon name="file" size={18} />
                  </span>
                  <span className="recent-copy">
                    <strong>{draft.doc.title || "Untitled publication"}</strong>
                    <span>
                      {draft.doc.pages.length} {draft.doc.pages.length === 1 ? "page" : "pages"} · saved{" "}
                      {new Date(draft.savedAt).toLocaleDateString([], { month: "short", day: "numeric" })}{" "}
                      {new Date(draft.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </span>
                  <span className="recent-open">
                    Continue <Icon name="chevronRight" size={15} />
                  </span>
                </button>
              ) : (
                <p className="recent-empty">No recent publications. New files and autosaved drafts show here.</p>
              )}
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
              <Icon name="check" size={14} /> Saves PDF, PNG and projects
            </li>
            <li>
              <Icon name="check" size={14} /> Nothing is uploaded
            </li>
          </ul>
        </aside>
      </div>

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
    </div>
  );
}
