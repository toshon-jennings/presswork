import { useState } from "react";
import type { EditorApi } from "../state/useEditor";
import { PageView } from "./PageView";
import { Icon } from "./Icon";

export function PagePane({ api }: { api: EditorApi }) {
  const { doc, pageIndex } = api;
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  if (!doc) return null;
  const scale = Math.min(0.22, 120 / doc.pageW);

  return (
    <aside className="page-pane">
      <div className="pane-head">
        <span>Pages</span>
        <span className="pane-count">{doc.pages.length}</span>
      </div>
      <div className="thumb-list">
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
              <div className="thumb-inner">
                <PageView doc={doc} page={page} scale={scale} />
              </div>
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
