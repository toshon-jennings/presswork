import { DEFAULT_TEXT_STYLE } from "../model/types";
import type { Doc } from "../model/types";

export const PROJECT_EXTENSION = "presswork";
const MAGIC = "presswork.publication";
const VERSION = 1;

export interface ProjectFile {
  magic: string;
  version: number;
  app: string;
  savedAt: string;
  doc: Doc;
}

export function serializeProject(doc: Doc): string {
  const file: ProjectFile = {
    magic: MAGIC,
    version: VERSION,
    app: "Presswork",
    savedAt: new Date().toISOString(),
    doc,
  };
  return JSON.stringify(file);
}

export function parseProject(text: string): Doc {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file is not a Presswork publication.");
  }
  const file = data as Partial<ProjectFile>;
  if (!file || file.magic !== MAGIC || !file.doc) {
    throw new Error("That file is not a Presswork publication.");
  }
  const doc = file.doc;
  if (!Array.isArray(doc.pages) || !doc.pages.length || !Number.isFinite(doc.pageW) || !Number.isFinite(doc.pageH)) {
    throw new Error("The publication file is damaged or incomplete.");
  }
  return normalizeDoc(doc);
}

export function normalizeDoc(doc: Doc): Doc {
  const pageW = clamp(doc.pageW, 72, 20000, 612);
  const pageH = clamp(doc.pageH, 72, 20000, 792);
  return {
    version: 1,
    title: typeof doc.title === "string" && doc.title.trim() ? doc.title : "Untitled publication",
    pageW,
    pageH,
    margins: {
      top: clamp(doc.margins?.top ?? 54, 0, pageH, 54),
      right: clamp(doc.margins?.right ?? 54, 0, pageW, 54),
      bottom: clamp(doc.margins?.bottom ?? 54, 0, pageH, 54),
      left: clamp(doc.margins?.left ?? 54, 0, pageW, 54),
    },
    pageBackground: doc.pageBackground || "#ffffff",
    pages: doc.pages.map((page, index) => ({
      id: page.id || `p_${index}_${Date.now().toString(36)}`,
      name: page.name || `Page ${index + 1}`,
      background: page.background || "",
      objects: Array.isArray(page.objects) ? page.objects.filter(isObject).map(normalizeObject) : [],
    })),
    guidesV: Array.isArray(doc.guidesV) ? doc.guidesV.filter((n) => Number.isFinite(n)) : [],
    guidesH: Array.isArray(doc.guidesH) ? doc.guidesH.filter((n) => Number.isFinite(n)) : [],
  };
}

function isObject(value: unknown): boolean {
  const v = value as { id?: unknown; kind?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown };
  return Boolean(v && typeof v.id === "string" && ["text", "image", "shape", "table"].includes(String(v.kind)) && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.w) && Number.isFinite(v.h));
}

function normalizeObject(value: unknown): Doc["pages"][number]["objects"][number] {
  const obj = value as Doc["pages"][number]["objects"][number];
  // A straight line may legitimately be zero-height (horizontal) or
  // zero-width (vertical); clamping it to 1 would change the file on reopen.
  const isLine = obj.kind === "shape" && obj.shape === "line";
  const minSide = isLine ? 0 : 1;
  const normalized = {
    ...obj,
    w: Math.max(minSide, obj.w),
    h: Math.max(minSide, obj.h),
    rotation: Number.isFinite(obj.rotation) ? obj.rotation : 0,
    opacity: Number.isFinite(obj.opacity) ? Math.max(0, Math.min(1, obj.opacity)) : 1,
    locked: Boolean(obj.locked),
  } as Doc["pages"][number]["objects"][number];
  if (normalized.kind === "table") normalizeTable(normalized);
  return normalized;
}

/**
 * A table with no grid or no cells would break every renderer, so a damaged
 * one comes back as the smallest valid table instead of throwing.
 */
function normalizeTable(table: Extract<Doc["pages"][number]["objects"][number], { kind: "table" }>): void {
  const columns = Array.isArray(table.columns)
    ? table.columns.filter((value) => Number.isFinite(value) && value > 0)
    : [];
  const rows = Array.isArray(table.rows)
    ? table.rows.filter((value) => Number.isFinite(value) && value > 0)
    : [];
  table.columns = columns.length ? columns : [table.w];
  table.rows = rows.length ? rows : [table.h];
  const cells = Array.isArray(table.cells) ? table.cells : [];
  table.cells = cells
    .filter((cell) => cell && typeof cell.html === "string")
    .map((cell) => ({
      ...cell,
      row: Number.isFinite(cell.row) ? Math.max(0, cell.row) : 0,
      col: Number.isFinite(cell.col) ? Math.max(0, cell.col) : 0,
      rowSpan: Math.max(1, cell.rowSpan || 1),
      colSpan: Math.max(1, cell.colSpan || 1),
      style: { ...DEFAULT_TEXT_STYLE, ...(cell.style ?? {}) },
    }));
  if (!table.cells.length) {
    table.cells = [
      {
        row: 0,
        col: 0,
        rowSpan: 1,
        colSpan: 1,
        html: "",
        style: { ...DEFAULT_TEXT_STYLE },
      },
    ];
  }
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}
