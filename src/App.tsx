import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, type RecentProject } from "./state/useEditor";
import { createDoc } from "./model/doc";
import type { PubImportReport } from "./format/pub";
import { badgesFromReport, type ImportBadge } from "./format/importBadges";
import { importPubInWorker } from "./lib/pubImport";
import { normalizeDoc, parseProject, serializeProject } from "./format/project";
import { checkDocumentSize, createSaver, downloadBlob, downloadDataUrl, safeFilename } from "./lib/files";
import { exportPdf } from "./export/pdf";
import { exportPagePng } from "./export/png";
import { Ribbon, type RibbonTab } from "./components/Ribbon";
import { Canvas } from "./components/Canvas";
import { PagePane } from "./components/PagePane";
import { Inspector } from "./components/Inspector";
import { StatusBar } from "./components/StatusBar";
import { StartScreen } from "./components/StartScreen";
import { ExportPdfDialog, ImportReportDialog, PageSetupDialog, type PdfExportChoice } from "./components/Dialogs";
import { Icon } from "./components/Icon";
import { Desktop } from "./components/desktop/Desktop";

type ModalState =
  | { kind: "pageSetup" }
  | { kind: "exportPdf" }
  | { kind: "import"; report: PubImportReport }
  | null;
type Toast = { id: number; message: string; kind: "info" | "error" };

export default function App() {
  const api = useEditor();
  const [tab, setTab] = useState<RibbonTab>("home");
  const [modal, setModal] = useState<ModalState>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [importInfo, setImportInfo] = useState<{ report: PubImportReport; badges: ImportBadge[] } | null>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const pubInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);
  /** The file this document is saved to, so the next save replaces it. */
  const saver = useRef(createSaver());
  const [pdfDefaults, setPdfDefaults] = useState({ bleedMm: 0, cropMarks: false });

  const notify = useCallback((message: string, kind: "info" | "error" = "info") => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, kind });
    toastTimer.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    document.title = api.doc ? `${api.doc.title} — Presswork` : "Presswork — Desktop Publisher";
  }, [api.doc?.title]);

  // Tell the user once when the autosaved draft stops fitting in browser storage.
  const lastSaveError = useRef<string | null>(null);
  useEffect(() => {
    if (api.saveError && api.saveError !== lastSaveError.current) notify(api.saveError, "error");
    lastSaveError.current = api.saveError;
  }, [api.saveError, notify]);

  const loadFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const file = list[0];
      if (!file) return;
      try {
        checkDocumentSize(file.size, file.name);
      } catch (error) {
        notify(error instanceof Error ? error.message : "That file is too large to open.", "error");
        return;
      }
      setBusy(`Opening ${file.name}…`);
      await new Promise((resolve) => setTimeout(resolve, 60));
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const isCfb =
          bytes.length > 8 &&
          bytes[0] === 0xd0 &&
          bytes[1] === 0xcf &&
          bytes[2] === 0x11 &&
          bytes[3] === 0xe0 &&
          bytes[4] === 0xa1 &&
          bytes[5] === 0xb1 &&
          bytes[6] === 0x1a &&
          bytes[7] === 0xe1;
        const nameSaysPublisher = /\.(pub|puz)$/i.test(file.name);

        if (isCfb || nameSaysPublisher) {
          if (!isCfb) {
            throw new Error(
              "That file is not a valid Publisher document. It may be damaged, password-protected, or a different format with a .pub name.",
            );
          }
          const result = await importPubInWorker(bytes, file.name, {
            onProgress: ({ stage, done, total }) => {
              setBusy(
                stage === "pages" && total > 0
                  ? `Importing ${file.name}… page ${Math.min(done + 1, total)} of ${total}`
                  : `Reading ${file.name}…`,
              );
            },
          });
          saver.current.reset();
          api.setDoc(normalizeDoc(result.doc), { recentId: `pub:${file.name}` });
          api.markSaved();
          requestAnimationFrame(() => api.fitZoom());
          setImportInfo({ report: result.report, badges: badgesFromReport(result.report) });
          setModal({ kind: "import", report: result.report });
          notify(`Opened ${file.name} · ${result.report.pageCount} page${result.report.pageCount === 1 ? "" : "s"} imported.`);
        } else {
          const text = new TextDecoder().decode(bytes);
          const doc = parseProject(text);
          saver.current.reset();
          setImportInfo(null);
          api.setDoc(doc, { recentId: `file:${file.name}` });
          api.markSaved();
          requestAnimationFrame(() => api.fitZoom());
          notify(`Opened ${file.name}.`);
        }
        setTab("home");
      } catch (error) {
        notify(error instanceof Error ? error.message : "That file could not be opened.", "error");
      } finally {
        setBusy(null);
      }
    },
    [api, notify],
  );

  const openSample = useCallback(async () => {
    try {
      setBusy("Loading the sample .pub…");
      const sampleUrl = new URL("samples/native-authored.pub", document.baseURI).href;
      const response = await fetch(sampleUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      setBusy(null);
      const file = new File([bytes], "native-authored.pub", { type: "application/vnd.ms-publisher" });
      await loadFiles([file]);
    } catch (error) {
      setBusy(null);
      const detail = error instanceof Error ? ` (${error.message})` : "";
      notify(`The sample .pub could not be loaded${detail}. Check your connection and try again.`, "error");
    }
  }, [loadFiles, notify]);

  const startBlank = useCallback(() => {
    saver.current.reset();
    setImportInfo(null);
    api.setDoc(createDoc({ title: "Untitled publication" }));
    requestAnimationFrame(() => api.fitZoom());
    setTab("home");
  }, [api]);

  const startTemplate = useCallback(
    (doc: ReturnType<typeof createDoc>) => {
      saver.current.reset();
      api.setDoc(doc);
      requestAnimationFrame(() => api.fitZoom());
      setTab("home");
    },
    [api],
  );

  const openRecent = useCallback(
    (entry: RecentProject) => {
      saver.current.reset();
      setImportInfo(null);
      api.setDoc(entry.doc, { recentId: entry.id, savedAt: entry.savedAt });
      requestAnimationFrame(() => api.fitZoom());
      setTab("home");
      notify(`Opened ${entry.title || "Untitled publication"}.`);
    },
    [api, notify],
  );

  const confirmLeave = useCallback((): boolean => {
    if (!api.doc || !api.dirty) return true;
    return window.confirm("Close this publication? Your latest edits are kept as an autosaved draft.");
  }, [api.doc, api.dirty]);

  const newPublication = useCallback(() => {
    if (!confirmLeave()) return;
    saver.current.reset();
    setImportInfo(null);
    api.setDoc(null);
    setTab("home");
  }, [api, confirmLeave]);

  const closePublication = useCallback((): boolean => {
    if (!confirmLeave()) return false;
    saver.current.reset();
    setImportInfo(null);
    api.setDoc(null);
    setTab("home");
    return true;
  }, [api, confirmLeave]);

  const openFromDesktop = (doc: ReturnType<typeof createDoc>, pristine: boolean): boolean => {
    if (!confirmLeave()) return false;
    setImportInfo(null);
    startTemplate(doc);
    if (pristine) api.markSaved();
    return true;
  };

  const save = useCallback(async () => {
    const doc = api.doc;
    if (!doc) return;
    const name = safeFilename(doc.title, "presswork");
    const blob = new Blob([serializeProject(doc)], { type: "application/json" });
    try {
      const outcome = await saver.current.save(blob, name);
      // A cancelled picker leaves the document unsaved, without a message.
      if (outcome.kind === "cancelled") return;
      api.markSaved({ recentId: `file:${outcome.name}` });
      notify(`Saved ${outcome.name}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "The file could not be saved.", "error");
    }
  }, [api, notify]);

  const exportPdfWith = useCallback(
    async (choice: PdfExportChoice) => {
      const doc = api.doc;
      if (!doc) return;
      setPdfDefaults({ bleedMm: Math.round((choice.bleed / (72 / 25.4)) * 2) / 2, cropMarks: choice.cropMarks });
      setBusy("Building PDF…");
      try {
        const blob = await exportPdf(doc, {
          pages: choice.pages,
          bleed: choice.bleed,
          cropMarks: choice.cropMarks,
          onProgress: (done, total) => setBusy(`Building PDF… page ${done} of ${total}`),
        });
        downloadBlob(blob, safeFilename(doc.title, "pdf"));
        notify(
          choice.pages.length === doc.pages.length
            ? "PDF exported."
            : `PDF exported: ${choice.pages.length} of ${doc.pages.length} pages.`,
        );
      } catch (error) {
        notify(error instanceof Error ? error.message : "The PDF could not be built.", "error");
      } finally {
        setBusy(null);
      }
    },
    [api, notify],
  );

  const savePng = useCallback(async () => {
    const doc = api.doc;
    if (!doc) return;
    setBusy("Rendering PNG…");
    try {
      const dataUrl = await exportPagePng(doc, api.pageIndex, 3);
      downloadDataUrl(dataUrl, safeFilename(`${doc.title}-page-${api.pageIndex + 1}`, "png"));
      notify("PNG exported.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The image could not be rendered.", "error");
    } finally {
      setBusy(null);
    }
  }, [api, notify]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target?.closest("input, textarea, select, [contenteditable='true']"));
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (document.querySelector(".modal-backdrop")) return;
      // Another window, the Start menu or Shut Down has the keyboard.
      if (!document.querySelector(".presswork-window.is-active")) return;

      if (mod && key === "s") {
        event.preventDefault();
        void save();
        return;
      }
      if (!api.doc) return;

      if (event.key === "Escape") {
        if (api.editingId) {
          const active = document.activeElement as HTMLElement | null;
          if (active?.isContentEditable) active.blur();
          else api.setEditingId(null);
        } else {
          api.setSelection([]);
        }
        return;
      }

      // While typing, the browser owns undo, selection, arrow keys and
      // formatting shortcuts; only global commands above run.
      if (typing) return;

      if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) api.redo();
        else api.undo();
        return;
      }
      if (mod && key === "y") {
        event.preventDefault();
        api.redo();
        return;
      }

      if (mod && key === "o") {
        event.preventDefault();
        projectInput.current?.click();
        return;
      }
      if (mod && key === "p") {
        event.preventDefault();
        setModal({ kind: "exportPdf" });
        return;
      }
      if (mod && key === "d") {
        event.preventDefault();
        api.duplicateSelection();
        return;
      }
      if (mod && key === "c") {
        event.preventDefault();
        api.copySelection();
        return;
      }
      if (mod && key === "v") {
        event.preventDefault();
        api.pasteClipboard();
        return;
      }
      if (mod && key === "a") {
        event.preventDefault();
        api.selectAll();
        return;
      }
      if (mod && (key === "=" || key === "+")) {
        event.preventDefault();
        api.setZoom(api.zoom + 0.1);
        return;
      }
      if (mod && key === "-") {
        event.preventDefault();
        api.setZoom(api.zoom - 0.1);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (!api.selection.length) return;
        event.preventDefault();
        api.deleteSelection();
        return;
      }
      if (event.key.startsWith("Arrow")) {
        if (!api.selection.length) return;
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        api.updateSelected((obj) => {
          if (event.key === "ArrowLeft") obj.x -= step;
          else if (event.key === "ArrowRight") obj.x += step;
          else if (event.key === "ArrowUp") obj.y -= step;
          else if (event.key === "ArrowDown") obj.y += step;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [api, save]);

  const modalNode =
    modal?.kind === "pageSetup" ? (
      <PageSetupDialog api={api} onClose={() => setModal(null)} />
    ) : modal?.kind === "exportPdf" && api.doc ? (
      <ExportPdfDialog
        doc={api.doc}
        pageCount={api.doc.pages.length}
        currentPage={api.pageIndex}
        pageW={api.doc.pageW}
        pageH={api.doc.pageH}
        defaultBleedMm={pdfDefaults.bleedMm}
        defaultCropMarks={pdfDefaults.cropMarks}
        onClose={() => setModal(null)}
        onExport={(choice) => {
          setModal(null);
          void exportPdfWith(choice);
        }}
      />
    ) : modal?.kind === "import" ? (
      <ImportReportDialog report={modal.report} onClose={() => setModal(null)} />
    ) : null;

  return (
    <Desktop
      doc={api.doc}
      pageIndex={api.pageIndex}
      onOpenDoc={openFromDesktop}
      onOpenFiles={(files) => confirmLeave() && void loadFiles(files)}
      onClosePresswork={closePublication}
    >
      {api.doc ? (
        <div className="app">
          <Ribbon
            api={api}
            tab={tab}
            onTab={setTab}
            onNew={newPublication}
            onOpen={() => projectInput.current?.click()}
            onImportPub={() => pubInput.current?.click()}
            onSave={() => void save()}
            onExportPdf={() => setModal({ kind: "exportPdf" })}
            onExportPng={() => void savePng()}
            onPageSetup={() => setModal({ kind: "pageSetup" })}
            onClose={closePublication}
            notify={notify}
            busy={Boolean(busy)}
          />
          <div className="workbench">
            {api.view.pagePane && <PagePane api={api} />}
            <Canvas
              api={api}
              onImageDropped={(src, size) => api.addImage(src, size)}
              notify={notify}
              importBadges={importInfo?.badges ?? []}
              onBadgeClick={(badge) => {
                if (!badge.objectId && importInfo) setModal({ kind: "import", report: importInfo.report });
              }}
            />
            {api.view.inspector && <Inspector api={api} onPageSetup={() => setModal({ kind: "pageSetup" })} notify={notify} />}
          </div>
          <StatusBar api={api} />
        </div>
      ) : (
        <StartScreen
          onTemplate={startTemplate}
          onBlank={startBlank}
          onFiles={loadFiles}
          onSample={openSample}
          recents={api.recents}
          hasDraft={api.hasDraft}
          onRecent={openRecent}
        />
      )}

      {modalNode}

      {busy && (
        <div className="busy-overlay" role="status" aria-live="polite">
          <div className="busy-card">
            <span className="spinner" />
            <span>{busy}</span>
          </div>
        </div>
      )}

      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`} role="status">
          <Icon name={toast.kind === "error" ? "close" : "check"} size={15} />
          <span>{toast.message}</span>
        </div>
      )}

      <input
        ref={pubInput}
        type="file"
        accept=".pub,.puz,application/octet-stream"
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void loadFiles(files);
        }}
      />
      <input
        ref={projectInput}
        type="file"
        accept=".presswork,.json,application/json"
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void loadFiles(files);
        }}
      />
    </Desktop>
  );
}
