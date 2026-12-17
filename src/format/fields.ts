/**
 * Live fields in rich text. A field is stored as a plain token in the saved
 * HTML, so the value stays live when the file reopens; the editor and both
 * exports replace the token with the value for the page they draw.
 */
import { escapeHtml } from "../model/html";
import type { Doc } from "../model/types";

export type LiveField = "page" | "pages" | "date" | "title";

export const LIVE_FIELDS: { name: LiveField; token: string; label: string }[] = [
  { name: "page", token: "{{page}}", label: "Page number" },
  { name: "pages", token: "{{pages}}", label: "Page count" },
  { name: "date", token: "{{date}}", label: "Date" },
  { name: "title", token: "{{title}}", label: "Title" },
];

export interface FieldContext {
  page: number;
  pages: number;
  title: string;
  date: string;
}

export function formatFieldDate(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(now);
  } catch {
    return `${now.getDate()} ${now.getMonth() + 1} ${now.getFullYear()}`;
  }
}

export function fieldContext(doc: Pick<Doc, "title" | "pages">, pageIndex: number, now = new Date()): FieldContext {
  return {
    page: pageIndex + 1,
    pages: doc.pages.length,
    title: doc.title,
    date: formatFieldDate(now),
  };
}

export function fieldValue(name: LiveField, ctx: FieldContext): string {
  if (name === "page") return String(ctx.page);
  if (name === "pages") return String(ctx.pages);
  if (name === "title") return ctx.title;
  return ctx.date;
}

/** Replaces live field tokens with escaped values for one page. */
export function resolveFields(html: string, ctx: FieldContext): string {
  if (!html || !html.includes("{{")) return html;
  return html.replace(/\{\{\s*(page|pages|date|title)\s*\}\}/gi, (_match, raw: string) => {
    return escapeHtml(fieldValue(raw.toLowerCase() as LiveField, ctx));
  });
}

/** A copy of the document with every page's fields resolved for export. */
export function resolveDocFields(doc: Doc, now = new Date()): Doc {
  return {
    ...doc,
    pages: doc.pages.map((page, index) => {
      const ctx = fieldContext(doc, index, now);
      return {
        ...page,
        objects: page.objects.map((obj) => {
          if (obj.kind === "text") return { ...obj, html: resolveFields(obj.html, ctx) };
          if (obj.kind === "table") {
            return {
              ...obj,
              cells: obj.cells.map((cell) => ({ ...cell, html: resolveFields(cell.html, ctx) })),
            };
          }
          return obj;
        }),
      };
    }),
  };
}
