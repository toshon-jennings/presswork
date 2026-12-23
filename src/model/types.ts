// Core document model. All geometry and typography use PostScript points (pt),
// matching print units and the PDF exporter. 1in = 72pt.

export type Align = "left" | "center" | "right" | "justify";
export type VAlign = "top" | "middle" | "bottom";

export interface ShadowStyle {
  enabled: boolean;
  dx: number;
  dy: number;
  blur: number;
  color: string;
  opacity: number;
}

export interface StrokeStyle {
  enabled: boolean;
  color: string;
  width: number;
  dash: "solid" | "dash" | "dot" | "dashdot";
}

export interface FillStyle {
  type: "none" | "solid" | "gradient";
  color: string;
  color2: string;
  angle: number;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: Align;
  valign: VAlign;
  lineHeight: number;
  letterSpacing: number;
  columns: number;
  columnGap: number;
  padding: number;
}

export type ShapeKind =
  | "rect"
  | "roundRect"
  | "ellipse"
  | "triangle"
  | "diamond"
  | "star"
  | "hexagon"
  | "arrow"
  | "line";

export type WrapMode = "none" | "square" | "topBottom";
export type WrapSides = "both" | "left" | "right" | "largest";

export interface WrapStyle {
  mode: WrapMode;
  sides: WrapSides;
  /** Space kept clear around the object, in points. */
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_WRAP: WrapStyle = {
  mode: "none",
  sides: "both",
  top: 6,
  right: 6,
  bottom: 6,
  left: 6,
};

interface ObjectBase {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  shadow: ShadowStyle;
  /** How text in front frames flows around this object. */
  wrap: WrapStyle;
}

export interface TextObject extends ObjectBase {
  kind: "text";
  html: string;
  style: TextStyle;
  fill: FillStyle;
  stroke: StrokeStyle;
  radius: number;
  /** False stops this frame from flowing around other objects. */
  wrapAround: boolean;
  /** IDs of the objects this frame wraps around, as stored in a Publisher file. */
  wrapIds?: string[];
}

export interface ImageObject extends ObjectBase {
  kind: "image";
  src: string;
  fit: "fill" | "cover" | "contain";
  radius: number;
  stroke: StrokeStyle;
}

export interface ShapeObject extends ObjectBase {
  kind: "shape";
  shape: ShapeKind;
  fill: FillStyle;
  stroke: StrokeStyle;
  radius: number;
  label: string;
}

/** One cell of a table: a grid rectangle, its text and its own type style. */
/** One solid rule along a table cell edge, in points. */
export interface TableEdgeRule {
  color: string;
  width: number;
}

/** Rules painted on the four edges of a table cell. */
export interface TableCellBorders {
  top?: TableEdgeRule;
  right?: TableEdgeRule;
  bottom?: TableEdgeRule;
  left?: TableEdgeRule;
}

export interface TableCell {
  /** Zero-based grid row and column of the cell's top-left corner. */
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  html: string;
  style: TextStyle;
  /** Solid cell background, or absent for no fill. */
  fill?: string;
  /** Cell edge rules, or absent when the cell has none. */
  borders?: TableCellBorders;
}

/**
 * A real table: column widths, row heights and per-cell text, not text that
 * happens to line up. The cell widths and heights are the sizes stored in the
 * file; a renderer scales them to the object's frame.
 */
export interface TableObject extends ObjectBase {
  kind: "table";
  columns: number[];
  rows: number[];
  cells: TableCell[];
  fill: FillStyle;
  stroke: StrokeStyle;
  radius: number;
}

export type SceneObject = TextObject | ImageObject | ShapeObject | TableObject;

export interface Page {
  id: string;
  name: string;
  objects: SceneObject[];
  background: string;
}

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Doc {
  version: 1;
  title: string;
  pageW: number;
  pageH: number;
  margins: Margins;
  pageBackground: string;
  pages: Page[];
  guidesV: number[];
  guidesH: number[];
}

export interface PagePreset {
  id: string;
  label: string;
  w: number;
  h: number;
  group: string;
}

export const PAGE_PRESETS: PagePreset[] = [
  { id: "letter", label: "Letter", w: 612, h: 792, group: "Print" },
  { id: "legal", label: "Legal", w: 612, h: 1008, group: "Print" },
  { id: "tabloid", label: "Tabloid", w: 792, h: 1224, group: "Print" },
  { id: "a4", label: "A4", w: 595.3, h: 841.9, group: "Print" },
  { id: "a3", label: "A3", w: 841.9, h: 1190.6, group: "Print" },
  { id: "a5", label: "A5", w: 419.5, h: 595.3, group: "Print" },
  { id: "card", label: "Business card", w: 252, h: 144, group: "Social" },
  { id: "postcard", label: "Postcard", w: 432, h: 288, group: "Social" },
  { id: "banner", label: "Banner 3 × 8 ft", w: 576, h: 216, group: "Large format" },
  { id: "poster", label: "Poster 18 × 24 in", w: 1296, h: 1728, group: "Large format" },
];

import { closestFamily } from "./fonts";

export const FONT_CHOICES = [
  { name: "Inter", stack: "Inter, -apple-system, Segoe UI, sans-serif" },
  { name: "Arial", stack: "Arial, Helvetica, sans-serif" },
  { name: "Verdana", stack: "Verdana, Geneva, sans-serif" },
  { name: "Trebuchet MS", stack: "'Trebuchet MS', sans-serif" },
  { name: "Georgia", stack: "Georgia, serif" },
  { name: "Times New Roman", stack: "'Times New Roman', Times, serif" },
  { name: "Playfair Display", stack: "'Playfair Display', Georgia, serif" },
  { name: "Source Serif 4", stack: "'Source Serif 4', Georgia, serif" },
  { name: "Archivo Black", stack: "'Archivo Black', Impact, sans-serif" },
  { name: "Impact", stack: "Impact, 'Arial Black', sans-serif" },
  { name: "Comic Sans MS", stack: "'Comic Sans MS', 'Comic Sans', 'Chalkboard SE', cursive" },
  { name: "Courier New", stack: "'Courier New', Courier, monospace" },
  { name: "Space Mono", stack: "'Space Mono', 'Courier New', monospace" },
];

export const DEFAULT_SHADOW: ShadowStyle = {
  enabled: false,
  dx: 3,
  dy: 3,
  blur: 5,
  color: "#000000",
  opacity: 0.28,
};

export const NO_STROKE: StrokeStyle = {
  enabled: false,
  color: "#1e1b16",
  width: 1,
  dash: "solid",
};

export const NO_FILL: FillStyle = {
  type: "none",
  color: "#ffffff",
  color2: "#ffffff",
  angle: 45,
};

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: "Inter",
  fontSize: 12,
  color: "#1e1b16",
  bold: false,
  italic: false,
  underline: false,
  align: "left",
  valign: "top",
  lineHeight: 1.35,
  letterSpacing: 0,
  columns: 1,
  columnGap: 14,
  padding: 4,
};

export function fontStack(family: string): string {
  const choice = FONT_CHOICES.find((f) => f.name === family);
  if (choice) return choice.stack;
  // A family the app does not ship falls back to the closest one it does, not to
  // a generic, so the screen and the PDF use the same letter shapes. The
  // requested family still comes first: an installed copy is used as it is.
  const stand = closestFamily(family);
  // A family the user loaded paints from their own file, so there is no
  // stand-in to put behind it.
  if (stand.toLowerCase() === family.trim().toLowerCase()) return `'${family}', sans-serif`;
  const standStack = FONT_CHOICES.find((f) => f.name === stand)?.stack ?? `'${stand}', sans-serif`;
  return `'${family}', ${standStack}`;
}
