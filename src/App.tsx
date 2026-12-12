import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor } from "./state/useEditor";
import { createDoc } from "./model/doc";
import type { PubImportReport } from "./format/pub";
import { importPubInWorker } from "./lib/pubImport";
import { parseProject, serializeProject } from "./format/project";
import { downloadBlob, downloadDataUrl, safeFilename } from "./lib/files";
import { exportPdf } from "./export/pdf";
import { exportPagePng } from "./export/png";
import { Ribbon, type RibbonTab } from "./components/Ribbon";
import { Canvas } from "./components/Canvas";
import { PagePane } from "./components/PagePane";
import { Inspector } from "./components/Inspector";
import { StatusBar } from "./components/StatusBar";
import { StartScreen } from "./components/StartScreen";
import { ImportReportDialog, PageSetupDialog } from "./components/Dialogs";
import { Icon } from "./components/Icon";

type ModalState = { kind: "pageSetup" } | { kind: "import"; report: PubImportReport } | null;
type Toast = { id: number; message: string; kind: "info" | "error" };

export default function App() {
  const api = useEditor();
  const [tab, setTab] = useState<RibbonTab>("home");
  const [modal, setModal] = useState<ModalState>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const pubInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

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

  const loadFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const file = list[0];
      if (!file) return;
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
          api.setDoc(result.doc);
          api.markSaved();
          requestAnimationFrame(() => api.fitZoom());
          setModal({ kind: "import", report: result.report });
          notify(`Opened ${file.name} · ${result.report.pageCount} page${result.report.pageCount === 1 ? "" : "s"} imported.`);
        } else {
          const text = new TextDecoder().decode(bytes);
          const doc = parseProject(text);
          api.setDoc(doc);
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

  const startBlank = useCallback(() => {
    api.setDoc(createDoc({ title: "Untitled publication" }));
    requestAnimationFrame(() => api.fitZoom());
    setTab("home");
  }, [api]);

  const startTemplate = useCallback(
    (doc: ReturnType<typeof createDoc>) => {
      api.setDoc(doc);
      requestAnimationFrame(() => api.fitZoom());
      setTab("home");
    },
    [api],
  );

  const restoreDraft = useCallback(
    (doc: ReturnType<typeof createDoc>) => {
      api.setDoc(doc);
      requestAnimationFrame(() => api.fitZoom());
      setTab("home");
      notify("Draft restored.");
    },
    [api, notify],
  );

  const confirmLeave = useCallback((): boolean => {
    if (!api.doc || !api.dirty) return true;
    return window.confirm("Close this publication? Your latest edits are kept as an autosaved draft.");
  }, [api.doc, api.dirty]);

  const newPublication = useCallback(() => {
    if (!confirmLeave()) return;
    api.setDoc(null);
    setTab("home");
  }, [api, confirmLeave]);

  const closePublication = useCallback(() => {
    if (!confirmLeave()) return;
    api.setDoc(null);
    setTab("home");
  }, [api, confirmLeave]);

  const save = useCallback(() => {
    const doc = api.doc;
    if (!doc) return;
    const blob = new Blob([serializeProject(doc)], { type: "application/json" });
    downloadBlob(blob, safeFilename(doc.title, "presswork"));
    api.markSaved();
    notify(`Saved ${safeFilename(doc.title, "presswork")}`);
  }, [api, notify]);

  const savePdf = useCallback(async () => {
    const doc = api.doc;
    if (!doc) return;
    setBusy("Building PDF…");
    try {
      const blob = await exportPdf(doc, {
        onProgress: (done, total) => setBusy(`Building PDF… page ${done} of ${total}`),
      });
      downloadBlob(blob, safeFilename(doc.title, "pdf"));
      notify("PDF exported.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The PDF could not be built.", "error");
    } finally {
      setBusy(null);
    }
  }, [api, notify]);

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

      if (mod && key === "s") {
        event.preventDefault();
        save();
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
        void savePdf();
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
  }, [api, save, savePdf]);

  const modalNode =
    modal?.kind === "pageSetup" ? (
      <PageSetupDialog api={api} onClose={() => setModal(null)} />
    ) : modal?.kind === "import" ? (
      <ImportReportDialog report={modal.report} onClose={() => setModal(null)} />
    ) : null;

  return (
    <>
      {api.doc ? (
        <div className="app">
          <Ribbon
            api={api}
            tab={tab}
            onTab={setTab}
            onNew={newPublication}
            onOpen={() => projectInput.current?.click()}
            onImportPub={() => pubInput.current?.click()}
            onSave={save}
            onExportPdf={() => void savePdf()}
            onExportPng={() => void savePng()}
            onPageSetup={() => setModal({ kind: "pageSetup" })}
            onClose={closePublication}
            notify={notify}
            busy={Boolean(busy)}
          />
          <div className="workbench">
            {api.view.pagePane && <PagePane api={api} />}
            <Canvas api={api} onImageDropped={(src, size) => api.addImage(src, size)} />
            {api.view.inspector && <Inspector api={api} onPageSetup={() => setModal({ kind: "pageSetup" })} />}
          </div>
          <StatusBar api={api} />
        </div>
      ) : (
        <StartScreen
          onTemplate={startTemplate}
          onBlank={startBlank}
          onFiles={loadFiles}
          onRestore={restoreDraft}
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
    </>
  );
}
