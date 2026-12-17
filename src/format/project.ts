import {
  DEFAULT_SHADOW,
  DEFAULT_TEXT_STYLE,
  NO_FILL,
  NO_STROKE,
} from "../model/types";
import type {
  Align,
  Doc,
  FillStyle,
  ImageObject,
  Page,
  SceneObject,
  ShadowStyle,
  WrapSides,
  WrapStyle,
  ShapeKind,
  StrokeStyle,
  TableCell,
  TableCellBorders,
  TableObject,
  TextObject,
  TextStyle,
  VAlign,
} from "../model/types";
import { sanitizeRichHtml } from "../model/html";
import { safeColor } from "../model/render";
import { safeImageSrc } from "../lib/files";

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

type Source = Record<string, unknown>;

const ALIGNS: readonly Align[] = ["left", "center", "right", "justify"];
const VALIGNS: readonly VAlign[] = ["top", "middle", "bottom"];
const SHAPE_KINDS: readonly ShapeKind[] = [
  "rect",
  "roundRect",
  "ellipse",
  "triangle",
  "diamond",
  "star",
  "hexagon",
  "arrow",
  "line",
];
const DASHES: readonly StrokeStyle["dash"][] = ["solid", "dash", "dot", "dashdot"];
const FITS: readonly ImageObject["fit"][] = ["fill", "cover", "contain"];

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
  if (!isRecord(data)) {
    throw new Error("That file is not a Presswork publication.");
  }
  if (data.magic !== MAGIC || !data.doc) {
    throw new Error("That file is not a Presswork publication.");
  }
  const doc = data.doc as Doc;
  if (!isRecord(doc) || !Array.isArray(doc.pages) || !doc.pages.length || !Number.isFinite(doc.pageW) || !Number.isFinite(doc.pageH)) {
    throw new Error("The publication file is damaged or incomplete.");
  }
  const normalized = normalizeDoc(doc);
  if (!normalized.pages.length) {
    throw new Error("The publication file is damaged or incomplete.");
  }
  return normalized;
}

export function normalizeDoc(doc: Doc): Doc {
  const source: Source = isRecord(doc) ? doc : {};
  const pageW = clamp(numberOr(source.pageW, 612), 72, 20000, 612);
  const pageH = clamp(numberOr(source.pageH, 792), 72, 20000, 792);
  const margins: Source = isRecord(source.margins) ? source.margins : {};
  const rawPages = Array.isArray(source.pages) ? source.pages : [];
  const pages: Page[] = rawPages.filter(isRecord).map((page, index) => {
    const objects: SceneObject[] = [];
    if (Array.isArray(page.objects)) {
      for (const raw of page.objects) {
        const obj = normalizeObject(raw);
        if (obj) objects.push(obj);
      }
    }
    return {
      id: typeof page.id === "string" && page.id ? page.id : `p_${index}_${Date.now().toString(36)}`,
      name: typeof page.name === "string" && page.name ? page.name : `Page ${index + 1}`,
      background: typeof page.background === "string" ? safeColor(page.background, "") : "",
      objects,
    };
  });
  return {
    version: 1,
    title: typeof source.title === "string" && source.title.trim() ? source.title : "Untitled publication",
    pageW,
    pageH,
    margins: {
      top: clamp(numberOr(margins.top, 54), 0, pageH, 54),
      right: clamp(numberOr(margins.right, 54), 0, pageW, 54),
      bottom: clamp(numberOr(margins.bottom, 54), 0, pageH, 54),
      left: clamp(numberOr(margins.left, 54), 0, pageW, 54),
    },
    pageBackground: safeColor(source.pageBackground, "#ffffff"),
    pages,
    guidesV: Array.isArray(source.guidesV)
      ? source.guidesV.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
      : [],
    guidesH: Array.isArray(source.guidesH)
      ? source.guidesH.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
      : [],
  };
}

function isRecord(value: unknown): value is Source {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeObject(value: unknown): SceneObject | null {
  if (!isRecord(value)) return null;
  const kind = value.kind;
  if (typeof value.id !== "string") return null;
  if (kind !== "text" && kind !== "image" && kind !== "shape" && kind !== "table") return null;
  if (![value.x, value.y, value.w, value.h].every((n) => typeof n === "number" && Number.isFinite(n))) {
    return null;
  }

  // A straight line may legitimately be zero-height (horizontal) or
  // zero-width (vertical); clamping it to 1 would change the file on reopen.
  const isLine = kind === "shape" && value.shape === "line";
  const minSide = isLine ? 0 : 1;
  const common = {
    id: value.id,
    name: typeof value.name === "string" && value.name ? value.name : defaultName(kind),
    x: clamp(numberOr(value.x, 0), -1_000_000, 1_000_000, 0),
    y: clamp(numberOr(value.y, 0), -1_000_000, 1_000_000, 0),
    w: clamp(numberOr(value.w, minSide), minSide, 1_000_000, minSide),
    h: clamp(numberOr(value.h, minSide), minSide, 1_000_000, minSide),
    rotation: clamp(numberOr(value.rotation, 0), -36000, 36000, 0),
    opacity: clamp(numberOr(value.opacity, 1), 0, 1, 1),
    locked: Boolean(value.locked),
    shadow: normalizeShadow(value.shadow),
    wrap: normalizeWrap(value.wrap),
  };

  if (kind === "text") {
    const object: TextObject = {
      ...common,
      kind: "text",
      html: sanitizeRichHtml(typeof value.html === "string" ? value.html : ""),
      style: normalizeTextStyle(value.style),
      fill: normalizeFill(value.fill, NO_FILL),
      stroke: normalizeStroke(value.stroke, NO_STROKE),
      radius: clamp(numberOr(value.radius, 0), 0, 4000, 0),
      wrapAround: value.wrapAround !== false,
    };
    if (Array.isArray(value.wrapIds)) {
      const ids = value.wrapIds.filter((id): id is string => typeof id === "string" && id.length <= 120).slice(0, 400);
      object.wrapIds = [...new Set(ids)];
    }
    return object;
  }

  if (kind === "image") {
    const src = safeImageSrc(value.src);
    if (!src) return null;
    const object: ImageObject = {
      ...common,
      kind: "image",
      src,
      fit: FITS.includes(value.fit as ImageObject["fit"]) ? (value.fit as ImageObject["fit"]) : "cover",
      radius: clamp(numberOr(value.radius, 0), 0, 4000, 0),
      stroke: normalizeStroke(value.stroke, NO_STROKE),
    };
    return object;
  }

  if (kind === "table") {
    const table: TableObject = {
      ...common,
      kind: "table",
      columns: Array.isArray(value.columns) ? (value.columns as number[]) : [],
      rows: Array.isArray(value.rows) ? (value.rows as number[]) : [],
      cells: Array.isArray(value.cells) ? (value.cells as TableCell[]) : [],
      fill: normalizeFill(value.fill, NO_FILL),
      stroke: normalizeStroke(value.stroke, NO_STROKE),
      radius: clamp(numberOr(value.radius, 0), 0, 4000, 0),
    };
    normalizeTable(table);
    return table;
  }

  const shape: ShapeKind = SHAPE_KINDS.includes(value.shape as ShapeKind)
    ? (value.shape as ShapeKind)
    : "rect";
  return {
    ...common,
    kind: "shape",
    shape,
    fill: normalizeFill(value.fill, { type: "solid", color: "#e8dfd0", color2: "#c2571f", angle: 45 }),
    stroke: normalizeStroke(value.stroke, NO_STROKE),
    radius: clamp(numberOr(value.radius, 12), 0, 4000, 12),
    label: typeof value.label === "string" ? value.label : "",
  };
}

function defaultName(kind: "text" | "image" | "shape" | "table"): string {
  if (kind === "text") return "Text Box";
  if (kind === "image") return "Picture";
  if (kind === "table") return "Table";
  return "Shape";
}

function normalizeFill(value: unknown, fallback: FillStyle): FillStyle {
  if (!isRecord(value)) return { ...fallback };
  const type = value.type === "none" || value.type === "solid" || value.type === "gradient" ? value.type : fallback.type;
  return {
    type,
    color: safeColor(value.color, fallback.color),
    color2: safeColor(value.color2, fallback.color2),
    angle: clamp(numberOr(value.angle, fallback.angle), -36000, 36000, fallback.angle),
  };
}

function normalizeStroke(value: unknown, fallback: StrokeStyle): StrokeStyle {
  if (!isRecord(value)) return { ...fallback };
  return {
    enabled: Boolean(value.enabled),
    color: safeColor(value.color, fallback.color),
    width: clamp(numberOr(value.width, fallback.width), 0, 1000, fallback.width),
    dash: DASHES.includes(value.dash as StrokeStyle["dash"])
      ? (value.dash as StrokeStyle["dash"])
      : fallback.dash,
  };
}

function normalizeWrap(value: unknown): WrapStyle {
  if (!isRecord(value)) return { mode: "none", sides: "both", top: 6, right: 6, bottom: 6, left: 6 };
  const sides: WrapSides[] = ["both", "left", "right", "largest"];
  return {
    mode: value.mode === "square" || value.mode === "topBottom" ? value.mode : "none",
    sides: sides.includes(value.sides as WrapSides) ? (value.sides as WrapSides) : "both",
    top: clamp(numberOr(value.top, 6), 0, 1000, 6),
    right: clamp(numberOr(value.right, 6), 0, 1000, 6),
    bottom: clamp(numberOr(value.bottom, 6), 0, 1000, 6),
    left: clamp(numberOr(value.left, 6), 0, 1000, 6),
  };
}

function normalizeShadow(value: unknown): ShadowStyle {
  if (!isRecord(value)) return { ...DEFAULT_SHADOW };
  return {
    enabled: Boolean(value.enabled),
    dx: clamp(numberOr(value.dx, DEFAULT_SHADOW.dx), -1000, 1000, DEFAULT_SHADOW.dx),
    dy: clamp(numberOr(value.dy, DEFAULT_SHADOW.dy), -1000, 1000, DEFAULT_SHADOW.dy),
    blur: clamp(numberOr(value.blur, DEFAULT_SHADOW.blur), 0, 1000, DEFAULT_SHADOW.blur),
    color: safeColor(value.color, "#000000"),
    opacity: clamp(numberOr(value.opacity, DEFAULT_SHADOW.opacity), 0, 1, DEFAULT_SHADOW.opacity),
  };
}

function safeFontFamily(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_TEXT_STYLE.fontFamily;
  const cleaned = value.replace(/[\u0000-\u001f\u007f"'\\<>;{},]/g, "").trim().slice(0, 120);
  return cleaned || DEFAULT_TEXT_STYLE.fontFamily;
}

function normalizeTextStyle(value: unknown): TextStyle {
  const source: Source = isRecord(value) ? value : {};
  return {
    fontFamily: safeFontFamily(source.fontFamily),
    fontSize: clamp(numberOr(source.fontSize, DEFAULT_TEXT_STYLE.fontSize), 4, 1000, DEFAULT_TEXT_STYLE.fontSize),
    color: safeColor(source.color, DEFAULT_TEXT_STYLE.color),
    bold: Boolean(source.bold),
    italic: Boolean(source.italic),
    underline: Boolean(source.underline),
    align: ALIGNS.includes(source.align as Align) ? (source.align as Align) : DEFAULT_TEXT_STYLE.align,
    valign: VALIGNS.includes(source.valign as VAlign) ? (source.valign as VAlign) : DEFAULT_TEXT_STYLE.valign,
    lineHeight: clamp(numberOr(source.lineHeight, DEFAULT_TEXT_STYLE.lineHeight), 0.1, 10, DEFAULT_TEXT_STYLE.lineHeight),
    letterSpacing: clamp(numberOr(source.letterSpacing, DEFAULT_TEXT_STYLE.letterSpacing), -1000, 1000, DEFAULT_TEXT_STYLE.letterSpacing),
    columns: Math.round(clamp(numberOr(source.columns, DEFAULT_TEXT_STYLE.columns), 1, 20, DEFAULT_TEXT_STYLE.columns)),
    columnGap: clamp(numberOr(source.columnGap, DEFAULT_TEXT_STYLE.columnGap), 0, 1000, DEFAULT_TEXT_STYLE.columnGap),
    padding: clamp(numberOr(source.padding, DEFAULT_TEXT_STYLE.padding), 0, 1000, DEFAULT_TEXT_STYLE.padding),
  };
}

/**
 * A table with no grid or no cells would break every renderer, so a damaged
 * one comes back as the smallest valid table instead of throwing.
 */
function normalizeTable(table: TableObject): void {
  const columns = Array.isArray(table.columns)
    ? table.columns.filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0).slice(0, 512)
    : [];
  const rows = Array.isArray(table.rows)
    ? table.rows.filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0).slice(0, 4096)
    : [];
  table.columns = columns.length ? columns : [table.w];
  table.rows = rows.length ? rows : [table.h];
  const rawCells = Array.isArray(table.cells) ? table.cells : [];
  const cells: TableCell[] = [];
  for (const cell of rawCells) {
    if (cells.length >= 20000) break;
    if (!isRecord(cell) || typeof cell.html !== "string") continue;
    const next: TableCell = {
      row: clamp(numberOr(cell.row, 0), 0, 4096, 0),
      col: clamp(numberOr(cell.col, 0), 0, 512, 0),
      rowSpan: clamp(numberOr(cell.rowSpan, 1), 1, 4096, 1),
      colSpan: clamp(numberOr(cell.colSpan, 1), 1, 512, 1),
      html: sanitizeRichHtml(cell.html),
      style: normalizeTextStyle(cell.style),
    };
    if (typeof cell.fill === "string" && cell.fill) next.fill = safeColor(cell.fill, "");
    const borders = normalizeCellBorders(cell.borders);
    if (borders) next.borders = borders;
    cells.push(next);
  }
  table.cells = cells.length
    ? cells
    : [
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

function normalizeCellBorders(value: unknown): TableCellBorders | null {
  if (!isRecord(value)) return null;
  const out: TableCellBorders = {};
  for (const edge of ["top", "right", "bottom", "left"] as const) {
    const rule = value[edge];
    if (!isRecord(rule)) continue;
    const rawWidth = numberOr(rule.width, 0);
    if (!Number.isFinite(rawWidth) || rawWidth <= 0) continue;
    const color = safeColor(rule.color, "");
    if (!color) continue;
    out[edge] = { color, width: clamp(rawWidth, 0.25, 24, 1) };
  }
  return Object.keys(out).length ? out : null;
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}
