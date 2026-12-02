import { useEffect, useState } from "react";
import type { EditorApi } from "../state/useEditor";
import type { PubImportReport } from "../format/pub";
import { scaleHtmlLengths } from "../model/html";
import { PAGE_PRESETS } from "../model/types";
import { Icon } from "./Icon";
import { ColorField, NumberInput, Toggle } from "./Controls";

export function Dialog({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={width ? { width } : undefined}>
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={17} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function PageSetupDialog({ api, onClose }: { api: EditorApi; onClose: () => void }) {
  const doc = api.doc;
  const [presetId, setPresetId] = useState(() => PAGE_PRESETS.find((p) => Math.abs(p.w - (doc?.pageW ?? 0)) < 1 && Math.abs(p.h - (doc?.pageH ?? 0)) < 1)?.id ?? "custom");
  const [wIn, setWIn] = useState(doc ? round2(doc.pageW / 72) : 8.5);
  const [hIn, setHIn] = useState(doc ? round2(doc.pageH / 72) : 11);
  const [margins, setMargins] = useState(() => ({
    top: doc ? round2(doc.margins.top / 72) : 0.75,
    right: doc ? round2(doc.margins.right / 72) : 0.75,
    bottom: doc ? round2(doc.margins.bottom / 72) : 0.75,
    left: doc ? round2(doc.margins.left / 72) : 0.75,
  }));
  const [background, setBackground] = useState(doc?.pageBackground ?? "#ffffff");
  const [scaleContent, setScaleContent] = useState(true);

  if (!doc) return null;
  const portrait = hIn >= wIn;

  const applyPreset = (id: string) => {
    setPresetId(id);
    const preset = PAGE_PRESETS.find((p) => p.id === id);
    if (preset) {
      setWIn(round2(preset.w / 72));
      setHIn(round2(preset.h / 72));
    }
  };

  const setOrientation = (next: "portrait" | "landscape") => {
    const isPortrait = hIn >= wIn;
    if ((next === "portrait" && isPortrait) || (next === "landscape" && !isPortrait)) return;
    const w = wIn;
    setWIn(hIn);
    setHIn(w);
    setPresetId("custom");
  };

  const apply = () => {
    const wPt = clamp(wIn, 1, 200) * 72;
    const hPt = clamp(hIn, 1, 200) * 72;
    const m = {
      top: clamp(margins.top, 0, 10) * 72,
      right: clamp(margins.right, 0, 10) * 72,
      bottom: clamp(margins.bottom, 0, 10) * 72,
      left: clamp(margins.left, 0, 10) * 72,
    };
    api.apply((d) => {
      const sx = wPt / d.pageW;
      const sy = hPt / d.pageH;
      d.pageW = wPt;
      d.pageH = hPt;
      d.margins = m;
      d.pageBackground = background;
      d.pages.forEach((page) => {
        page.background = "";
        if (scaleContent) {
          const fontScale = Math.min(sx, sy);
          for (const obj of page.objects) {
            obj.x *= sx;
            obj.y *= sy;
            obj.w *= sx;
            obj.h *= sy;
            if (obj.kind === "text") {
              obj.html = scaleHtmlLengths(obj.html, fontScale);
              obj.style.fontSize = Math.max(4, obj.style.fontSize * fontScale);
              obj.style.padding = Math.max(0, obj.style.padding * fontScale);
              obj.style.letterSpacing *= fontScale;
              obj.style.columnGap = Math.max(0, obj.style.columnGap * fontScale);
            }
            if (obj.stroke.enabled) obj.stroke.width *= fontScale;
            if (obj.kind !== "image") obj.radius *= fontScale;
          }
        }
      });
    });
    requestAnimationFrame(() => api.fitZoom());
    onClose();
  };

  return (
    <Dialog
      title="Page setup"
      subtitle="Paper, margins and background for this publication"
      onClose={onClose}
      width={520}
      footer={
        <>
          <button type="button" className="ghost-button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary-button small" onClick={apply}>
            Apply changes
          </button>
        </>
      }
    >
      <div className="dialog-grid">
        <label className="dialog-field">
          <span>Page size</span>
          <select value={presetId} onChange={(e) => applyPreset(e.target.value)}>
            {PAGE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label} — {round2(preset.w / 72)} × {round2(preset.h / 72)} in
              </option>
            ))}
            <option value="custom">Custom size</option>
          </select>
        </label>

        <div className="orientation-row">
          <button type="button" className={portrait ? "active" : ""} onClick={() => setOrientation("portrait")}>
            <span className="paper-icon portrait" /> Portrait
          </button>
          <button type="button" className={!portrait ? "active" : ""} onClick={() => setOrientation("landscape")}>
            <span className="paper-icon landscape" /> Landscape
          </button>
        </div>

        <div className="grid-2">
          <NumberInput label="Width" value={wIn} min={1} max={200} step={0.1} suffix="in" onCommit={(v) => { setWIn(v); setPresetId("custom"); }} />
          <NumberInput label="Height" value={hIn} min={1} max={200} step={0.1} suffix="in" onCommit={(v) => { setHIn(v); setPresetId("custom"); }} />
        </div>

        <div className="dialog-divider" />

        <div className="dialog-field">
          <span>Margins</span>
          <div className="grid-2 margins-grid">
            <NumberInput label="Top" value={margins.top} min={0} max={10} step={0.05} suffix="in" onCommit={(v) => setMargins((m) => ({ ...m, top: v }))} />
            <NumberInput label="Bottom" value={margins.bottom} min={0} max={10} step={0.05} suffix="in" onCommit={(v) => setMargins((m) => ({ ...m, bottom: v }))} />
            <NumberInput label="Left" value={margins.left} min={0} max={10} step={0.05} suffix="in" onCommit={(v) => setMargins((m) => ({ ...m, left: v }))} />
            <NumberInput label="Right" value={margins.right} min={0} max={10} step={0.05} suffix="in" onCommit={(v) => setMargins((m) => ({ ...m, right: v }))} />
          </div>
        </div>

        <ColorField label="Page background" value={background} onChange={setBackground} />
        <Toggle label="Scale existing objects to the new page size" checked={scaleContent} onChange={setScaleContent} />
      </div>
    </Dialog>
  );
}

export function ImportReportDialog({ report, onClose }: { report: PubImportReport; onClose: () => void }) {
  return (
    <Dialog
      title="Publisher file opened"
      subtitle={report.fileName}
      onClose={onClose}
      width={560}
      footer={
        <>
          <span className="report-footnote">
            <Icon name="pub" size={14} /> {report.version}
          </span>
          <button type="button" className="primary-button small" onClick={onClose}>
            Start editing
          </button>
        </>
      }
    >
      <div className="report-grid">
        <ReportStat label="Pages" value={report.pageCount} />
        <ReportStat label="Text frames" value={report.textBoxes} />
        <ReportStat label="Shapes" value={report.shapes} />
        <ReportStat label="Pictures" value={report.images} />
        <ReportStat label="Fonts" value={report.fonts.length} />
        <ReportStat label="Tables" value={report.tables} />
      </div>

      {report.fonts.length > 0 && (
        <div className="report-block">
          <h4>Fonts found</h4>
          <div className="chip-row">
            {report.fonts.slice(0, 12).map((font) => (
              <span className="chip" key={font}>
                {font}
              </span>
            ))}
          </div>
        </div>
      )}

      {report.skippedImages > 0 && (
        <div className="report-block">
          <h4>Skipped pictures</h4>
          <p>
            {report.skippedImages} image{report.skippedImages === 1 ? "" : "s"} used a format browsers can't draw
            {report.skippedShapeTypes.length ? ` (${report.skippedShapeTypes.join(", ")}).` : "."} Their frames were left out.
          </p>
        </div>
      )}

      <div className="report-block">
        <h4>What to expect</h4>
        <ul className="report-notes">
          {report.warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      </div>

      <p className="report-editable">
        Everything imported is editable: drag frames, retype text, recolour shapes, replace pictures. Save the result as a .presswork
        project so it reopens cleanly next time.
      </p>
    </Dialog>
  );
}

function ReportStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="report-stat">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
