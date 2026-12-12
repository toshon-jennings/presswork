import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { buildDocument, type PubModel } from "../src/format/pub/index";
import { importPubInWorker } from "../src/lib/pubImport";

/**
 * The import worker, exercised on a stand-in: a real worker cannot run here,
 * and the timeout is main-thread code that no browser check has covered.
 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { preventDefault(): void }) => void) | null = null;
  terminated = false;
  posted: unknown = null;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: unknown): void {
    this.posted = message;
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(data: unknown): void {
    this.onmessage?.({ data });
  }
}

const realWindow = (globalThis as { window?: unknown }).window;
const realWorker = (globalThis as { Worker?: unknown }).Worker;

beforeEach(() => {
  FakeWorker.instances = [];
  (globalThis as { window?: unknown }).window = globalThis;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
});

afterEach(() => {
  (globalThis as { window?: unknown }).window = realWindow;
  (globalThis as { Worker?: unknown }).Worker = realWorker;
});

function emptyModel(): PubModel {
  return {
    contents: {
      widthEmu: 7772400,
      heightEmu: 10058400,
      pageList: [],
      pages: new Map(),
      shapeInfos: new Map(),
      paletteColors: [],
      cells: new Map(),
    },
    quill: {
      texts: new Map(),
      fonts: [],
      textColors: [],
      defaultCharStyles: [],
      defaultParaStyles: [],
      tableCells: new Map(),
    },
    escher: { shapes: new Map(), topLevel: [], delayIndices: [] },
    images: [],
    warnings: [],
    version: "Publisher 2002–2019",
  };
}

describe("import worker", () => {
  test("a worker that never answers is stopped and named in the message", async () => {
    const started = Date.now();
    const promise = importPubInWorker(new Uint8Array([1, 2, 3]), "slow.pub", { timeoutMs: 60 });
    const error = await promise.then(
      () => null,
      (reason: Error) => reason,
    );
    expect(error?.message).toBe(
      "Reading slow.pub was stopped after 0 seconds; the file may be damaged or too large.",
    );
    expect(FakeWorker.instances.length).toBe(1);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    // It gave up on the timer, not on its own.
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test("a finished import stops the worker and keeps the document", async () => {
    const result = buildDocument(emptyModel(), "small.pub");
    const promise = importPubInWorker(new Uint8Array([1, 2, 3]), "small.pub", { timeoutMs: 5000 });
    const worker = FakeWorker.instances[0];
    worker.reply({ type: "progress", progress: { stage: "pages", done: 0, total: 2 } });
    worker.reply({ type: "done", result });
    const imported = await promise;
    expect(imported.doc.pages.length).toBe(result.doc.pages.length);
    expect(worker.terminated).toBe(true);
  });

  test("a damaged file rejects with the sentence the worker sent", async () => {
    const promise = importPubInWorker(new Uint8Array([1, 2, 3]), "cut.pub", { timeoutMs: 5000 });
    FakeWorker.instances[0].reply({
      type: "error",
      message: 'This Publisher file is damaged. Stream "Contents" is truncated.',
    });
    const error = await promise.then(
      () => null,
      (reason: Error) => reason,
    );
    expect(error?.message).toBe('This Publisher file is damaged. Stream "Contents" is truncated.');
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });
});
