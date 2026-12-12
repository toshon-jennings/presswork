/**
 * Table geometry, shared by the editor, the PNG export and the PDF export.
 *
 * A table object stores the column widths and row heights from the file at the
 * table's set size. Every renderer scales that grid to the object's frame, so
 * a table drawn on screen has the same cell boxes as the one that prints.
 */
import { textObject } from "../model/doc";
import {
  DEFAULT_TEXT_STYLE,
  NO_FILL,
  NO_STROKE,
  type TableObject,
  type TextObject,
} from "../model/types";

export interface PlacedCell {
  /** Index into `obj.cells`. */
  index: number;
  /** Corner and size of the cell in page points. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A missing or damaged measure falls back to one equal share of the frame. */
function usable(values: number[]): number[] {
  const out = values.filter((value) => Number.isFinite(value) && value > 0);
  return out.length ? out : [1];
}

function starts(sizes: number[]): number[] {
  const out: number[] = [];
  let total = 0;
  for (const size of sizes) {
    out.push(total);
    total += size;
  }
  return out;
}

/** Column widths and row heights in points, scaled to the object's frame. */
export function tableGrid(obj: TableObject): { columns: number[]; rows: number[] } {
  const rawColumns = usable(obj.columns);
  const rawRows = usable(obj.rows);
  const totalW = rawColumns.reduce((a, b) => a + b, 0) || obj.w;
  const totalH = rawRows.reduce((a, b) => a + b, 0) || obj.h;
  const sx = obj.w / totalW;
  const sy = obj.h / totalH;
  return { columns: rawColumns.map((value) => value * sx), rows: rawRows.map((value) => value * sy) };
}

/** Where each cell sits inside the page, following its spans. */
export function placedCells(obj: TableObject): PlacedCell[] {
  const { columns, rows } = tableGrid(obj);
  const left = starts(columns);
  const top = starts(rows);
  return obj.cells.map((cell, index) => {
    const col = Math.max(0, Math.min(columns.length - 1, Math.floor(cell.col)));
    const row = Math.max(0, Math.min(rows.length - 1, Math.floor(cell.row)));
    const colEnd = Math.max(col, Math.min(columns.length - 1, col + Math.max(1, cell.colSpan) - 1));
    const rowEnd = Math.max(row, Math.min(rows.length - 1, row + Math.max(1, cell.rowSpan) - 1));
    return {
      index,
      x: obj.x + left[col],
      y: obj.y + top[row],
      w: left[colEnd] + columns[colEnd] - left[col],
      h: top[rowEnd] + rows[rowEnd] - top[row],
    };
  });
}

/**
 * Every cell as an ordinary text object, so the same text engine lays each one
 * out: the editor, PNG and PDF then shrink, wrap and clip a cell like a frame.
 */
export function cellObjects(obj: TableObject): TextObject[] {
  const placed = placedCells(obj);
  return obj.cells.map((cell, index) => {
    const spot = placed[index];
    return textObject({
      id: `${obj.id}:${index}`,
      name: `${obj.name} cell`,
      html: cell?.html ?? "",
      // A damaged cell without a style must not reach the renderers.
      style: { ...DEFAULT_TEXT_STYLE, ...(cell?.style ?? {}) },
      x: spot.x,
      y: spot.y,
      w: spot.w,
      h: spot.h,
      rotation: 0,
      opacity: 1,
      fill: { ...NO_FILL },
      stroke: { ...NO_STROKE },
      shadow: { dx: 0, dy: 0, blur: 0, color: "#000000", opacity: 0, enabled: false },
      radius: 0,
    });
  });
}

export function cellObject(obj: TableObject, index: number): TextObject {
  return cellObjects(obj)[index];
}
