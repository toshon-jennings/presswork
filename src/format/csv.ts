/**
 * CSV reading for template filling. Handles quoted fields, doubled quotes,
 * Windows line endings and a UTF-8 byte-order mark, which covers exports
 * from Excel, Numbers and Google Sheets.
 */
import { escapeHtml } from "../model/html";
import { uid } from "../model/doc";
import type { Doc, SceneObject, TableObject, TextObject } from "../model/types";

export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
}

export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\ufeff/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ""));
}

/** The first row names the columns; each later row gives one record. */
export function csvTable(text: string): CsvTable {
  const grid = parseCsv(text);
  if (grid.length < 2) return { headers: [], rows: [] };
  const headers = grid[0].map((name) => name.trim());
  const rows: Record<string, string>[] = [];
  for (const line of grid.slice(1)) {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (header) record[header] = (line[index] ?? "").trim();
    });
    rows.push(record);
  }
  return { headers, rows };
}

const RESERVED = new Set(["page", "pages", "date", "title"]);

function replaceTokens(html: string, row: Record<string, string>): string {
  let out = html;
  for (const [key, raw] of Object.entries(row)) {
    if (!key || RESERVED.has(key.toLowerCase())) continue;
    const value = escapeHtml(raw);
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, "gi"), () => value);
    out = out.replace(new RegExp(`<<\\s*${escaped}\\s*>>`, "gi"), () => value);
  }
  return out;
}

function mergeObject(obj: SceneObject, row: Record<string, string>): SceneObject {
  // Every row gets a fresh id and its own nested objects, so selecting or
  // editing one merged page can never touch another page.
  const copy = JSON.parse(JSON.stringify(obj)) as SceneObject;
  copy.id = uid("o");
  if (copy.kind === "text") {
    return { ...copy, html: replaceTokens(copy.html, row) } as TextObject;
  }
  if (copy.kind === "table") {
    return {
      ...copy,
      cells: copy.cells.map((cell) => ({ ...cell, html: replaceTokens(cell.html, row) })),
    } as TableObject;
  }
  return copy;
}

/**
 * Copies the template page once per spreadsheet row and fills the row's
 * values into `{{Column}}` or `<<Column>>` tokens in text boxes and tables.
 */
export function fillTemplate(doc: Doc, rows: Record<string, string>[]): Doc {
  if (!rows.length || !doc.pages.length) return doc;
  const template = doc.pages[0];
  return {
    ...doc,
    pages: rows.map((row, index) => ({
      ...template,
      id: index === 0 ? template.id : `${template.id}-merge-${index + 1}`,
      name: rows.length > 1 ? `${template.name} ${index + 1}` : template.name,
      objects: template.objects.map((obj) => mergeObject(obj, row)),
    })),
  };
}
