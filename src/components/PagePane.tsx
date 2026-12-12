import { useEffect, useRef, useState } from "react";
import type { EditorApi } from "../state/useEditor";
import type { Doc, Page } from "../model/types";
import { PageView } from "./PageView";
import { Icon } from "./Icon";

/**
 * A page thumbnail. The editor draws every page of the file, so a document
 * with thousands of pages would mount thousands of `PageView` trees at once
 * (2,000 pages × 100 objects measured 616,016 nodes and 3.2 s). Draw the page
 * only once it has scrolled near the list, and keep it after that.
 */
function ThumbPreview({
  doc,
  page,
  scale,
  root,
}: {
  doc: Doc;
  page: Page;
  scale: number;
  root: HTMLElement | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (!el) return;
    // No observer (old browser, a test runner): draw the page as before.
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setSeen(true);
        observer.disconnect();
      },
      { root, rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [root, seen]);

  return (
    <div className="thumb-inner" ref={ref}>
      {seen && <PageView doc={doc} page={page} scale={scale} />}
    </div>
  );
}

export function PagePane({ api }: { api: EditorApi }) {
  const { doc, pageIndex } = api;
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  if (!doc) return null;
  const scale = Math.min(0.22, 120 / doc.pageW);

  return (
    <aside className="page-pane">
      <div className="pane-head">
        <span>Pages</span>
        <span className="pane-count">{doc.pages.length}</span>
      </div>
      <div className="thumb-list" ref={setListEl}>
        {doc.pages.map((page, index) => (
          <div
            key={page.id}
            className={`thumb-card ${index === pageIndex ? "active" : ""} ${dragIndex === index ? "dragging" : ""}`}
            draggable
            onDragStart={(e) => {
              setDragIndex(index);
              e.dataTransfer.effectAllowed = "move";
              try {
                e.dataTransfer.setData("text/plain", String(index));
              } catch {
                // ignore
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = Number.parseInt(e.dataTransfer.getData("text/plain"), 10);
              if (Number.isFinite(from) && from !== index) api.movePage(from, index);
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
            onClick={() => api.setPageIndex(index)}
          >
            <div className="thumb-frame" style={{ width: doc.pageW * scale, height: doc.pageH * scale }}>
              <ThumbPreview doc={doc} page={page} scale={scale} root={listEl} />
            </div>
            <div className="thumb-meta">
              <span className="thumb-number">{index + 1}</span>
              <span className="thumb-name">{page.name}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="pane-actions">
        <button type="button" className="icon-btn" title="Add page" onClick={api.addPage}>
          <Icon name="plus" size={16} />
        </button>
        <button type="button" className="icon-btn" title="Duplicate page" onClick={() => api.duplicatePage(pageIndex)}>
          <Icon name="duplicate" size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Delete page"
          disabled={doc.pages.length <= 1}
          onClick={() => {
            if (doc.pages.length <= 1) return;
            if (window.confirm(`Delete "${doc.pages[pageIndex]?.name ?? "this page"}"? This can be undone.`)) {
              api.deletePage(pageIndex);
            }
          }}
        >
          <Icon name="trash" size={16} />
        </button>
      </div>
    </aside>
  );
}
