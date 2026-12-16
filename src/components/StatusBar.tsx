import type { EditorApi } from "../state/useEditor";
import { Icon } from "./Icon";

export function StatusBar({ api }: { api: EditorApi }) {
  const { doc, pageIndex, zoom, dirty, savedAt, saveError, saveErrorKind } = api;
  if (!doc) return null;
  const zoomPct = Math.round(zoom * 100);
  return (
    <footer className="status-bar">
      <div className="status-left">
        <span className="status-page">
          Page {pageIndex + 1} <em>/ {doc.pages.length}</em>
        </span>
        <span className="status-divider" />
        <span className="status-hint">Drag to move · double-click to edit text · ⌘/Ctrl + scroll to zoom</span>
      </div>
      <div className="status-right">
        {saveError ? (
          <span className="save-state error" role="alert" title={saveError}>
            <span className="save-dot" />
            {saveErrorKind === "partial" ? "Draft saved without large pictures" : "Draft not saved: storage full"}
          </span>
        ) : (
          <span className={`save-state ${dirty ? "dirty" : ""}`}>
            <span className="save-dot" />
            {dirty ? "Unsaved changes" : savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Saved"}
          </span>
        )}
        <span className="status-divider" />
        <button type="button" className="icon-btn" title="Zoom out" onClick={() => api.setZoom(zoom - 0.1)}>
          <Icon name="zoomOut" size={15} />
        </button>
        <button type="button" className="zoom-value" onClick={() => api.setZoom(1)} title="Reset to 100%">
          {zoomPct}%
        </button>
        <button type="button" className="icon-btn" title="Zoom in" onClick={() => api.setZoom(zoom + 0.1)}>
          <Icon name="zoomIn" size={15} />
        </button>
        <button type="button" className="fit-btn" onClick={() => api.fitZoom()}>
          Fit
        </button>
      </div>
    </footer>
  );
}
