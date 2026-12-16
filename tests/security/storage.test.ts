import "./dom";
import { beforeEach, describe, expect, test } from "bun:test";
import {
  RECENT_KEY,
  RECENT_LIMIT,
  SAVE_FULL_MESSAGE,
  loadDraftRecord,
  loadRecents,
  storeDraft,
} from "../../src/state/useEditor";

const DRAFT_KEY = "presswork.draft.v1";
const SAFE_IMAGE = "data:image/png;base64,AAAA";

const storage = new Map<string, string>();
const localStorageMock = {
  getItem(key: string) {
    return storage.has(key) ? storage.get(key)! : null;
  },
  setItem(key: string, value: string) {
    storage.set(key, String(value));
  },
  removeItem(key: string) {
    storage.delete(key);
  },
  clear() {
    storage.clear();
  },
  key(index: number) {
    return [...storage.keys()][index] ?? null;
  },
  get length() {
    return storage.size;
  },
};

beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, "localStorage", {
    value: localStorageMock,
    configurable: true,
  });
});

function rawDoc(extra: Record<string, unknown> = {}) {
  return {
    version: 1,
    title: "Stored",
    pageW: 612,
    pageH: 792,
    margins: { top: 54, right: 54, bottom: 54, left: 54 },
    pageBackground: "url(https://evil.test/background)",
    pages: [
      {
        id: "p1",
        name: "Page 1",
        background: "url(https://evil.test/page)",
        objects: [
          {
            id: "t1",
            kind: "text",
            x: 10,
            y: 10,
            w: 100,
            h: 50,
            html: '<p>Safe<script>alert(1)</script><img src=x onerror=x></p>',
            style: { color: "url(javascript:alert(1))" },
          },
          { id: "im-bad", kind: "image", x: 0, y: 0, w: 10, h: 10, src: "https://evil.test/x.png" },
          { id: "im-good", kind: "image", x: 0, y: 0, w: 10, h: 10, src: SAFE_IMAGE },
        ],
      },
    ],
    guidesV: [1, null],
    guidesH: [],
    ...extra,
  };
}

describe("draft storage loading", () => {
  test("sanitizes a stored draft and repairs invalid metadata", () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ doc: rawDoc(), savedAt: "not-a-number", recentId: "rc_saved" }),
    );

    const loaded = loadDraftRecord();
    expect(loaded).not.toBeNull();
    expect(loaded!.recentId).toBe("rc_saved");
    expect(Number.isFinite(loaded!.savedAt)).toBe(true);
    expect(loaded!.doc.pageBackground).toBe("#ffffff");
    expect(loaded!.doc.guidesV).toEqual([1]);
    expect(loaded!.doc.pages[0].background).toBe("");

    const objects = loaded!.doc.pages[0].objects as any[];
    expect(objects.map((obj) => obj.id)).toEqual(["t1", "im-good"]);
    expect(objects[0].html).toBe("<p>Safe</p>");
    expect(objects[0].style.color).toBe("#1e1b16");
    expect(objects[1].src).toBe(SAFE_IMAGE);
  });

  test("treats missing, malformed or damaged drafts as no draft", () => {
    expect(loadDraftRecord()).toBeNull();

    localStorage.setItem(DRAFT_KEY, "not json");
    expect(loadDraftRecord()).toBeNull();

    localStorage.setItem(DRAFT_KEY, JSON.stringify({ doc: { pages: [] } }));
    expect(loadDraftRecord()).toBeNull();

    localStorage.setItem(DRAFT_KEY, JSON.stringify({ doc: { pages: [null, "bad"] } }));
    expect(loadDraftRecord()).toBeNull();

    localStorage.setItem(DRAFT_KEY, JSON.stringify({ doc: { pages: "not-an-array" } }));
    expect(loadDraftRecord()).toBeNull();
  });
});

describe("draft storage saving", () => {
  test("reports a quota error instead of throwing and succeeds after space is freed", () => {
    const original = localStorageMock.setItem;
    localStorageMock.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    try {
      const doc = rawDoc();
      expect(storeDraft(doc, 1234, "rc_1")).toEqual({ ok: false, skippedPictures: 0 });
      expect(storage.has(DRAFT_KEY)).toBe(false);
      expect(SAVE_FULL_MESSAGE).toContain(".presswork");
    } finally {
      localStorageMock.setItem = original;
    }

    const doc = rawDoc();
    expect(storeDraft(doc, 1234, "rc_1")).toEqual({ ok: true, skippedPictures: 0 });
    expect(loadDraftRecord()?.doc.title).toBe("Stored");
  });

  test("leaves out large pictures when storage is full and says how many", () => {
    const original = localStorageMock.setItem;
    localStorageMock.setItem = (key: string, value: string) => {
      if (String(value).length > 150_000) throw new DOMException("full", "QuotaExceededError");
      storage.set(key, String(value));
    };
    try {
      const doc = rawDoc();
      (doc.pages[0].objects as any[]).push({
        id: "im-big",
        kind: "image",
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        src: "data:image/png;base64," + "A".repeat(300_000),
      });
      expect(storeDraft(doc, 1234, "rc_1")).toEqual({ ok: true, skippedPictures: 1 });
      const loaded = loadDraftRecord();
      expect(loaded).not.toBeNull();
      const objects = loaded!.doc.pages[0].objects as any[];
      expect(objects.some((obj) => obj.id === "im-big")).toBe(false);
      expect(objects.some((obj) => obj.id === "t1")).toBe(true);
    } finally {
      localStorageMock.setItem = original;
    }
  });
});

describe("recent project storage loading", () => {
  test("skips damaged entries, sanitizes documents and enforces the list limit", () => {
    const valid = Array.from({ length: RECENT_LIMIT + 2 }, (_, index) => ({
      id: `rc_${index}`,
      title: index === 0 ? "   " : `Project ${index}`,
      pageCount: 999,
      savedAt: index === 1 ? "bad" : 1000 + index,
      doc: rawDoc({ title: `Doc ${index}` }),
    }));
    const stored = [
      null,
      "bad",
      { id: "no-doc" },
      { id: "bad-doc", doc: { pages: [] } },
      { id: "bad-pages", doc: { pages: "no" } },
      { id: 42, doc: rawDoc() },
      ...valid,
    ];
    localStorage.setItem(RECENT_KEY, JSON.stringify(stored));

    const loaded = loadRecents();
    expect(loaded).toHaveLength(RECENT_LIMIT);
    expect(loaded.map((entry) => entry.id)).toEqual(["rc_0", "rc_1", "rc_2", "rc_3", "rc_4"]);

    expect(loaded[0].title).toBe("Untitled publication");
    expect(loaded[0].pageCount).toBe(1);
    expect(Number.isFinite(loaded[1].savedAt)).toBe(true);
    expect(loaded[2].savedAt).toBe(1002);

    for (const entry of loaded) {
      expect(entry.doc.pageBackground).toBe("#ffffff");
      expect(entry.doc.pages[0].background).toBe("");
      const objects = entry.doc.pages[0].objects as any[];
      expect(objects.map((obj) => obj.id)).toEqual(["t1", "im-good"]);
      expect(objects[0].html).toBe("<p>Safe</p>");
      expect(objects[0].style.color).toBe("#1e1b16");
      expect(objects[1].src).toBe(SAFE_IMAGE);
    }
  });

  test("returns an empty list for missing, malformed or non-array storage", () => {
    expect(loadRecents()).toEqual([]);

    localStorage.setItem(RECENT_KEY, "not json");
    expect(loadRecents()).toEqual([]);

    localStorage.setItem(RECENT_KEY, JSON.stringify({ id: "rc_1", doc: rawDoc() }));
    expect(loadRecents()).toEqual([]);

    localStorage.setItem(RECENT_KEY, JSON.stringify([{ id: "rc_1", doc: { pages: [] } }]));
    expect(loadRecents()).toEqual([]);
  });
});
