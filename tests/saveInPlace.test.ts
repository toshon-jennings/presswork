/**
 * Save in place, driven through the File System Access picker.
 *
 * The picker needs a real click in a real browser, so these cases stand in for
 * it: a fake `window.showSaveFilePicker` returns a fake file that records every
 * write. That is enough to prove the parts that used to rest on one manual
 * click — the same file is written twice, a cancelled picker writes nothing,
 * and a browser with no picker downloads instead.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { canSaveInPlace, createSaver, type SaveHandle } from "../src/lib/files";

/** A file the fake picker hands back: it keeps every blob written to it. */
class FakeFile implements SaveHandle {
  readonly writes: string[] = [];
  writables = 0;
  failNextWritable = false;

  constructor(public readonly name: string) {}

  async createWritable() {
    if (this.failNextWritable) {
      this.failNextWritable = false;
      throw new Error("The file disappeared.");
    }
    this.writables += 1;
    const file = this;
    return {
      async write(data: Blob) {
        file.writes.push(new TextDecoder().decode(new Uint8Array(await data.arrayBuffer())));
      },
      async close() {},
    };
  }
}

type PickerResult = FakeFile | null | Error;

/** A picker that answers each call from a list, and counts the calls. */
function installPicker(results: PickerResult[], suggests: string[] = []): { calls: number } {
  const counter = { calls: 0 };
  (globalThis as { window?: unknown }).window = {
    showSaveFilePicker: async (options?: { suggestedName?: string }) => {
      suggests.push(options?.suggestedName ?? "");
      const result = results[Math.min(counter.calls, results.length - 1)];
      counter.calls += 1;
      if (result === null || result === undefined) return null;
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return counter;
}

/** A browser with no file picker at all, such as Safari or Firefox. */
function installNoPicker(): void {
  (globalThis as { window?: unknown }).window = {};
}

const realWindow = (globalThis as { window?: unknown }).window;

beforeEach(() => {
  (globalThis as { window?: unknown }).window = undefined;
});

afterEach(() => {
  (globalThis as { window?: unknown }).window = realWindow;
});

describe("save in place", () => {
  test("the first save asks where to write and the second writes that same file", async () => {
    const file = new FakeFile("newsletter.presswork");
    const suggested: string[] = [];
    const picker = installPicker([file], suggested);
    const downloads: string[] = [];
    const saver = createSaver({ download: (_blob, name) => downloads.push(name) });

    const first = await saver.save(new Blob(["first draft"]), "newsletter.presswork");
    const second = await saver.save(new Blob(["second draft"]), "newsletter.presswork");

    expect(picker.calls).toBe(1);
    expect(suggested).toEqual(["newsletter.presswork"]);
    expect(first).toEqual({ kind: "saved", name: "newsletter.presswork" });
    expect(second).toEqual({ kind: "saved", name: "newsletter.presswork" });
    // Two writes to the one file, each with what that save held.
    expect(file.writables).toBe(2);
    expect(file.writes).toEqual(["first draft", "second draft"]);
    expect(downloads).toEqual([]);
    expect(saver.name).toBe("newsletter.presswork");
  });

  test("a cancelled picker writes nothing and the next save asks again", async () => {
    const file = new FakeFile("newsletter.presswork");
    const picker = installPicker([null, file]);
    const downloads: string[] = [];
    const saver = createSaver({ download: (_blob, name) => downloads.push(name) });

    const outcome = await saver.save(new Blob(["draft"]), "newsletter.presswork");

    expect(outcome).toEqual({ kind: "cancelled" });
    expect(file.writes).toEqual([]);
    expect(file.writables).toBe(0);
    expect(downloads).toEqual([]);
    expect(saver.name).toBeNull();

    // The user cancels once, then picks a file: the document is not bound by
    // the cancelled attempt, so the next save asks again and writes.
    const second = await saver.save(new Blob(["draft"]), "newsletter.presswork");
    expect(picker.calls).toBe(2);
    expect(second).toEqual({ kind: "saved", name: "newsletter.presswork" });
    expect(file.writes).toEqual(["draft"]);
  });

  test("a picker that reports the cancel as an abort is a cancel, not an error", async () => {
    const abort = new DOMException("The user aborted a request.", "AbortError");
    const picker = installPicker([abort]);
    const saver = createSaver({ download: () => undefined });

    const outcome = await saver.save(new Blob(["draft"]), "newsletter.presswork");

    expect(outcome).toEqual({ kind: "cancelled" });
    expect(picker.calls).toBe(1);
    expect(saver.name).toBeNull();
  });

  test("a browser without a picker downloads the file instead", async () => {
    installNoPicker();
    expect(canSaveInPlace()).toBe(false);
    const downloads: { name: string; bytes: number }[] = [];
    const saver = createSaver({
      download: (blob, name) => downloads.push({ name, bytes: blob.size }),
    });

    const outcome = await saver.save(new Blob(["third draft"]), "newsletter.presswork");
    // A second save downloads again: there is no file to replace.
    await saver.save(new Blob(["fourth draft"]), "newsletter.presswork");

    expect(outcome).toEqual({ kind: "downloaded", name: "newsletter.presswork" });
    expect(downloads).toEqual([
      { name: "newsletter.presswork", bytes: 11 },
      { name: "newsletter.presswork", bytes: 12 },
    ]);
    expect(saver.name).toBeNull();
  });

  test("a write that fails drops the file, so the next save asks again", async () => {
    const file = new FakeFile("newsletter.presswork");
    file.failNextWritable = true;
    const picker = installPicker([file]);
    const saver = createSaver({ download: () => undefined });

    const failed = saver.save(new Blob(["draft"]), "newsletter.presswork");
    await expect(failed).rejects.toThrow("The file disappeared.");
    expect(saver.name).toBeNull();
    expect(picker.calls).toBe(1);

    const retried = await saver.save(new Blob(["draft again"]), "newsletter.presswork");
    expect(picker.calls).toBe(2);
    expect(retried).toEqual({ kind: "saved", name: "newsletter.presswork" });
    expect(file.writes).toEqual(["draft again"]);
  });

  test("reset unbinds the document from its file", async () => {
    const first = new FakeFile("one.presswork");
    const second = new FakeFile("two.presswork");
    const picker = installPicker([first, second]);
    const saver = createSaver({ download: () => undefined });

    await saver.save(new Blob(["a"]), "one.presswork");
    saver.reset();
    expect(saver.name).toBeNull();
    await saver.save(new Blob(["b"]), "two.presswork");

    expect(picker.calls).toBe(2);
    expect(first.writes).toEqual(["a"]);
    expect(second.writes).toEqual(["b"]);
  });
});
