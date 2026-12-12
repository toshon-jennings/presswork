/**
 * Main-thread side of the import worker. The worker parses and converts the
 * file; this module adds a timeout, reports progress to the caller, and does
 * the two steps that need a page: measuring frames and checking fonts.
 */
import type { PubImportProgress, PubImportResult } from "../format/pub";

export interface ImportWorkerOptions {
  onProgress?: (progress: PubImportProgress) => void;
  /** How long to wait before the worker is stopped. */
  timeoutMs?: number;
}

export const DEFAULT_IMPORT_TIMEOUT_MS = 90_000;

type WorkerReply =
  | { type: "progress"; progress: PubImportProgress }
  | { type: "done"; result: PubImportResult }
  | { type: "error"; message: string };

/** The worker has no DOM, so its report is finished here on the page. */
async function finishOnPage(result: PubImportResult): Promise<PubImportResult> {
  const { finishImportOnPage } = await import("../format/pub");
  return finishImportOnPage(result);
}

async function importHere(
  bytes: Uint8Array,
  fileName: string,
  options: ImportWorkerOptions,
): Promise<PubImportResult> {
  const { finishImportOnPage, importPub } = await import("../format/pub");
  return finishImportOnPage(
    importPub(bytes, fileName, { onProgress: options.onProgress, measureText: false }),
  );
}

export function importPubInWorker(
  bytes: Uint8Array,
  fileName: string,
  options: ImportWorkerOptions = {},
): Promise<PubImportResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_IMPORT_TIMEOUT_MS;
  // A browser that refuses to start a worker should still open the file.
  if (typeof Worker === "undefined") return importHere(bytes, fileName, options);

  return new Promise<PubImportResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("../format/pub/importWorker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      void importHere(bytes, fileName, options).then(resolve, reject);
      return;
    }

    let stopped = false;
    /** The worker is done sending, so its timer must not fire during the page work. */
    const stopWorker = () => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timer);
      worker.terminate();
    };
    const finish = (settle: () => void) => {
      if (stopped) return;
      stopWorker();
      settle();
    };
    const timer = window.setTimeout(() => {
      if (stopped) return;
      stopWorker();
      reject(
        new Error(
          `Reading ${fileName} was stopped after ${Math.round(timeoutMs / 1000)} seconds; the file may be damaged or too large.`,
        ),
      );
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if (reply.type === "progress") {
        options.onProgress?.(reply.progress);
        return;
      }
      if (reply.type === "done") {
        // Measuring needs the page's fonts, so the last step runs here, after
        // the worker has stopped and its timeout is cancelled.
        stopWorker();
        void finishOnPage(reply.result).then(
          (result) => resolve(result),
          () => resolve(reply.result),
        );
        return;
      }
      finish(() => reject(new Error(reply.message)));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(() =>
        reject(new Error("The importer stopped without a message. The file may be damaged.")),
      );
    };

    // Transfer a copy so the caller's bytes stay usable on the page.
    const buffer = bytes.slice().buffer;
    worker.postMessage({ bytes: buffer, fileName }, [buffer]);
  });
}
