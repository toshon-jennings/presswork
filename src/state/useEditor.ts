import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cloneDoc,
  createPage,
  findObject,
  pageIndexOf,
  imageObject,
  shapeObject,
  textObject,
  uid,
} from "../model/doc";
import type { Doc, ImageObject, SceneObject, ShapeKind, TextObject } from "../model/types";
import { normalizeDoc } from "../format/project";

const STORAGE_KEY = "presswork.draft.v1";
export const RECENT_KEY = "presswork.recent.v1";
export const RECENT_LIMIT = 5;
const HISTORY_LIMIT = 60;
export const SAVE_FULL_MESSAGE =
  "Browser storage is full, so the draft was not saved. Save the publication as a .presswork file to keep your changes.";

export function partialDraftMessage(count: number): string {
  return `Browser storage is full. The draft was saved without ${count} large picture${count === 1 ? "" : "s"}. Save a .presswork file to keep the full document.`;
}

export interface DraftSaveResult {
  ok: boolean;
  skippedPictures: number;
}

/** A picture whose data URL is larger than this is left out of a full draft. */
const DRAFT_OMIT_IMAGE_CHARS = 256 * 1024;

export function storeDraft(doc: Doc, savedAt: number, recentId?: string | null): DraftSaveResult {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ doc, savedAt, recentId }));
    return { ok: true, skippedPictures: 0 };
  } catch {
    // Storage is full. Try again after leaving out the largest pictures.
  }
  const large: Array<{ id: string; length: number }> = [];
  for (const page of doc.pages) {
    for (const obj of page.objects) {
      if (obj.kind === "image" && obj.src.length > DRAFT_OMIT_IMAGE_CHARS) {
        large.push({ id: obj.id, length: obj.src.length });
      }
    }
  }
  large.sort((a, b) => b.length - a.length);
  if (!large.length) return { ok: false, skippedPictures: 0 };
  const omitted = new Set<string>();
  for (const item of large) {
    omitted.add(item.id);
    const trimmed: Doc = {
      ...doc,
      pages: doc.pages.map((page) => ({
        ...page,
        objects: page.objects.filter((obj) => !omitted.has(obj.id)),
      })),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ doc: trimmed, savedAt, recentId }));
      return { ok: true, skippedPictures: omitted.size };
    } catch {
      // Still full: leave out the next largest picture.
    }
  }
  return { ok: false, skippedPictures: 0 };
}

export interface RecentProject {
  id: string;
  title: string;
  pageCount: number;
  savedAt: number;
  doc: Doc;
}

export interface ViewPrefs {
  rulers: boolean;
  grid: boolean;
  guides: boolean;
  snap: boolean;
  pagePane: boolean;
  inspector: boolean;
}

const DEFAULT_VIEW: ViewPrefs = {
  rulers: true,
  grid: false,
  guides: true,
  snap: true,
  pagePane: true,
  inspector: true,
};

export interface EditorApi {
  doc: Doc | null;
  pageIndex: number;
  page: Doc["pages"][number] | null;
  selection: string[];
  selectedObjects: SceneObject[];
  editingId: string | null;
  zoom: number;
  view: ViewPrefs;
  dirty: boolean;
  savedAt: number | null;
  saveError: string | null;
  saveErrorKind: "failed" | "partial" | null;
  hasDraft: boolean;
  recents: RecentProject[];
  canUndo: boolean;
  canRedo: boolean;
  setDoc: (doc: Doc | null, opts?: { resetHistory?: boolean; zoom?: number; recentId?: string; savedAt?: number }) => void;
  apply: (mutator: (draft: Doc) => void, opts?: { history?: boolean; dirty?: boolean }) => void;
  preview: (mutator: (draft: Doc) => void) => void;
  commitFrom: (before: Doc) => void;
  undo: () => void;
  redo: () => void;
  setSelection: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;
  setPageIndex: (index: number) => void;
  setEditingId: (id: string | null) => void;
  setZoom: (zoom: number) => void;
  fitZoom: (viewportW?: number, viewportH?: number) => void;
  setView: (patch: Partial<ViewPrefs>) => void;
  addPage: () => void;
  duplicatePage: (index: number) => void;
  deletePage: (index: number) => void;
  movePage: (from: number, to: number) => void;
  addText: (partial?: Partial<TextObject>) => void;
  addShape: (shape: ShapeKind) => void;
  addImage: (src: string, intrinsic?: { w: number; h: number }, partial?: Partial<ImageObject>) => void;
  updateObject: (id: string, mutator: (obj: SceneObject) => void, opts?: { history?: boolean }) => void;
  updateSelected: (mutator: (obj: SceneObject) => void) => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  copySelection: () => void;
  pasteClipboard: () => void;
  bringForward: (front?: boolean) => void;
  sendBackward: (back?: boolean) => void;
  clearDraft: () => void;
  markSaved: (opts?: { recentId?: string }) => void;
}

export function loadDraftRecord(): { doc: Doc; savedAt: number; recentId?: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { doc?: Doc; savedAt?: number; recentId?: string };
    if (!parsed.doc || !Array.isArray(parsed.doc.pages) || !parsed.doc.pages.length) return null;
    const doc = normalizeDoc(parsed.doc);
    if (!doc.pages.length) return null;
    return {
      doc,
      savedAt: typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
      recentId: typeof parsed.recentId === "string" ? parsed.recentId : undefined,
    };
  } catch {
    return null;
  }
}

function loadDraft(): Doc | null {
  return loadDraftRecord()?.doc ?? null;
}

export function loadRecents(): RecentProject[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: RecentProject[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Partial<RecentProject>;
      if (typeof entry.id !== "string" || !entry.doc) continue;
      if (!Array.isArray(entry.doc.pages) || !entry.doc.pages.length) continue;
      let doc: Doc;
      try {
        doc = normalizeDoc(entry.doc);
      } catch {
        continue;
      }
      if (!doc.pages.length) continue;
      out.push({
        id: entry.id,
        title: typeof entry.title === "string" && entry.title.trim() ? entry.title : "Untitled publication",
        pageCount: doc.pages.length,
        savedAt: typeof entry.savedAt === "number" && Number.isFinite(entry.savedAt) ? entry.savedAt : Date.now(),
        doc,
      });
    }
    return out.slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

function persistRecents(list: RecentProject[]): RecentProject[] {
  let next = list.slice(0, RECENT_LIMIT);
  while (next.length) {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    } catch {
      // Storage full: drop the oldest entry and try again.
      next = next.slice(0, -1);
    }
  }
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // ignore
  }
  return [];
}

export function useEditor(): EditorApi {
  const recentsRef = useRef<RecentProject[]>([]);
  const activeRecentId = useRef<string | null>(null);
  const [recents, setRecents] = useState<RecentProject[]>(() => {
    const loaded = loadRecents();
    recentsRef.current = loaded;
    return loaded;
  });
  const [docState, setDocState] = useState<Doc | null>(null);
  const [past, setPast] = useState<Doc[]>([]);
  const [future, setFuture] = useState<Doc[]>([]);
  const [selection, setSelectionState] = useState<string[]>([]);
  const [pageIndex, setPageIndexState] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [zoom, setZoomState] = useState(0.82);
  const [view, setViewState] = useState<ViewPrefs>(DEFAULT_VIEW);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveErrorKind, setSaveErrorKind] = useState<"failed" | "partial" | null>(null);
  const [hasDraft, setHasDraft] = useState(false);
  const docRef = useRef<Doc | null>(null);
  const clipboard = useRef<SceneObject[]>([]);
  const saveTimer = useRef<number | null>(null);

  const setDocStateBoth = useCallback((next: Doc | null) => {
    docRef.current = next;
    setDocState(next);
  }, []);

  const rememberRecent = useCallback(
    (doc: Doc, opts?: { id?: string; savedAt?: number; replaceId?: string | null }) => {
      const id = opts?.id ?? activeRecentId.current ?? uid("rc");
      const replaceId = opts?.replaceId !== undefined ? opts.replaceId : activeRecentId.current;
      let list = recentsRef.current;
      if (replaceId && replaceId !== id) list = list.filter((entry) => entry.id !== replaceId);
      const entry: RecentProject = {
        id,
        title: doc.title.trim() || "Untitled publication",
        pageCount: doc.pages.length,
        savedAt: opts?.savedAt ?? Date.now(),
        doc,
      };
      const next = persistRecents([entry, ...list.filter((item) => item.id !== id)]);
      activeRecentId.current = id;
      recentsRef.current = next;
      setRecents(next);
    },
    [],
  );

  // Bring an existing autosaved draft into the recent list, keeping the draft
  // key and its content as they were.
  useEffect(() => {
    const draft = loadDraftRecord();
    setHasDraft(draft !== null);
    if (!draft) return;
    const draftId = draft.recentId ?? "draft";
    if (recentsRef.current.some((entry) => entry.id === draftId)) {
      activeRecentId.current = draftId;
      return;
    }
    rememberRecent(draft.doc, { id: draftId, savedAt: draft.savedAt, replaceId: null });
  }, [rememberRecent]);

  const clampPage = (d: Doc | null, index: number) => {
    if (!d) return 0;
    return Math.max(0, Math.min(d.pages.length - 1, index));
  };

  const recordDraftSave = useCallback((result: DraftSaveResult, when: number) => {
    if (!result.ok) {
      setSaveError(SAVE_FULL_MESSAGE);
      setSaveErrorKind("failed");
      return;
    }
    setSavedAt(when);
    setHasDraft(true);
    if (result.skippedPictures > 0) {
      setSaveError(partialDraftMessage(result.skippedPictures));
      setSaveErrorKind("partial");
    } else {
      setSaveError(null);
      setSaveErrorKind(null);
    }
  }, []);

  const setDoc = useCallback(
    (next: Doc | null, opts?: { resetHistory?: boolean; zoom?: number; recentId?: string; savedAt?: number }) => {
      setDocStateBoth(next);
      setPast([]);
      setFuture([]);
      setSelectionState([]);
      setEditingId(null);
      setPageIndexState(0);
      setDirty(Boolean(next));
      if (opts?.zoom) setZoomState(opts.zoom);
      if (next) {
        const savedAt = opts?.savedAt ?? Date.now();
        const recentId = opts?.recentId ?? uid("rc");
        activeRecentId.current = recentId;
        recordDraftSave(storeDraft(next, savedAt, recentId), savedAt);
        if (opts?.recentId) {
          rememberRecent(next, { id: recentId, savedAt, replaceId: null });
        }
      } else {
        activeRecentId.current = null;
      }
    },
    [setDocStateBoth, rememberRecent, recordDraftSave],
  );

  const apply = useCallback(
    (mutator: (draft: Doc) => void, opts?: { history?: boolean; dirty?: boolean }) => {
      const prev = docRef.current;
      if (!prev) return;
      const next = cloneDoc(prev);
      mutator(next);
      if (opts?.history !== false) {
        setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), prev]);
        setFuture([]);
      }
      setDocStateBoth(next);
      // A redraw with the same content, after a font loads, is not a change.
      if (opts?.dirty !== false) setDirty(true);
    },
    [setDocStateBoth],
  );

  const preview = useCallback(
    (mutator: (draft: Doc) => void) => apply(mutator, { history: false }),
    [apply],
  );

  const commitFrom = useCallback((before: Doc) => {
    setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), before]);
    setFuture([]);
    setDirty(true);
  }, []);

  const undo = useCallback(() => {
    setPast((p) => {
      if (!p.length || !docRef.current) return p;
      const prev = p[p.length - 1];
      setFuture((f) => [docRef.current!, ...f].slice(0, HISTORY_LIMIT));
      setDocStateBoth(prev);
      setEditingId(null);
      setDirty(true);
      return p.slice(0, -1);
    });
  }, [setDocStateBoth]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length || !docRef.current) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), docRef.current!]);
      setDocStateBoth(next);
      setEditingId(null);
      setDirty(true);
      return f.slice(1);
    });
  }, [setDocStateBoth]);

  const setSelection = useCallback((ids: string[]) => {
    setSelectionState(ids);
    setEditingId(null);
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectionState((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));
  }, []);

  const selectAll = useCallback(() => {
    const d = docRef.current;
    if (!d) return;
    const page = d.pages[Math.max(0, Math.min(d.pages.length - 1, pageIndex))];
    setSelectionState(page ? page.objects.filter((o) => !o.locked).map((o) => o.id) : []);
    setEditingId(null);
  }, [pageIndex]);

  const setPageIndex = useCallback(
    (index: number) => {
      setPageIndexState((prev) => {
        const next = clampPage(docRef.current, index);
        if (next !== prev) {
          setSelectionState([]);
          setEditingId(null);
        }
        return next;
      });
    },
    [],
  );

  const setZoom = useCallback((next: number) => {
    setZoomState(Math.max(0.2, Math.min(3, next)));
  }, []);

  const fitZoom = useCallback((viewportW?: number, viewportH?: number) => {
    const d = docRef.current;
    if (!d) return;
    const frame = document.querySelector(".presswork-window .os-window-body");
    const w = (viewportW ?? (frame?.clientWidth || window.innerWidth) - 560) - 80;
    const h = (viewportH ?? (frame?.clientHeight || window.innerHeight) - 260) - 60;
    const z = Math.min(w / d.pageW, h / d.pageH);
    setZoomState(Math.max(0.2, Math.min(2, Math.round(z * 100) / 100)));
  }, []);

  const setView = useCallback((patch: Partial<ViewPrefs>) => {
    setViewState((v) => ({ ...v, ...patch }));
  }, []);

  const addPage = useCallback(() => {
    apply((d) => {
      const index = clampPage(d, pageIndex) + 1;
      d.pages.splice(index, 0, createPage(`Page ${d.pages.length + 1}`));
      setPageIndexState(index);
    });
    setEditingId(null);
    setSelectionState([]);
  }, [apply, pageIndex]);

  const duplicatePage = useCallback(
    (index: number) => {
      apply((d) => {
        const source = d.pages[Math.max(0, Math.min(d.pages.length - 1, index))];
        if (!source) return;
        const copy = cloneDoc({ ...d, pages: [source] }).pages[0];
        copy.id = uid("pg");
        copy.name = `${source.name} copy`;
        copy.objects = copy.objects.map((o) => ({ ...o, id: uid(o.kind.slice(0, 2)) }));
        d.pages.splice(index + 1, 0, copy);
        setPageIndexState(index + 1);
      });
    },
    [apply],
  );

  const deletePage = useCallback(
    (index: number) => {
      apply((d) => {
        if (d.pages.length <= 1) return;
        d.pages.splice(index, 1);
        setPageIndexState(Math.max(0, Math.min(d.pages.length - 1, index)));
      });
      setSelectionState([]);
    },
    [apply],
  );

  const movePage = useCallback(
    (from: number, to: number) => {
      apply((d) => {
        if (from === to || from < 0 || from >= d.pages.length || to < 0 || to >= d.pages.length) return;
        const [page] = d.pages.splice(from, 1);
        d.pages.splice(to, 0, page);
        setPageIndexState(to);
      });
    },
    [apply],
  );

  const addText = useCallback(
    (partial?: Partial<TextObject>) => {
      apply((d) => {
        const index = clampPage(d, pageIndex);
        const page = d.pages[index];
        if (!page) return;
        const w = partial?.w ?? Math.min(300, d.pageW - d.margins.left - d.margins.right);
        const h = partial?.h ?? 80;
        const offset = (page.objects.length % 6) * 14;
        const obj = textObject({
          x: d.margins.left + offset,
          y: d.margins.top + offset,
          w,
          h,
          html: partial?.html ?? "<p>Type something</p>",
          ...partial,
        });
        page.objects.push(obj);
        setSelectionState([obj.id]);
        setEditingId(obj.id);
      });
    },
    [apply, pageIndex],
  );

  const addShape = useCallback(
    (shape: ShapeKind) => {
      apply((d) => {
        const index = clampPage(d, pageIndex);
        const page = d.pages[index];
        if (!page) return;
        const offset = (page.objects.length % 6) * 12;
        const obj = shapeObject({
          shape,
          x: d.pageW / 2 - 90 + offset,
          y: d.pageH / 2 - 60 + offset,
          w: shape === "line" ? 200 : 180,
          h: shape === "line" ? 2 : 120,
          name: shape === "line" ? "Line" : "Shape",
          fill:
            shape === "line"
              ? { type: "none", color: "#1e1b16", color2: "#1e1b16", angle: 45 }
              : { type: "solid", color: "#e6d6bd", color2: "#c2571f", angle: 45 },
          stroke:
            shape === "line"
              ? { enabled: true, color: "#2b2a26", width: 2, dash: "solid" }
              : { enabled: false, color: "#2b2a26", width: 1, dash: "solid" },
        });
        page.objects.push(obj);
        setSelectionState([obj.id]);
      });
    },
    [apply, pageIndex],
  );

  const addImage = useCallback(
    (src: string, intrinsic?: { w: number; h: number }, partial?: Partial<ImageObject>) => {
      apply((d) => {
        const index = clampPage(d, pageIndex);
        const page = d.pages[index];
        if (!page) return;
        const maxW = Math.min(d.pageW - d.margins.left - d.margins.right, 420);
        let w = partial?.w ?? maxW;
        let h = partial?.h ?? 280;
        if (!partial?.w && intrinsic?.w) {
          const ratio = intrinsic.h / intrinsic.w;
          h = Math.min(d.pageH * 0.7, w * ratio);
          if (h > d.pageH * 0.7) {
            h = d.pageH * 0.7;
            w = h / ratio;
          }
        }
        const obj = imageObject({
          src,
          w,
          h,
          x: (d.pageW - w) / 2,
          y: d.margins.top + 20,
          ...partial,
        });
        page.objects.push(obj);
        setSelectionState([obj.id]);
      });
    },
    [apply, pageIndex],
  );

  const updateObject = useCallback(
    (id: string, mutator: (obj: SceneObject) => void, opts?: { history?: boolean }) => {
      apply((d) => {
        for (const page of d.pages) {
          const obj = page.objects.find((o) => o.id === id);
          if (obj) {
            mutator(obj);
            break;
          }
        }
      }, opts);
    },
    [apply],
  );

  const updateSelected = useCallback(
    (mutator: (obj: SceneObject) => void) => {
      const ids = new Set(selection);
      if (!ids.size) return;
      apply((d) => {
        for (const page of d.pages) {
          for (const obj of page.objects) {
            if (ids.has(obj.id)) mutator(obj);
          }
        }
      });
    },
    [apply, selection],
  );

  const deleteSelection = useCallback(() => {
    if (!selection.length) return;
    const ids = new Set(selection);
    apply((d) => {
      for (const page of d.pages) page.objects = page.objects.filter((o) => !ids.has(o.id));
    });
    setSelectionState([]);
    setEditingId(null);
  }, [apply, selection]);

  const duplicateSelection = useCallback(() => {
    if (!selection.length) return;
    const ids = new Set(selection);
    const newIds: string[] = [];
    apply((d) => {
      for (const page of d.pages) {
        const copies: SceneObject[] = [];
        for (const obj of page.objects) {
          if (!ids.has(obj.id)) continue;
          const copy = JSON.parse(JSON.stringify(obj)) as SceneObject;
          copy.id = uid(obj.kind.slice(0, 2));
          copy.x += 14;
          copy.y += 14;
          copy.name = `${obj.name} copy`;
          copies.push(copy);
          newIds.push(copy.id);
        }
        page.objects.push(...copies);
      }
    });
    setSelectionState(newIds);
  }, [apply, selection]);

  const copySelection = useCallback(() => {
    const d = docRef.current;
    if (!d || !selection.length) return;
    const ids = new Set(selection);
    clipboard.current = d.pages.flatMap((p) => p.objects.filter((o) => ids.has(o.id))).map((o) => JSON.parse(JSON.stringify(o)) as SceneObject);
  }, [selection]);

  const pasteClipboard = useCallback(() => {
    if (!clipboard.current.length) return;
    const newIds: string[] = [];
    apply((d) => {
      const page = d.pages[clampPage(d, pageIndex)];
      if (!page) return;
      for (const source of clipboard.current) {
        const copy = JSON.parse(JSON.stringify(source)) as SceneObject;
        copy.id = uid(copy.kind.slice(0, 2));
        copy.x += 18;
        copy.y += 18;
        page.objects.push(copy);
        newIds.push(copy.id);
      }
    });
    setSelectionState(newIds);
  }, [apply, pageIndex]);

  const reorder = useCallback(
    (front: boolean) => {
      const ids = new Set(selection);
      if (!ids.size) return;
      apply((d) => {
        const page = d.pages[clampPage(d, pageIndex)];
        if (!page) return;
        const picked = page.objects.filter((o) => ids.has(o.id));
        const rest = page.objects.filter((o) => !ids.has(o.id));
        page.objects = front ? [...rest, ...picked] : [...picked.reverse(), ...rest];
      });
    },
    [apply, pageIndex, selection],
  );

  const stepOrder = useCallback(
    (forward: boolean) => {
      const ids = new Set(selection);
      if (!ids.size) return;
      apply((d) => {
        const page = d.pages[clampPage(d, pageIndex)];
        if (!page) return;
        if (forward) {
          for (let i = page.objects.length - 2; i >= 0; i--) {
            if (ids.has(page.objects[i].id) && !ids.has(page.objects[i + 1].id)) {
              [page.objects[i], page.objects[i + 1]] = [page.objects[i + 1], page.objects[i]];
            }
          }
        } else {
          for (let i = 1; i < page.objects.length; i++) {
            if (ids.has(page.objects[i].id) && !ids.has(page.objects[i - 1].id)) {
              [page.objects[i], page.objects[i - 1]] = [page.objects[i - 1], page.objects[i]];
            }
          }
        }
      });
    },
    [apply, pageIndex, selection],
  );

  const markSaved = useCallback(
    (opts?: { recentId?: string }) => {
      const now = Date.now();
      setDirty(false);
      setSavedAt(now);
      const current = docRef.current;
      if (!current) return;
      const nextId = opts?.recentId ?? activeRecentId.current ?? undefined;
      const prevId = activeRecentId.current;
      if (nextId && prevId && nextId !== prevId) {
        rememberRecent(current, { id: nextId, savedAt: now, replaceId: prevId });
      } else {
        rememberRecent(current, { id: nextId, savedAt: now, replaceId: null });
      }
    },
    [rememberRecent],
  );

  const clearDraft = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setHasDraft(false);
  }, []);

  // Debounced autosave.
  const docForSave = docState;
  useEffect(() => {
    if (!docForSave) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const save = () => {
      const now = Date.now();
      recordDraftSave(storeDraft(docForSave, now, activeRecentId.current), now);
      rememberRecent(docForSave, { savedAt: now, replaceId: null });
    };
    saveTimer.current = window.setTimeout(save, 700);
    // Leaving the page, such as by the StudioOS link, must not drop the last edit.
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [docForSave, rememberRecent, recordDraftSave]);

  const page = useMemo(() => {
    if (!docState) return null;
    return docState.pages[Math.max(0, Math.min(docState.pages.length - 1, pageIndex))] ?? null;
  }, [docState, pageIndex]);

  const selectedObjects = useMemo(() => {
    if (!docState) return [];
    const ids = new Set(selection);
    return docState.pages.flatMap((p) => p.objects.filter((o) => ids.has(o.id)));
  }, [docState, selection]);

  // Drop selections that no longer exist (undo, page delete).
  useEffect(() => {
    if (!docState) return;
    const existing = new Set(docState.pages.flatMap((p) => p.objects.map((o) => o.id)));
    setSelectionState((sel) => {
      const next = sel.filter((id) => existing.has(id));
      return next.length === sel.length ? sel : next;
    });
    if (pageIndex > docState.pages.length - 1) setPageIndexState(docState.pages.length - 1);
  }, [docState, pageIndex]);

  return {
    doc: docState,
    pageIndex,
    page,
    selection,
    selectedObjects,
    editingId,
    zoom,
    view,
    dirty,
    savedAt,
    saveError,
    saveErrorKind,
    hasDraft,
    recents,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    setDoc,
    apply,
    preview,
    commitFrom,
    undo,
    redo,
    setSelection,
    toggleSelect,
    selectAll,
    setPageIndex,
    setEditingId,
    setZoom,
    fitZoom,
    setView,
    addPage,
    duplicatePage,
    deletePage,
    movePage,
    addText,
    addShape,
    addImage,
    updateObject,
    updateSelected,
    deleteSelection,
    duplicateSelection,
    copySelection,
    pasteClipboard,
    bringForward: (front = false) => (front ? reorder(true) : stepOrder(true)),
    sendBackward: (back = false) => (back ? reorder(false) : stepOrder(false)),
    clearDraft,
    markSaved,
  };
}

export function selectionBounds(objects: SceneObject[]) {
  if (!objects.length) return null;
  const x1 = Math.min(...objects.map((o) => o.x));
  const y1 = Math.min(...objects.map((o) => o.y));
  const x2 = Math.max(...objects.map((o) => o.x + o.w));
  const y2 = Math.max(...objects.map((o) => o.y + o.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function objectById(doc: Doc | null, id: string): SceneObject | undefined {
  if (!doc) return undefined;
  return findObject(doc, id);
}

export function pageOf(doc: Doc | null, id: string): number {
  if (!doc) return 0;
  return pageIndexOf(doc, id);
}
