import { useEffect, useMemo, useState } from "react";
import type { EditorApi } from "../state/useEditor";
import type { PubImportReport } from "../format/pub";
import { scaleHtmlLengths } from "../model/html";
import { PAGE_PRESETS, type Doc } from "../model/types";
import { preflightDoc, preflightSummary } from "../format/preflight";
import { Icon } from "./Icon";
import { downloadBlob, safeFilename } from "../lib/files";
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
            if (obj.kind === "table") {
              obj.columns = obj.columns.map((value) => value * sx);
              obj.rows = obj.rows.map((value) => value * sy);
              for (const cell of obj.cells) {
                cell.html = scaleHtmlLengths(cell.html, fontScale);
                cell.style.fontSize = Math.max(4, cell.style.fontSize * fontScale);
                cell.style.padding = Math.max(0, cell.style.padding * fontScale);
              }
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
      subtitle="Paper, margins, and background for this publication"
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

/** What the export dialog hands back: 1-based pages, bleed in points. */
export interface PdfExportChoice {
  pages: number[];
  bleed: number;
  cropMarks: boolean;
}

const MM_TO_PT = 72 / 25.4;
/** Marks shorter than this are not worth printing. */
const MIN_MARK_BLEED_MM = 4;

function pageList(from: number, to: number): number[] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const pages: number[] = [];
  for (let page = low; page <= high; page++) pages.push(page);
  return pages;
}

export function ExportPdfDialog({
  doc,
  pageCount,
  currentPage,
  pageW,
  pageH,
  defaultBleedMm = 0,
  defaultCropMarks = false,
  onClose,
  onExport,
}: {
  doc: Doc;
  pageCount: number;
  /** 0-based, so "this page" reads the same as the page pane. */
  currentPage: number;
  pageW: number;
  pageH: number;
  defaultBleedMm?: number;
  defaultCropMarks?: boolean;
  onClose: () => void;
  onExport: (choice: PdfExportChoice) => void;
}) {
  const [mode, setMode] = useState<"all" | "current" | "range">(pageCount > 1 ? "all" : "current");
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(pageCount);
  const [bleedMm, setBleedMm] = useState(defaultBleedMm);
  const [cropMarks, setCropMarks] = useState(defaultCropMarks);

  const pages =
    mode === "all" ? pageList(1, pageCount) : mode === "current" ? [currentPage + 1] : pageList(from, to);
  const bleed = Math.round(bleedMm * MM_TO_PT * 100) / 100;
  const marksAvailable = bleedMm >= MIN_MARK_BLEED_MM;
  const boxW = (pageW + bleed * 2) / 72;
  const boxH = (pageH + bleed * 2) / 72;
  const trimW = pageW / 72;
  const trimH = pageH / 72;

  const preflight = useMemo(
    () => preflightDoc(doc, { pages, bleed, cropMarks: cropMarks && marksAvailable }),
    [doc, pages.join(","), bleed, cropMarks, marksAvailable],
  );

  const run = () => {
    if (!pages.length) return;
    onExport({ pages, bleed, cropMarks: cropMarks && marksAvailable });
  };

  return (
    <Dialog
      title="Export as PDF"
      subtitle="Pages, bleed, and trim marks for the printer"
      onClose={onClose}
      width={520}
      footer={
        <>
          <span className="report-footnote">
            {pages.length} page{pages.length === 1 ? "" : "s"} · {round2(boxW)} × {round2(boxH)} in page box
          </span>
          <button type="button" className="ghost-button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary-button small" onClick={run} disabled={!pages.length}>
            Export PDF
          </button>
        </>
      }
    >
      <div className="dialog-grid">
        <div className="dialog-field">
          <span>Pages</span>
          <div className="orientation-row">
            <button type="button" className={mode === "all" ? "active" : ""} onClick={() => setMode("all")}>
              All pages
            </button>
            <button type="button" className={mode === "current" ? "active" : ""} onClick={() => setMode("current")}>
              This page
            </button>
            <button type="button" className={mode === "range" ? "active" : ""} onClick={() => setMode("range")}>
              Range
            </button>
          </div>
        </div>

        {mode === "range" && (
          <div className="grid-2">
            <NumberInput
              label="From"
              value={from}
              min={1}
              max={pageCount}
              step={1}
              onCommit={setFrom}
            />
            <NumberInput label="To" value={to} min={1} max={pageCount} step={1} onCommit={setTo} />
          </div>
        )}

        <div className="dialog-divider" />

        <NumberInput
          label="Bleed on every side"
          value={bleedMm}
          min={0}
          max={20}
          step={0.5}
          suffix="mm"
          onCommit={setBleedMm}
        />
        <p className="report-hint">
          {bleedMm > 0
            ? `The paper grows to ${round2(boxW)} × ${round2(boxH)} in around the ${round2(trimW)} × ${round2(trimH)} in page. Shapes and pictures that reach the page edge run into the bleed.`
            : "A bleed adds paper outside the page edge, so a trimmed sheet shows no white line at the edge."}
        </p>
        {marksAvailable ? (
          <Toggle label="Crop marks in the bleed" checked={cropMarks} onChange={setCropMarks} />
        ) : (
          <p className="report-hint">Crop marks need a bleed of {MIN_MARK_BLEED_MM} mm or more.</p>
        )}

        <div className="dialog-divider" />
        <div className="dialog-field">
          <span>Preflight</span>
          <p className="report-hint">
            Checks the selected pages with these bleed and crop mark settings: {preflightSummary(preflight)}.
          </p>
          {preflight.length > 0 && (
            <ul className="preflight-list">
              {preflight.map((issue, index) => (
                <li key={index} className={`preflight-item ${issue.severity}`}>
                  <span className="dot" />
                  <span>
                    {issue.page != null && <strong>Page {issue.page}: </strong>}
                    {issue.message}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export function ImportReportDialog({ report, onClose }: { report: PubImportReport; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const missingFonts = report.fonts.filter((font) => !font.available).length;
  const substituted = report.fonts.filter((font) => font.used !== font.name).length;
  const documentIssues = report.issues.filter((issue) => issue.page === null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(importReportText(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const download = () => {
    const base = report.fileName.replace(/\.(pub|puz)$/i, "");
    downloadBlob(
      new Blob([importReportText(report)], { type: "text/plain" }),
      safeFilename(`${base} import report`, "txt"),
    );
  };

  return (
    <Dialog
      title="Publisher file opened"
      subtitle={report.fileName}
      onClose={onClose}
      width={620}
      footer={
        <>
          <span className="report-footnote">
            <Icon name="pub" size={14} /> {report.version}
          </span>
          <button type="button" className="ghost-button" onClick={download}>
            Download
          </button>
          <button type="button" className="ghost-button" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" className="primary-button small" onClick={onClose}>
            Start editing
          </button>
        </>
      }
    >
      <div className="report-grid">
        <ReportStat label="Pages" value={report.pageCount} />
        <ReportStat label="Text frames" value={report.textBoxes} />
        <ReportStat label="Pictures" value={report.images} />
        <ReportStat label="Placeholders" value={report.placeholders} />
        <ReportStat label="Differences" value={report.issues.length} />
        <ReportStat label="Tables" value={report.tables} />
      </div>

      {report.fonts.length > 0 && (
        <div className="report-block">
          <h4>Fonts — requested vs used</h4>
          <ul className="font-list">
            {report.fonts.map((font) => (
              <li key={font.name} className={font.shipped ? "available" : "missing"}>
                <span className="font-name">{font.name}</span>
                <span className="font-status">
                  {font.shipped
                    ? "shipped with Presswork"
                    : font.available
                      ? `not shipped — ${font.used} in the PDF`
                      : `not installed — ${font.used} used instead`}
                </span>
              </li>
            ))}
          </ul>
          {substituted > 0 && (
            <p className="report-hint">
              {substituted} requested font{substituted === 1 ? " is" : "s are"} not shipped with Presswork, so the
              closest family it does ship is used in the PDF, and on screen where the original is not installed. Line
              breaks and spacing can differ from the original.
            </p>
          )}
          {missingFonts > 0 && substituted === 0 && (
            <p className="report-hint">
              {missingFonts} requested font{missingFonts === 1 ? " is" : "s are"} missing, so line breaks and spacing
              will differ from the original. Install the fonts on this machine to match Publisher.
            </p>
          )}
        </div>
      )}

      {documentIssues.length > 0 && (
        <div className="report-block">
          <h4>Whole document</h4>
          <IssueList issues={documentIssues} />
        </div>
      )}

      <div className="report-block">
        <h4>Page by page</h4>
        {report.pages.map((page) => {
          const items = report.issues.filter((issue) => issue.page === page.page);
          return (
            <div className="report-page" key={page.page}>
              <div className="report-page-head">
                <strong>Page {page.page}</strong>
                <span>
                  {page.textFrames} text · {page.pictures} picture{page.pictures === 1 ? "" : "s"} · {page.placeholders}{" "}
                  placeholder{page.placeholders === 1 ? "" : "s"}
                </span>
              </div>
              {items.length ? (
                <IssueList issues={items} />
              ) : (
                <p className="report-clean">No known differences on this page.</p>
              )}
            </div>
          );
        })}
      </div>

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

function IssueList({ issues }: { issues: PubImportReport["issues"] }) {
  return (
    <ul className="report-issues">
      {issues.map((issue, index) => (
        <li className="report-issue" key={index}>
          <span className="dot" />
          <span>
            {issue.where && <strong>{issue.where}: </strong>}
            {issue.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

function importReportText(report: PubImportReport): string {
  const issueLine = (issue: { where: string; detail: string }) =>
    `- ${issue.where ? `${issue.where}: ` : ""}${issue.detail}`;
  const out: string[] = [
    `Presswork import report — ${report.fileName}`,
    report.version,
    "",
    `Pages: ${report.pageCount}`,
    `Text frames: ${report.textBoxes}`,
    `Pictures: ${report.images} (${report.placeholders} placeholder${report.placeholders === 1 ? "" : "s"})`,
    `Shapes: ${report.shapes}`,
    `Tables: ${report.tables}`,
    `Differences: ${report.issues.length}`,
  ];

  if (report.fonts.length) {
    out.push("", "Fonts (requested vs available)");
    for (const font of report.fonts) {
      out.push(
        `- ${font.name}: ${
          font.shipped
            ? "shipped with Presswork"
            : `${font.used} used instead${font.available ? " (the original is installed)" : ""}`
        }`,
      );
    }
  }

  const documentIssues = report.issues.filter((issue) => issue.page === null);
  if (documentIssues.length) {
    out.push("", "Whole document");
    out.push(...documentIssues.map(issueLine));
  }

  for (const page of report.pages) {
    const items = report.issues.filter((issue) => issue.page === page.page);
    if (!items.length) continue;
    out.push(
      "",
      `Page ${page.page} (${page.textFrames} text, ${page.pictures} pictures, ${page.placeholders} placeholders)`,
    );
    out.push(...items.map(issueLine));
  }

  if (report.warnings.length) {
    out.push("", "Notes");
    out.push(...report.warnings.map((warning) => `- ${warning}`));
  }
  return `${out.join("\n")}\n`;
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
