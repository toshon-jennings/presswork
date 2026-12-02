import type { Align } from "../model/types";

const EDITOR_SELECTOR = ".text-obj.is-editing [contenteditable='true']";

let savedRange: Range | null = null;

export function editorElement(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(EDITOR_SELECTOR);
}

function rangeInsideEditor(range: Range | null): boolean {
  const editor = editorElement();
  return Boolean(editor && range && editor.contains(range.commonAncestorContainer));
}

/** Keeps the last selection made inside the on-canvas editor. */
export function rememberSelection(): void {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (rangeInsideEditor(range)) savedRange = range.cloneRange();
}

export function clearSavedSelection(): void {
  savedRange = null;
}

/**
 * The live selection when it is in the editor, otherwise the last one the
 * editor had before a toolbar control took focus.
 */
export function selectionForEditing(): Range | null {
  const selection = window.getSelection();
  if (selection && selection.rangeCount) {
    const range = selection.getRangeAt(0);
    if (rangeInsideEditor(range)) return range;
  }
  return rangeInsideEditor(savedRange) ? savedRange : null;
}

export function focusEditor(): HTMLElement | null {
  const editor = editorElement();
  if (!editor) return null;
  editor.focus({ preventScroll: true });
  const range = selectionForEditing();
  if (range) {
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  return editor;
}

/**
 * Wraps the selected text in a span with one style property. Unlike
 * execCommand("fontSize"), this can express exact point sizes and survives a
 * focus change to the toolbar.
 */
export function applyInlineStyle(property: string, value: string): boolean {
  const range = selectionForEditing();
  if (!range || range.collapsed) return false;
  const span = document.createElement("span");
  span.style.setProperty(property, value);
  try {
    const fragment = range.extractContents();
    span.appendChild(fragment);
    range.insertNode(span);
  } catch {
    return false;
  }
  const next = document.createRange();
  next.selectNodeContents(span);
  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
    selection.addRange(next);
  }
  savedRange = next.cloneRange();
  return true;
}

function rgbToHex(value: string): string | null {
  const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value.trim());
  if (!match) return null;
  const hex = [match[1], match[2], match[3]]
    .map((n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
}

export interface SelectionFormat {
  fontFamily: string | null;
  fontSize: number | null;
  color: string | null;
  align: Align;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/**
 * Reads the formatting at the caret or selection so the ribbon reflects the
 * text under it rather than the text frame's default style.
 */
export function readSelectionFormat(): SelectionFormat | null {
  const editor = editorElement();
  const range = selectionForEditing();
  if (!editor || !range) return null;
  let node: Node | null = range.startContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentNode;
  if (!(node instanceof HTMLElement) || !editor.contains(node)) return null;
  const style = getComputedStyle(node);

  let bold = false;
  let italic = false;
  let underline = false;
  try {
    bold = document.queryCommandState("bold");
    italic = document.queryCommandState("italic");
    underline = document.queryCommandState("underline");
  } catch {
    // queryCommandState can throw outside an editing host.
  }
  const weight = Number(style.fontWeight);
  if (Number.isFinite(weight) && weight >= 600) bold = true;
  if (style.fontStyle === "italic" || style.fontStyle === "oblique") italic = true;
  if (`${style.textDecorationLine} ${style.textDecoration}`.includes("underline")) underline = true;

  const family = style.fontFamily.replace(/["']/g, "").split(",")[0]?.trim() || null;
  const px = Number.parseFloat(style.fontSize);
  const align = (style.textAlign === "start" ? "left" : style.textAlign === "end" ? "right" : style.textAlign) as Align;

  return {
    fontFamily: family,
    fontSize: Number.isFinite(px) ? Math.round(px * 10) / 10 : null,
    color: rgbToHex(style.color) ?? (style.color.startsWith("#") ? style.color : null),
    align: ["left", "center", "right", "justify"].includes(align) ? align : "left",
    bold,
    italic,
    underline,
  };
}
