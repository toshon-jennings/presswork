/**
 * Microsoft Publisher (.pub) importer.
 *
 * Reads the OLE2 container, then the Contents (page/shape structure), Quill
 * (text + character formatting) and Escher (geometry, fills, pictures) streams,
 * and rebuilds them as editable Presswork objects.
 *
 * Publisher's layout format was never published. Text, pictures, page size,
 * fills and approximate geometry are recovered; master pages, WordArt and
 * table structure are simplified. See the import report for what was skipped.
 */

import { bytesToBase64, readCfb, u32 } from "../cfb";
import { createDoc, createPage, imageObject, shapeObject, solid, stroke, textObject } from "../../model/doc";
import type { Doc, TextObject } from "../../model/types";
import { escapeHtml, parseRichText } from "../../model/html";
import { layoutText, metricsContext, objectTextMetrics, setCanvasLetterSpacing } from "../textRender";
import {
  DEFAULT_SHADOW,
  DEFAULT_TEXT_STYLE,
  NO_FILL,
  NO_STROKE,
  type Align,
  type FillStyle,
  type SceneObject,
  type ShapeKind,
  type TextStyle,
  type VAlign,
} from "../../model/types";
import { parseContents, type ContentsResult, type ShapeInfo } from "./contents";
import { parseQuill, type CharStyle, type ParaStyle, type QuillResult, type Story } from "./quill";
import {
  parseEscherDelayStm,
  parseEscherStm,
  rgbToHex,
  resolveColor,
  type EscherElement,
  type EscherImage,
  type EscherResult,
  type EscherShape,
} from "./escher";

const EMU_PER_POINT = 12700;
/**
 * Publisher's "single" spacing. The editor's 1.35 default adds leading the
 * source file never asked for, which clips tightly filled text frames.
 */
const PUBLISHER_SINGLE_LINE_HEIGHT = 1.2;

export class PubImportError extends Error {}

/** One known difference, located on a page and frame when the importer can. */
export interface PubIssue {
  /** 1-based page number; null for a whole-document note. */
  page: number | null;
  /** Human-readable frame position, or "" for a document-wide note. */
  where: string;
  detail: string;
}

export interface PubPageReport {
  page: number;
  textFrames: number;
  pictures: number;
  placeholders: number;
}

export interface PubFontInfo {
  name: string;
  available: boolean;
}

export interface PubImportReport {
  fileName: string;
  version: string;
  pageCount: number;
  textBoxes: number;
  shapes: number;
  images: number;
  fonts: PubFontInfo[];
  tables: number;
  warnings: string[];
  pages: PubPageReport[];
  issues: PubIssue[];
  placeholders: number;
}

export interface PubImportResult {
  doc: Doc;
  report: PubImportReport;
}

export interface PubModel {
  contents: ContentsResult;
  quill: QuillResult;
  escher: EscherResult;
  images: EscherImage[];
  version: string;
}

export function parsePubModel(bytes: Uint8Array): PubModel {
  const cfb = readCfb(bytes);
  const contentsBytes = cfb.get("Contents");
  if (!contentsBytes || contentsBytes.length < 0x20) {
    throw new PubImportError(
      "This doesn't look like a Publisher file: the compound document has no Contents stream.",
    );
  }
  const magic = u32(contentsBytes, 0);
  let version = "Microsoft Publisher";
  if (magic === 0x0022ace8) version = "Publisher 98–2000";
  else if (magic === 0x002cace8) version = "Publisher 2002–2019";
  else if (magic === 0x002cace7) version = "Publisher 1.0";

  const quillBytes = cfb.get("Quill/QuillSub/CONTENTS") ?? findByName(cfb.streams, /quill.*contents$/i);
  const escherBytes = cfb.get("Escher/EscherStm") ?? findByName(cfb.streams, /escherstm$/i);
  const delayBytes = cfb.get("Escher/EscherDelayStm") ?? findByName(cfb.streams, /escherdelaystm$/i);

  const contents = parseContents(contentsBytes);
  const quill = quillBytes ? parseQuill(quillBytes) : emptyQuill();
  const escher = escherBytes ? parseEscherStm(escherBytes) : { shapes: new Map(), topLevel: [], delayIndices: [] };
  const images = delayBytes ? parseEscherDelayStm(delayBytes) : [];

  return { contents, quill, escher, images, version };
}

function findByName(streams: { name: string; data: Uint8Array }[], pattern: RegExp): Uint8Array | null {
  const found = streams.find((s) => pattern.test(s.name));
  return found ? found.data : null;
}

function emptyQuill(): QuillResult {
  return {
    texts: new Map(),
    fonts: [],
    textColors: [],
    defaultCharStyles: [],
    defaultParaStyles: [],
  };
}

export function importPub(bytes: Uint8Array, fileName: string): PubImportResult {
  const model = parsePubModel(bytes);
  return buildDocument(model, fileName);
}

export function buildDocument(model: PubModel, fileName: string): PubImportResult {
  const { contents, quill, escher, images, version } = model;
  const pageW = clampPage((contents.widthEmu || 7772400) / EMU_PER_POINT, 612);
  const pageH = clampPage((contents.heightEmu || 10058400) / EMU_PER_POINT, 792);

  const doc = createDoc({
    title: stripExtension(fileName),
    pageW,
    pageH,
    pageBackground: "#ffffff",
    pages: [],
    margins: {
      top: Math.round(pageH * 0.07),
      bottom: Math.round(pageH * 0.07),
      left: Math.round(pageW * 0.075),
      right: Math.round(pageW * 0.075),
    },
  });

  const palette = contents.paletteColors;
  const order = new Map<number, number>();
  const childrenOf = new Map<number, EscherElement[]>();
  const walk = (nodes: EscherElement[]) => {
    for (const node of nodes) {
      if (node.seqNum != null) order.set(node.seqNum, node.order);
      if (node.isGroup) {
        if (node.seqNum != null) childrenOf.set(node.seqNum, node.children);
        walk(node.children);
      }
    }
  };
  walk(escher.topLevel);

  let pageSeqNums = contents.pageList.filter((seq) => {
    const page = contents.pages.get(seq);
    return page && !page.isDummy && !page.isMaster;
  });
  const seenPages = new Set<number>();
  pageSeqNums = pageSeqNums.filter((seq) => (seenPages.has(seq) ? false : (seenPages.add(seq), true)));
  if (!pageSeqNums.length) {
    pageSeqNums = [...contents.pages.values()]
      .filter((p) => !p.isDummy && !p.isMaster)
      .sort((a, b) => a.seqNum - b.seqNum)
      .map((p) => p.seqNum);
  }
  if (!pageSeqNums.length) pageSeqNums = [0];

  let textBoxes = 0;
  let shapeCount = 0;
  let imageCount = 0;
  let placeholderCount = 0;
  let tables = 0;
  const fonts = new Set<string>();
  const issues: PubIssue[] = [];
  const pages: PubPageReport[] = [];

  pageSeqNums.forEach((seqNum, index) => {
    const info = contents.pages.get(seqNum);
    const page = createPage(`Page ${index + 1}`);
    page.background = "";
    const consumed = new Set<number>();
    const pageNo = index + 1;
    const pageReport: PubPageReport = {
      page: pageNo,
      textFrames: 0,
      pictures: 0,
      placeholders: 0,
    };
    pages.push(pageReport);

    // Page background shape becomes the page colour.
    const bgSeq = info?.bgShapeSeqNum ?? null;
    if (bgSeq != null) {
      const bg = escher.shapes.get(bgSeq);
      if (bg?.fill?.kind === "solid" && bg.fill.colorRef !== undefined) {
        page.background = rgbToHex(resolveColor(bg.fill.colorRef, palette));
        const bgInfo = contents.shapeInfos.get(bgSeq);
        if (!bgInfo?.textId) consumed.add(bgSeq);
      }
    }

    const topSeqs = info?.shapeSeqNums ?? [];
    const ordered = [...topSeqs].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9));
    const list: number[] = [];
    const collect = (seq: number) => {
      list.push(seq);
      const kids = childrenOf.get(seq);
      if (kids) for (const kid of kids) if (kid.seqNum != null) collect(kid.seqNum);
    };
    for (const seq of ordered) collect(seq);
    if (!list.length) for (const seq of escher.shapes.keys()) list.push(seq);

    for (let listIndex = 0; listIndex < list.length; listIndex++) {
      const seq = list[listIndex];
      if (consumed.has(seq)) continue;
      if (page.objects.length > 1500) {
        const remaining = list.length - listIndex;
        issues.push({
          page: pageNo,
          where: "",
          detail: `Page limit reached: ${remaining} further object${remaining === 1 ? "" : "s"} not imported (1,500 per page).`,
        });
        break;
      }
      const shapeInfo = contents.shapeInfos.get(seq);
      const esc = escher.shapes.get(seq);
      if (!esc && !shapeInfo) continue;

      const story = shapeInfo?.textId != null ? quill.texts.get(shapeInfo.textId) : undefined;
      const storyHtml = story ? storyToHtml(story, quill, palette, fonts) : "";

      const rect = geometry(esc, shapeInfo, pageW, pageH);
      if (!rect) continue;
      const { x, y, w, h } = rect;
      if (w < 1 || h < 1) continue;

      if (shapeInfo?.isTable) {
        tables += 1;
        issues.push({
          page: pageNo,
          where: frameLocation(x, y, w, h),
          detail: "Table flattened to text; cell borders, padding and column widths were lost.",
        });
      }

      const fill = esc?.fill ? fillToStyle(esc.fill, palette, images) : null;
      const line = esc?.line
        ? {
            enabled: esc.line.widthEmu > 0,
            color: rgbToHex(resolveColor(esc.line.colorRef, palette)),
            width: Math.max(0.25, esc.line.widthEmu / EMU_PER_POINT),
            dash: "solid" as const,
          }
        : { ...NO_STROKE };

      const shadow = esc?.shadow
        ? {
            enabled: true,
            dx: esc.shadow.offsetXEmu / EMU_PER_POINT,
            dy: esc.shadow.offsetYEmu / EMU_PER_POINT,
            blur: 4,
            color: rgbToHex(resolveColor(esc.shadow.colorRef, palette)),
            opacity: Math.max(0.05, Math.min(1, esc.shadow.opacity || 0.35)),
          }
        : { ...DEFAULT_SHADOW };

      const rotation = esc?.rotation ?? 0;

      const image = esc?.imgIndex != null ? images[esc.imgIndex - 1] : undefined;
      const imageSource = image ? imageToDataUrl(image) : null;

      if (storyHtml.trim() && storyHtml.replace(/<[^>]+>/g, "").trim()) {
        textBoxes += 1;
        pageReport.textFrames += 1;
        const text = buildTextObject({
          shapeInfo,
          esc,
          story,
          html: storyHtml,
          x,
          y,
          w,
          h,
          rotation,
          fill,
          line,
          shadow,
          quill,
          palette,
          fonts,
        });
        page.objects.push(text);
        const overflow = textOverflow(text);
        if (overflow) {
          issues.push({
            page: pageNo,
            where: frameLocation(x, y, w, h),
            detail: `Text needs ${Math.ceil(overflow.needed)} pt of height; the frame holds ${Math.floor(overflow.available)} pt, so the rest is clipped.`,
          });
        }
        continue;
      }

      if (esc?.imgIndex != null) {
        if (imageSource) {
          imageCount += 1;
          pageReport.pictures += 1;
          page.objects.push(
            imageObject({
              src: imageSource,
              x,
              y,
              w,
              h,
              rotation,
              opacity: 1,
              name: "Publisher picture",
              fit: "cover",
              shadow,
              stroke: line,
            }),
          );
          continue;
        }

        const type = (image?.type ?? "unknown").toUpperCase();
        placeholderCount += 1;
        pageReport.placeholders += 1;
        page.objects.push(picturePlaceholder({ type, x, y, w, h, rotation }));
        issues.push({
          page: pageNo,
          where: frameLocation(x, y, w, h),
          detail: `${type} picture not drawn (browsers cannot render this format); a labelled placeholder was put in its frame.`,
        });
        continue;
      }

      if (fill || line.enabled) {
        shapeCount += 1;
        page.objects.push(
          shapeObject({
            shape: shapeKind(esc?.shapeType ?? 1, w, h),
            x,
            y,
            w,
            h,
            rotation,
            name: "Publisher shape",
            fill: fill ?? { ...NO_FILL },
            stroke: line,
            shadow,
            radius: Math.min(w, h) * 0.12,
          }),
        );
      }
    }

    if (!page.objects.length && !page.background) {
      page.background = doc.pageBackground;
    }
    doc.pages.push(page);
  });

  // Master pages are recorded but not merged; note it for the report.
  const masterPages = [...contents.pages.values()].filter((p) => p.isMaster && !p.isDummy).length;

  const warnings: string[] = [];
  if (!textBoxes && !imageCount && !shapeCount) {
    warnings.push(
      "No drawable objects were found. The file may use only unsupported features, or be damaged.",
    );
  }
  warnings.push(
    "Publisher's layout format is proprietary: positions, text and pictures are recovered, but WordArt, wrapped text and complex shapes may be approximate.",
  );

  if (masterPages) {
    issues.unshift({
      page: null,
      where: "",
      detail: `${masterPages} master page${masterPages === 1 ? "" : "s"} detected; page numbers, rules and headers are not merged into the pages.`,
    });
  }
  issues.unshift({
    page: null,
    where: "",
    detail: "Page margins were estimated (7% top/bottom, 7.5% left/right); Publisher's originals were not recovered.",
  });

  const fontList: PubFontInfo[] = [...fonts]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, available: isFontAvailable(name) }));

  const report: PubImportReport = {
    fileName,
    version,
    pageCount: doc.pages.length,
    textBoxes,
    shapes: shapeCount,
    images: imageCount,
    fonts: fontList,
    tables,
    warnings,
    pages,
    issues,
    placeholders: placeholderCount,
  };

  return { doc, report };
}

interface TextBuildArgs {
  shapeInfo?: ShapeInfo;
  esc?: EscherShape;
  story?: Story;
  html: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  fill: FillStyle | null;
  line: { enabled: boolean; color: string; width: number; dash: "solid" | "dash" | "dot" | "dashdot" };
  shadow: typeof DEFAULT_SHADOW;
  quill: QuillResult;
  palette: { r: number; g: number; b: number }[];
  fonts: Set<string>;
}

function buildTextObject(args: TextBuildArgs): TextObject {
  const { shapeInfo, esc, story, html, x, y, w, h, rotation, fill, line, shadow, quill, palette, fonts } = args;
  const firstPara = story?.paragraphs[0];
  const defaultChar = defaultCharacterStyle(quill, firstPara?.style);
  const firstSpan = firstPara?.spans[0];
  const base = { ...defaultChar, ...(firstSpan?.style ?? {}) };
  const fontName = cleanFontName(base.fontIndex != null ? quill.fonts[base.fontIndex] : undefined);
  if (fontName) fonts.add(fontName);
  const defaultPara = defaultParagraphStyle(quill, firstPara?.style);
  const align = alignFromPublisher({ ...defaultPara, ...(firstPara?.style ?? {}) }.align);
  const valign: VAlign = shapeInfo?.valign === 1 ? "middle" : shapeInfo?.valign === 2 ? "bottom" : "top";
  const padding = Math.max(
    0,
    Math.min(36, ((esc?.marginsEmu?.left ?? 36576) / EMU_PER_POINT) || 0),
  );
  const style: TextStyle = {
    ...DEFAULT_TEXT_STYLE,
    fontFamily: fontName || "Arial",
    fontSize: Math.max(4, Math.min(300, base.textSizePt ?? 12)),
    lineHeight: PUBLISHER_SINGLE_LINE_HEIGHT,
    color: colorFromStyle(base, quill, palette) ?? "#1e1b16",
    align: align ?? "left",
    valign,
    padding,
    columns: Math.max(1, Math.min(6, esc?.numColumns ?? 1)),
    columnGap: esc?.columnSpacingEmu ? esc.columnSpacingEmu / EMU_PER_POINT : 14,
  };
  return textObject({
    x,
    y,
    w,
    h,
    rotation,
    html,
    style,
    name: "Publisher text",
    fill: fill ?? { ...NO_FILL },
    stroke: line,
    shadow,
    radius: 0,
  });
}

function storyToHtml(
  story: Story,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
  fonts: Set<string>,
): string {
  const parts: string[] = [];
  for (const para of story.paragraphs) {
    const paraStyle = { ...defaultParagraphStyle(quill, para.style), ...para.style };
    const defaultChar = defaultCharacterStyle(quill, para.style);
    const align = alignFromPublisher(paraStyle.align);
    const bullet = paraStyle.bulletChar ? "\u2022 " : "";
    const runs: string[] = [];
    for (const span of para.spans) {
      const style = { ...defaultChar, ...span.style };
      const text = span.text.replace(/\r/g, "").replace(/\n+$/g, "");
      if (!text) continue;
      const css: string[] = [];
      const family = cleanFontName(style.fontIndex != null ? quill.fonts[style.fontIndex] : undefined);
      if (family) {
        fonts.add(family);
        css.push(`font-family:'${family.replace(/'/g, "")}', sans-serif`);
      }
      if (style.textSizePt && style.textSizePt > 0) {
        css.push(`font-size:${round(style.textSizePt, 2)}pt`);
      }
      const color = colorFromStyle(style, quill, palette);
      if (color) css.push(`color:${color}`);
      if (style.bold) css.push("font-weight:700");
      if (style.italic) css.push("font-style:italic");
      if (style.underline) css.push("text-decoration:underline");
      if (style.superSubType === 1) css.push("vertical-align:super;font-size:0.72em");
      else if (style.superSubType === 2) css.push("vertical-align:sub;font-size:0.72em");
      if (style.allCaps) css.push("text-transform:uppercase");
      else if (style.smallCaps) css.push("font-variant:small-caps");
      const safe = escapeHtml(text).replace(/\n/g, "<br>");
      runs.push(css.length ? `<span style="${css.join(";")}">${safe}</span>` : safe);
    }
    if (!runs.length) continue;
    parts.push(`<p style="${paragraphCss(paraStyle, align)}">${bullet}${runs.join("")}</p>`);
  }
  return parts.join("");
}

/**
 * Publisher stores paragraph spacing and indents per paragraph. Writing them as
 * inline CSS means the editor, PNG and PDF share one interpretation (see
 * parseRichText). Values outside these ranges are almost certainly misparsed
 * records, so they are skipped rather than allowed to wreck the layout.
 */
function paragraphCss(style: ParaStyle, align: Align | null): string {
  const css = ["margin:0"];
  if (align) css.push(`text-align:${align}`);

  const spaceBefore = emuToPoints(style.spaceBeforeEmu);
  if (spaceBefore > 0.01 && spaceBefore < 144) {
    css.push(`margin-top:${round(spaceBefore, 2)}pt`);
  }
  const spaceAfter = emuToPoints(style.spaceAfterEmu);
  if (spaceAfter > 0.01 && spaceAfter < 144) {
    css.push(`margin-bottom:${round(spaceAfter, 2)}pt`);
  }

  if (style.lineSpacingPt && style.lineSpacingPt > 1 && style.lineSpacingPt < 400) {
    css.push(`line-height:${round(style.lineSpacingPt, 2)}pt`);
  } else if (
    style.lineSpacingMultiple &&
    style.lineSpacingMultiple > 0.5 &&
    style.lineSpacingMultiple < 5
  ) {
    css.push(`line-height:${round(style.lineSpacingMultiple, 3)}`);
  }

  const firstLine = emuToPoints(style.firstLineIndentEmu);
  if (Math.abs(firstLine) > 0.01 && Math.abs(firstLine) < 288) {
    css.push(`text-indent:${round(firstLine, 2)}pt`);
  }
  const left = emuToPoints(style.leftIndentEmu);
  if (left > 0.01 && left < 288) css.push(`margin-left:${round(left, 2)}pt`);
  const right = emuToPoints(style.rightIndentEmu);
  if (right > 0.01 && right < 288) css.push(`margin-right:${round(right, 2)}pt`);

  return css.join(";");
}

function emuToPoints(value: number | undefined): number {
  return value ? value / EMU_PER_POINT : 0;
}

/**
 * A paragraph's 0x19 record indexes the default style table, so a named style's
 * spacing and indents must come from that entry, not always index 0. Fall back
 * to the first default for records without a usable index.
 */
function defaultParagraphStyle(quill: QuillResult, style: ParaStyle | undefined): ParaStyle {
  const index = style?.defaultStyleIndex;
  if (index != null && quill.defaultParaStyles[index]) return quill.defaultParaStyles[index];
  return quill.defaultParaStyles[0] ?? {};
}

/**
 * The same 0x19 index selects the character defaults libmspub applies to every
 * span in the paragraph. Use it so fonts, sizes and colours from a named style
 * reach paragraphs outside the first entry.
 */
function defaultCharacterStyle(quill: QuillResult, style: ParaStyle | undefined): CharStyle {
  const base = quill.defaultCharStyles[0] ?? {};
  const index = style?.defaultStyleIndex;
  const referenced = index != null ? quill.defaultCharStyles[index] : undefined;
  // STSH character entries are sparse: inherit anything the named style omits
  // (notably font size) from the document default rather than emitting nothing.
  return referenced ? { ...base, ...referenced } : base;
}

function colorFromStyle(
  style: CharStyle,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
): string | null {
  if (style.colorIndex === undefined) return null;
  const raw = quill.textColors[style.colorIndex] ?? style.colorIndex;
  return rgbToHex(resolveColor(raw, palette));
}

function cleanFontName(name: string | undefined): string {
  if (!name) return "";
  return name.replace(/^@/, "").replace(/\0/g, "").trim();
}

function alignFromPublisher(value: number | undefined): Align | null {
  switch (value) {
    case 1:
      return "right";
    case 2:
      return "center";
    case 3:
    case 6:
      return "justify";
    case 0:
      return "left";
    default:
      return null;
  }
}

function geometry(
  esc: EscherShape | undefined,
  info: ShapeInfo | undefined,
  pageW: number,
  pageH: number,
): { x: number; y: number; w: number; h: number } | null {
  let x = 0;
  let y = 0;
  let w = 0;
  let h = 0;
  if (esc?.coordsEmu) {
    const { xs, ys, xe, ye } = esc.coordsEmu;
    // Escher anchors are expressed relative to the page centre.
    x = Math.min(xs, xe) / EMU_PER_POINT + pageW / 2;
    y = Math.min(ys, ye) / EMU_PER_POINT + pageH / 2;
    w = Math.abs(xe - xs) / EMU_PER_POINT;
    h = Math.abs(ye - ys) / EMU_PER_POINT;
  }
  if ((w < 1 || h < 1) && info) {
    w = w || info.widthEmu / EMU_PER_POINT;
    h = h || info.heightEmu / EMU_PER_POINT;
  }
  if (w < 1 || h < 1) return null;
  // Impulse noise from damaged or unusual files: keep shapes on a sane canvas.
  if (Math.abs(x) > 40000 || Math.abs(y) > 40000 || w > 30000 || h > 30000) return null;
  return { x, y, w, h };
}

function fillToStyle(fill: NonNullable<EscherShape["fill"]>, palette: { r: number; g: number; b: number }[], images: EscherImage[]): FillStyle | null {
  if (fill.kind === "solid" && fill.colorRef !== undefined) {
    return {
      type: "solid",
      color: rgbToHex(resolveColor(fill.colorRef, palette)),
      color2: rgbToHex(resolveColor(fill.colorRef, palette)),
      angle: 45,
    };
  }
  if (fill.kind === "gradient" && fill.stops?.length) {
    const first = fill.stops[0];
    const last = fill.stops[fill.stops.length - 1];
    return {
      type: "gradient",
      color: rgbToHex(resolveColor(first.colorRef, palette)),
      color2: rgbToHex(resolveColor(last.colorRef, palette)),
      angle: ((fill.angle ?? 0) + 90) % 360,
    };
  }
  if ((fill.kind === "image" || fill.kind === "pattern") && fill.imgIndex != null) {
    const image = images[fill.imgIndex - 1];
    if (image && image.type !== "wmf" && image.type !== "emf" && image.type !== "tiff" && image.type !== "pict") {
      return { type: "solid", color: "#e7e2d8", color2: "#e7e2d8", angle: 45 };
    }
  }
  return null;
}

function imageToDataUrl(image: EscherImage): string | null {
  if (!image.data || !image.data.length) return null;
  const data = image.data;
  const startsWith = (bytes: number[]) => bytes.every((b, i) => data[i] === b);
  // Trust the bytes, not the BLIP type: Publisher often stores GIFs inside
  // records tagged as PNG.
  if (startsWith([0x89, 0x50, 0x4e, 0x47])) {
    return `data:image/png;base64,${bytesToBase64(data)}`;
  }
  if (startsWith([0xff, 0xd8, 0xff])) {
    return `data:image/jpeg;base64,${bytesToBase64(data)}`;
  }
  if (startsWith([0x47, 0x49, 0x46, 0x38])) {
    return `data:image/gif;base64,${bytesToBase64(data)}`;
  }
  if (startsWith([0x42, 0x4d])) {
    return `data:image/bmp;base64,${bytesToBase64(data)}`;
  }
  return null;
}

function shapeKind(shapeType: number, w: number, h: number): ShapeKind {
  if (h < 1.6 || shapeType === 20) return "line";
  switch (shapeType) {
    case 2:
      return "roundRect";
    case 3:
      return "ellipse";
    case 4:
      return "diamond";
    case 5:
    case 6:
    case 7:
      return "triangle";
    case 9:
    case 10:
      return "hexagon";
    case 11:
      return "star";
    default:
      return "rect";
  }
}

function clampPage(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 72 || value > 5184) return fallback;
  return Math.round(value * 100) / 100;
}

function stripExtension(name: string): string {
  return name.replace(/\.(pub|puz)$/i, "").replace(/[_-]+/g, " ").trim() || "Imported publication";
}

function round(value: number, digits: number): number {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

/** A frame position the report can point at, in inches from the page corner. */
function frameLocation(x: number, y: number, w: number, h: number): string {
  const inch = (value: number) => round(value / 72, 1);
  return `frame at ${inch(x)}, ${inch(y)} in (${inch(w)} × ${inch(h)} in)`;
}

/**
 * Lays the imported text out with the same engine as the editor and both
 * exporters. A frame that needs more height than it has will clip on screen
 * and in print, so record it instead of losing the last lines silently.
 */
function textOverflow(obj: TextObject): { needed: number; available: number } | null {
  if (typeof document === "undefined") return null;
  const paragraphs = parseRichText(obj.html, obj.style.align);
  const metrics = objectTextMetrics(obj);
  const layout = layoutText(paragraphs, obj, metrics.colW, metrics.columns);
  if (layout.maxColumnHeight <= metrics.boxH + 1) return null;
  return { needed: layout.maxColumnHeight, available: metrics.boxH };
}

const FONT_PROBE_TEXT = "mmmmmmmmmmlliWwQ";
const FONT_PROBE_SIZE = 72;

/**
 * `document.fonts.check` returns true for families that do not exist, so it
 * cannot disclose a missing Publisher font. Measure instead: a real family
 * changes the width against at least one generic fallback, while a missing
 * one measures the same as every fallback it falls through to. A context
 * without canvas (builds, scripts) treats the font as available.
 */
function isFontAvailable(name: string): boolean {
  if (typeof document === "undefined") return true;
  const ctx = metricsContext();
  if (!ctx) return true;
  const family = name.replace(/"/g, "");
  setCanvasLetterSpacing(ctx, 0);
  for (const fallback of ["monospace", "serif", "sans-serif"]) {
    ctx.font = `${FONT_PROBE_SIZE}px ${fallback}`;
    const base = ctx.measureText(FONT_PROBE_TEXT).width;
    ctx.font = `${FONT_PROBE_SIZE}px "${family}", ${fallback}`;
    const withFamily = ctx.measureText(FONT_PROBE_TEXT).width;
    if (Math.abs(withFamily - base) > 0.5) return true;
  }
  return false;
}

/**
 * A dropped picture still needs a visible, selectable frame. A bordered text
 * box says what was there and why it is not drawn, and disappears when the
 * user replaces it.
 */
function picturePlaceholder(args: {
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}): SceneObject {
  const { type, x, y, w, h, rotation } = args;
  const size = Math.max(6, Math.min(11, Math.min(w, h) / 5));
  return textObject({
    x,
    y,
    w,
    h,
    rotation,
    name: `${type} picture placeholder`,
    html: `<p style="margin:0;text-align:center">${escapeHtml(type)} picture<br><span style="font-size:${round(size * 0.8, 1)}pt">not rendered</span></p>`,
    style: {
      ...DEFAULT_TEXT_STYLE,
      fontFamily: "Arial",
      fontSize: size,
      color: "#8a6a4f",
      align: "center",
      valign: "middle",
      lineHeight: 1.25,
      padding: 4,
    },
    fill: solid("#f7f1e6"),
    stroke: stroke("#c2571f", 0.75, "dash"),
  });
}
