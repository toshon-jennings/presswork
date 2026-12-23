import type { Align } from "./types";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function textToHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtml(line) || "<br>"}</p>`)
    .join("");
}

const ALLOWED_TAGS = new Set([
  "P", "DIV", "BR", "SPAN", "B", "STRONG", "I", "EM", "U", "S", "SUB", "SUP",
  "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE",
]);

/** Elements whose whole subtree is dropped, not unwrapped. */
const DROP_TAGS = new Set([
  "SCRIPT", "STYLE", "IFRAME", "FRAME", "FRAMESET", "OBJECT", "EMBED", "APPLET",
  "SVG", "MATH", "TEMPLATE", "NOSCRIPT", "LINK", "META", "BASE", "FORM", "INPUT",
  "TEXTAREA", "SELECT", "OPTION", "BUTTON", "IMG", "PICTURE", "VIDEO", "AUDIO",
  "SOURCE", "TRACK", "CANVAS", "XMP", "PLAINTEXT",
]);

/** Inline styles the rich-text parser understands. Everything else is dropped. */
const ALLOWED_STYLE_PROPERTIES = new Set([
  "color", "font-family", "font-size", "font-weight", "font-style", "font-variant",
  "letter-spacing", "line-height", "text-align", "text-decoration", "text-decoration-line",
  "text-indent", "text-transform", "vertical-align",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
]);

function sanitizeStyle(el: HTMLElement): string {
  const out: string[] = [];
  const style = el.style;
  for (let i = 0; i < style.length; i++) {
    const property = style[i];
    if (!ALLOWED_STYLE_PROPERTIES.has(property)) continue;
    const value = style.getPropertyValue(property).trim();
    if (!value || value.length > 200) continue;
    if (/[;{}\\<>]|url\s*\(|expression\s*\(|javascript:|@import|var\s*\(/i.test(value)) continue;
    out.push(`${property}:${value}`);
  }
  return out.join(";");
}

function serializeNode(node: Node, out: string[], depth: number): void {
  if (depth > 64) return;
  if (node.nodeType === Node.TEXT_NODE) {
    out.push(escapeHtml(node.nodeValue ?? ""));
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP_TAGS.has(tag)) return;
  if (!ALLOWED_TAGS.has(tag)) {
    for (const child of Array.from(el.childNodes)) serializeNode(child, out, depth + 1);
    return;
  }
  if (tag === "BR") {
    out.push("<br>");
    return;
  }
  const name = tag.toLowerCase();
  const style = sanitizeStyle(el as HTMLElement);
  out.push(style ? `<${name} style="${escapeHtml(style)}">` : `<${name}>`);
  for (const child of Array.from(el.childNodes)) serializeNode(child, out, depth + 1);
  out.push(`</${name}>`);
}

/**
 * Cleans HTML copied from Microsoft Word before it reaches the sanitizer.
 * Word writes headings and bold as ordinary tags, but list items as paragraphs
 * with `mso-list` styles and ignored bullet spans. Those become real lists so
 * the editor's HTML model keeps them.
 */
export function cleanWordHtml(raw: string): string {
  if (!/urn:schemas-microsoft-com:office:word|MsoNormal|MsoListParagraph|mso-list/i.test(raw)) {
    return sanitizeRichHtml(raw);
  }
  if (typeof DOMParser === "undefined" || typeof Node === "undefined") return sanitizeRichHtml(raw);
  const parsed = new DOMParser().parseFromString(raw, "text/html");
  const body = parsed.body;
  const isListParagraph = (el: Element) => {
    const style = (el.getAttribute("style") ?? "").toLowerCase();
    const cls = (el.getAttribute("class") ?? "").toLowerCase();
    return style.includes("mso-list") || cls.includes("msolistparagraph");
  };
  const markerText = (el: Element) => {
    const ignore = el.querySelector("[style*='mso-list:Ignore'], [style*='mso-list: ignore']");
    const rawText = (ignore?.textContent ?? el.textContent ?? "").trim();
    return rawText.split(/\s/)[0] ?? "";
  };
  const stripMarker = (el: Element) => {
    const ignore = el.querySelector("[style*='mso-list:Ignore'], [style*='mso-list: ignore']");
    if (ignore) {
      ignore.remove();
      return;
    }
    const first = el.firstChild;
    if (first && first.nodeType === Node.TEXT_NODE) {
      first.nodeValue = (first.nodeValue ?? "").replace(/^[\s\u00b7\u2022\u25cf\u25cb\u25aa\-\d.)]+/, "");
    }
  };
  const inner = (el: Element) => {
    let out = "";
    for (const child of Array.from(el.childNodes)) out += nodeHtml(child);
    return out;
  };
  const blockTags = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "UL", "OL", "BLOCKQUOTE"]);
  const nodeHtml = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.nodeValue ?? "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === "STYLE" || tag === "SCRIPT" || tag === "META" || tag === "LINK") return "";
    if (!blockTags.has(tag)) return el.outerHTML;
    if (/^H[1-6]$/.test(tag)) {
      const clone = el.cloneNode(true) as HTMLElement;
      const sizes: Record<string, string> = { H1: "24pt", H2: "20pt", H3: "16pt", H4: "14pt", H5: "12pt", H6: "11pt" };
      clone.style.fontSize = sizes[tag];
      clone.style.fontWeight = "bold";
      clone.style.margin = "0";
      return clone.outerHTML;
    }
    if (tag === "DIV" || tag === "BLOCKQUOTE") {
      const hasBlock = Array.from(el.children).some((child) => blockTags.has(child.tagName.toUpperCase()));
      if (hasBlock) return inners(el, tag);
      if (tag === "BLOCKQUOTE") return `<blockquote>${inner(el)}</blockquote>`;
      return `<p>${inner(el)}</p>`;
    }
    return el.outerHTML;
  };
  const inners = (container: Element, wrapTag?: string): string => {
    let out = "";
    let list: { ordered: boolean; items: string[] } | null = null;
    const flush = () => {
      if (!list) return;
      out += `<${list.ordered ? "ol" : "ul"}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.ordered ? "ol" : "ul"}>`;
      list = null;
    };
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        const tag = el.tagName.toUpperCase();
        if ((tag === "P" || tag === "DIV") && isListParagraph(el)) {
          const marker = markerText(el);
          const ordered = /^\d+[.)]/.test(marker);
          const clone = el.cloneNode(true) as Element;
          stripMarker(clone);
          if (!list || list.ordered !== ordered) {
            flush();
            list = { ordered, items: [] };
          }
          list.items.push(inner(clone));
          continue;
        }
        flush();
        if (tag === "DIV" || tag === "BLOCKQUOTE") {
          const hasBlock = Array.from(el.children).some((child) => blockTags.has(child.tagName.toUpperCase()));
          if (hasBlock) out += inners(el, tag);
          else out += nodeHtml(el);
        } else {
          out += nodeHtml(node);
        }
      } else {
        const text = node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? "").trim() : "";
        if (text) {
          flush();
          out += escapeHtml(text);
        }
      }
    }
    flush();
    return wrapTag === "blockquote" ? `<blockquote>${out}</blockquote>` : out;
  };
  return sanitizeRichHtml(inners(body));
}

/**
 * Keeps only the formatting the editor understands and drops active content,
 * event handlers, links, images and external references. Rich text comes from
 * .pub files, .presswork files, the clipboard and local storage, so every
 * path into the DOM passes through this. Outside a browser, all markup is
 * escaped.
 */
export function sanitizeRichHtml(html: string): string {
  if (typeof html !== "string" || !html) return "";
  if (typeof DOMParser === "undefined" || typeof Node === "undefined") return escapeHtml(html);
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const out: string[] = [];
  for (const child of Array.from(parsed.body.childNodes)) serializeNode(child, out, 0);
  return out.join("");
}

export function htmlToPlain(html: string): string {
  if (typeof document === "undefined") {
    return html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/\n{3,}/g, "\n\n");
  }
  const el = document.createElement("div");
  el.innerHTML = sanitizeRichHtml(html);
  return el.innerText;
}

export interface TextRun {
  text: string;
  /** null means the run says nothing, so the frame's own setting applies. */
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean;
  color: string | null;
  family: string | null;
  size: number | null;
  /** Extra tracking in document units (1 unit = 1 on-screen px). */
  letterSpacing: number | null;
}

export interface TextParagraph {
  align: Align;
  runs: TextRun[];
  /** Inline line-height multiplier from the paragraph's own CSS, if any. */
  lineHeight: number | null;
  /** Absolute line box in document units, e.g. Publisher's "exactly" spacing. */
  lineHeightPt: number | null;
  /** Space before the paragraph in document units. */
  spaceBefore: number;
  /** Space after the paragraph in document units. */
  spaceAfter: number;
  /** First-line indent; a negative value hangs the first line (bullets). */
  firstLineIndent: number;
  leftIndent: number;
  rightIndent: number;
}

const BLOCK_TAGS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE"]);

/**
 * The document is authored in points, but the editor paints one unit as one
 * CSS pixel. Inline CSS therefore uses px for document units; Publisher files
 * (and older templates) use pt. Both map 1:1 into the model.
 */
export function cssLengthToUnits(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(-?[\d.]+)(px|pt)?$/i.exec(value.trim());
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) ? n : null;
}

function lineHeightFactor(value: string): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^-?[\d.]+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const em = /^(-?[\d.]+)em$/i.exec(trimmed);
  if (em) {
    const n = Number(em[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

interface BoxLengths {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Paragraph margins. The CSSOM expands shorthand into these longhands. */
function marginsOf(el: HTMLElement): BoxLengths {
  return {
    top: cssLengthToUnits(el.style.marginTop) ?? 0,
    right: cssLengthToUnits(el.style.marginRight) ?? 0,
    bottom: cssLengthToUnits(el.style.marginBottom) ?? 0,
    left: cssLengthToUnits(el.style.marginLeft) ?? 0,
  };
}

function lineHeightOf(el: HTMLElement): { factor: number | null; absolute: number | null } {
  const trimmed = el.style.lineHeight.trim();
  const absolute = /(px|pt)$/i.test(trimmed) ? cssLengthToUnits(trimmed) : null;
  if (absolute != null && absolute > 0) return { factor: null, absolute };
  const factor = lineHeightFactor(trimmed);
  return { factor: factor && factor > 0.2 && factor < 10 ? factor : null, absolute: null };
}

function emptyParagraph(align: Align): TextParagraph {
  return {
    align,
    runs: [],
    lineHeight: null,
    lineHeightPt: null,
    spaceBefore: 0,
    spaceAfter: 0,
    firstLineIndent: 0,
    leftIndent: 0,
    rightIndent: 0,
  };
}

function parseAlign(value: string): Align | null {
  if (value === "left" || value === "center" || value === "right" || value === "justify") {
    return value;
  }
  if (value === "start") return "left";
  if (value === "end") return "right";
  return null;
}

/**
 * Flattens the limited HTML produced by the on-canvas editor and by the
 * Publisher importer into paragraphs of styled runs. Both exporters and both
 * on-screen renderers use this so inline size, tracking, line-height and
 * paragraph spacing mean the same thing everywhere.
 */
export function parseRichText(html: string, baseAlign: Align = "left"): TextParagraph[] {
  if (typeof document === "undefined") return [emptyParagraph(baseAlign)];
  const root = document.createElement("div");
  root.innerHTML = sanitizeRichHtml(html);

  const paragraphs: TextParagraph[] = [];
  let current: TextParagraph = emptyParagraph(baseAlign);

  const startParagraph = (el: HTMLElement, align: Align) => {
    if (current.runs.length) paragraphs.push(current);
    const margins = marginsOf(el);
    const line = lineHeightOf(el);
    current = {
      ...emptyParagraph(align),
      lineHeight: line.factor,
      lineHeightPt: line.absolute,
      spaceBefore: Math.max(0, margins.top),
      spaceAfter: Math.max(0, margins.bottom),
      firstLineIndent: cssLengthToUnits(el.style.textIndent) ?? 0,
      leftIndent: Math.max(0, margins.left),
      rightIndent: Math.max(0, margins.right),
    };
  };

  const addRun = (run: TextRun) => {
    if (!run.text) return;
    const prev = current.runs[current.runs.length - 1];
    if (
      prev &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.underline === run.underline &&
      prev.color === run.color &&
      prev.family === run.family &&
      prev.size === run.size &&
      prev.letterSpacing === run.letterSpacing
    ) {
      prev.text += run.text;
    } else {
      current.runs.push({ ...run });
    }
  };

  interface Ctx {
    bold: boolean | null;
    italic: boolean | null;
    underline: boolean;
    color: string | null;
    family: string | null;
    size: number | null;
    letterSpacing: number | null;
  }

  const plain: Ctx = { bold: null, italic: null, underline: false, color: null, family: null, size: null, letterSpacing: null };

  const styleOf = (el: HTMLElement, parent: Ctx): Ctx => {
    const next: Ctx = { ...parent };
    const tag = el.tagName;
    if (tag === "B" || tag === "STRONG" || /^H[1-6]$/.test(tag)) next.bold = true;
    if (tag === "I" || tag === "EM") next.italic = true;
    if (tag === "U") next.underline = true;
    const style = el.style;
    if (style.fontWeight) {
      const weight = style.fontWeight;
      next.bold = weight === "bold" || weight === "bolder" || Number(weight) >= 600;
    }
    if (style.fontStyle) next.italic = style.fontStyle === "italic" || style.fontStyle === "oblique";
    if (style.textDecoration || style.textDecorationLine) {
      const deco = `${style.textDecoration} ${style.textDecorationLine}`;
      if (deco.includes("underline")) next.underline = true;
    }
    if (style.color) next.color = style.color;
    if (style.fontFamily) next.family = style.fontFamily.replace(/["']/g, "").split(",")[0].trim();
    const size = cssLengthToUnits(style.fontSize);
    if (size != null) next.size = size;
    const tracking = cssLengthToUnits(style.letterSpacing);
    if (tracking != null) next.letterSpacing = tracking;
    return next;
  };

  const walk = (
    node: Node,
    ctx: Ctx,
    align: Align,
    inBlock: boolean,
    list?: { ordered: boolean; index: number },
  ) => {
    if (node.nodeType === Node.TEXT_NODE) {
      addRun({
        text: node.nodeValue ?? "",
        bold: ctx.bold,
        italic: ctx.italic,
        underline: ctx.underline,
        color: ctx.color,
        family: ctx.family,
        size: ctx.size,
        letterSpacing: ctx.letterSpacing,
      });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === "BR") {
      addRun({
        text: "\n",
        bold: ctx.bold,
        italic: ctx.italic,
        underline: ctx.underline,
        color: ctx.color,
        family: ctx.family,
        size: ctx.size,
        letterSpacing: ctx.letterSpacing,
      });
      return;
    }
    const childCtx = styleOf(el, ctx);
    const childAlign = el.style.textAlign ? (parseAlign(el.style.textAlign) ?? align) : align;
    if (tag === "UL" || tag === "OL") {
      let index = 0;
      for (const child of Array.from(el.children)) {
        const childTag = (child as HTMLElement).tagName;
        if (childTag === "LI") {
          index += 1;
          walk(child, childCtx, childAlign, true, { ordered: tag === "OL", index });
        } else {
          walk(child, childCtx, childAlign, inBlock);
        }
      }
      return;
    }
    if (BLOCK_TAGS.has(tag)) {
      startParagraph(el, childAlign);
      if (tag === "LI" && list) {
        addRun({
          text: list.ordered ? `${list.index}. ` : "• ",
          bold: childCtx.bold,
          italic: childCtx.italic,
          underline: childCtx.underline,
          color: childCtx.color,
          family: childCtx.family,
          size: childCtx.size,
          letterSpacing: childCtx.letterSpacing,
        });
        current.leftIndent = Math.max(current.leftIndent, 18);
        current.firstLineIndent = -14;
      }
      for (const child of Array.from(el.childNodes)) walk(child, childCtx, childAlign, true);
      if (current.runs.length) paragraphs.push(current);
      current = emptyParagraph(baseAlign);
      return;
    }
    for (const child of Array.from(el.childNodes)) walk(child, childCtx, childAlign, inBlock);
  };

  for (const child of Array.from(root.childNodes)) {
    walk(child, plain, baseAlign, false);
  }
  if (current.runs.length) paragraphs.push(current);
  if (!paragraphs.length) {
    paragraphs.push({ ...emptyParagraph(baseAlign), runs: [{ text: "", ...plain }] });
  }
  return paragraphs;
}

/**
 * The editor paints document units as CSS px, so inline pt values must be
 * converted before they reach the DOM. This keeps imported Publisher text at
 * the same size on screen and in PDF/PNG exports.
 */
export function htmlForDisplay(html: string): string {
  return html.replace(
    /(font-size|letter-spacing|line-height|text-indent|margin(?:-(?:top|right|bottom|left))?|padding(?:-(?:top|right|bottom|left))?)(\s*:\s*)([^;"']+)/gi,
    (_match, prop: string, sep: string, value: string) =>
      `${prop}${sep}${value.replace(/(-?[\d.]+)pt\b/gi, "$1px")}`,
  );
}

/** Scales inline lengths (used when page setup resizes all content). */
export function scaleHtmlLengths(html: string, factor: number): string {
  const round = (n: number) => Math.round(n * 100) / 100;
  return html.replace(
    /(font-size|letter-spacing|line-height|text-indent|margin(?:-(?:top|right|bottom|left))?|padding(?:-(?:top|right|bottom|left))?)(\s*:\s*)([^;"']+)/gi,
    (_match, prop: string, sep: string, value: string) =>
      `${prop}${sep}${value.replace(/(-?[\d.]+)(pt|px)\b/gi, (_m: string, n: string, unit: string) => `${round(Number(n) * factor)}${unit}`)}`,
  );
}
