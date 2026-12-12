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

export function StartScreen({ onTemplate, onBlank, onFiles, onRestore }: StartScreenProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState<{ doc: Doc; savedAt: number } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("presswork.draft.v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) as { doc?: Doc; savedAt?: number };
      if (parsed.doc && Array.isArray(parsed.doc.pages) && parsed.doc.pages.length) {
        setDraft({ doc: parsed.doc, savedAt: parsed.savedAt ?? Date.now() });
      }
    } catch {
      // ignore an unreadable draft
    }
  }, []);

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
        <div className="brand large">
          <span className="brand-mark">
            <Icon name="logo" size={26} />
          </span>
          <span className="brand-name">Presswork</span>
        </div>
        <div className="start-header-links">
          <span className="start-version">Desktop publishing, without the subscription</span>
          <ThemeToggle className="tb-icon" />
        </div>
      </header>

      <main className="start-main">
        <section className="start-hero">
          <p className="eyebrow">A home for the files Publisher left behind</p>
          <h1>
            Open your <em>.pub</em> files.<br />
            Keep designing.
          </h1>
          <p className="hero-copy">
            Microsoft stopped supporting Publisher, but your documents didn't stop existing. Presswork opens them right here in the
            browser — pages, text frames, colours, pictures and all — and gives you a real editor to carry on with.
          </p>
          <div className="hero-actions">
            <button type="button" className="primary-button" onClick={() => inputRef.current?.click()}>
              <Icon name="pub" size={18} /> Open a Publisher file
            </button>
            <button type="button" className="secondary-button" onClick={onBlank}>
              <Icon name="plus" size={17} /> Blank publication
            </button>
          </div>
          <p className="hero-note">
            Reads Publisher 2002–2019 (.pub) · Your file stays on this computer; nothing is uploaded.
          </p>

          <div className={`drop-card ${dragging ? "active" : ""}`} onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}>
            <span className="drop-icon">
              <Icon name="upload" size={24} />
            </span>
            <div>
              <strong>Drop a .pub file here</strong>
              <span>or a .presswork project · we'll take it from there</span>
            </div>
            <span className="drop-arrow">
              <Icon name="arrowRight" size={18} />
            </span>
          </div>

          {draft && (
            <button type="button" className="draft-card" onClick={() => onRestore(draft.doc)}>
              <span className="draft-icon">
                <Icon name="file" size={18} />
              </span>
              <span className="draft-copy">
                <em>Continue where you left off</em>
                <strong>{draft.doc.title || "Untitled publication"}</strong>
                <span>
                  {draft.doc.pages.length} {draft.doc.pages.length === 1 ? "page" : "pages"} · saved{" "}
                  {new Date(draft.savedAt).toLocaleDateString([], { month: "short", day: "numeric" })}{" "}
                  {new Date(draft.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </span>
              <Icon name="chevronRight" size={17} />
            </button>
          )}
        </section>

        <section className="templates">
          <div className="section-title">
            <span>Start from a template</span>
            <span className="rule" />
          </div>
          <div className="template-grid">
            {TEMPLATES.map((template) => (
              <button key={template.id} type="button" className="template-card" onClick={() => onTemplate(template.build())}>
                <span className="template-art" style={{ background: template.swatch }}>
                  <span className="template-page">
                    <span className={`mini-lines ${template.id}`}>
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  </span>
                </span>
                <span className="template-meta">
                  <strong>{template.name}</strong>
                  <span>{template.size}</span>
                </span>
                <span className="template-blurb">{template.blurb}</span>
                <span className="template-open">
                  Use template <Icon name="arrowRight" size={14} />
                </span>
              </button>
            ))}
          </div>
        </section>
      </main>

      <footer className="start-footer">
        <span>Presswork · a publication studio for the post-Publisher era</span>
        <span className="footnote">
          <Icon name="lock" size={13} /> Files are read locally in your browser
        </span>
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
    </div>
  );
}
