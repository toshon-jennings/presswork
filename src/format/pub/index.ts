/**
 * Microsoft Publisher (.pub) importer.
 *
 * Reads the OLE2 container, then the Contents (page/shape structure), Quill
 * (text + character formatting) and Escher (geometry, fills, pictures) streams,
 * and rebuilds them as editable Presswork objects.
 *
 * Publisher's layout format was never published. Text, pictures, page size,
 * fills and approximate geometry are recovered; master-page furniture is
 * merged, while WordArt and table structure are simplified. See the import
 * report for what was skipped.
 */

import { closestFamily, shippedFamily } from "../../model/fonts";
import { readCfb, u32 } from "../cfb";
import { pictureSource } from "../pictures";
import {
  createDoc,
  createPage,
  imageObject,
  shapeObject,
  solid,
  stroke,
  tableObject,
  textObject,
} from "../../model/doc";
import type { Doc, StrokeStyle, TableCell, TableObject, TextObject, WrapSides, WrapStyle } from "../../model/types";
import { escapeHtml, parseRichText } from "../../model/html";
import { fitText, metricsContext, objectTextMetrics, setCanvasLetterSpacing } from "../textRender";
import { exclusionsForText } from "../textWrap";
import { cellObjects } from "../tableLayout";
import {
  DEFAULT_SHADOW,
  DEFAULT_TEXT_STYLE,
  NO_FILL,
  NO_STROKE,
  NO_WRAP,
  fontStack,
  type Align,
  type FillStyle,
  type SceneObject,
  type ShapeKind,
  type TextStyle,
  type VAlign,
} from "../../model/types";
import {
  parseContents,
  type ContentsResult,
  type ShapeInfo,
  type TableCellInfo,
  type TableInfo,
} from "./contents";
import {
  parseQuill,
  type CharStyle,
  type ParaStyle,
  type QuillResult,
  type Story,
  type StoryParagraph,
  type StorySpan,
} from "./quill";
import {
  parseEscherDelayStm,
  parseEscherStm,
  rgbToHex,
  resolveColor,
  type EscherElement,
  type EscherImage,
  type EscherResult,
  type EscherShape,
  type EscherTableArtwork,
} from "./escher";

const EMU_PER_POINT = 12700;
/**
 * Publisher's "single" spacing. The editor's 1.35 default adds leading the
 * source file never asked for, which clips tightly filled text frames.
 */
const PUBLISHER_SINGLE_LINE_HEIGHT = 1.2;
/** Objects one page may keep; the rest are dropped and reported. */
const MAX_PAGE_OBJECTS = 1500;
/** Frames one linked story may flow through; a longer chain is a damaged file. */
const MAX_LINKED_FRAMES = 200;
/** Cells one rebuilt table may hold; a larger grid is treated as damage. */
const MAX_TABLE_CELLS = 2000;
/** Publisher separates the cells of a table story with this code point. */
const CELL_SEPARATOR = "\u000f";

export class PubImportError extends Error {}

/** One known difference, located on a page and frame when the importer can. */
export interface PubIssue {
  /** 1-based page number; null for a whole-document note. */
  page: number | null;
  /** Human-readable frame position, or "" for a document-wide note. */
  where: string;
  detail: string;
  /** Object this note belongs to, when the importer knows it. */
  objectId?: string;
  /** Short category for an on-page import badge. */
  tag?: string;
}

export interface PubPageReport {
  page: number;
  textFrames: number;
  pictures: number;
  placeholders: number;
}

export interface PubFontInfo {
  name: string;
  /** The family the app draws with, which is `name` when the app ships it. */
  used: string;
  /** True when the app ships `name` itself, so the screen and the PDF agree. */
  shipped: boolean;
  /** True when this machine has the requested family installed. */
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

export type PubImportStage = "reading" | "pages";

export interface PubImportProgress {
  stage: PubImportStage;
  /** Pages finished. Zero while the file is still being read. */
  done: number;
  total: number;
}

export interface PubImportOptions {
  onProgress?: (progress: PubImportProgress) => void;
  /**
   * Measure text frames on this thread and add the shrink notes. The import
   * worker has no HTML parser, so it turns this off and the page adds them.
   */
  measureText?: boolean;
}

export interface PubModel {
  contents: ContentsResult;
  quill: QuillResult;
  escher: EscherResult;
  images: EscherImage[];
  /** Damage found inside the compound file, such as a stream cut short. */
  warnings: string[];
  version: string;
}

export function parsePubModel(bytes: Uint8Array): PubModel {
  const cfb = readCfb(bytes);
  const contentsBytes = cfb.get("Contents");
  if (!contentsBytes || contentsBytes.length < 0x20) {
    // A cut stream still exists: say it is damaged instead of saying it is absent.
    const cut = cfb.warnings.find((warning) => /^stream "contents"/i.test(warning));
    if (cut) {
      throw new PubImportError(`This Publisher file is damaged and cannot be opened. ${cut}`);
    }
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
  const escher = escherBytes
    ? parseEscherStm(escherBytes)
    : { shapes: new Map(), topLevel: [], delayIndices: [], tableArtwork: [] };
  const images = delayBytes ? parseEscherDelayStm(delayBytes) : [];

  return { contents, quill, escher, images, warnings: cfb.warnings, version };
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
    tableCells: new Map(),
  };
}

export function importPub(bytes: Uint8Array, fileName: string, options: PubImportOptions = {}): PubImportResult {
  options.onProgress?.({ stage: "reading", done: 0, total: 0 });
  const model = parsePubModel(bytes);
  return buildDocument(model, fileName, options);
}

export function buildDocument(
  model: PubModel,
  fileName: string,
  options: PubImportOptions = {},
): PubImportResult {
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
  const artworkByTable = new Map<number, EscherTableArtwork[]>();
  for (const item of escher.tableArtwork ?? []) {
    const list = artworkByTable.get(item.tableId) ?? [];
    list.push(item);
    artworkByTable.set(item.tableId, list);
  }
  const order = new Map<number, number>();
  const childrenOf = new Map<number, EscherElement[]>();
  // A damaged file can point a group back at itself. Walk each group once and
  // stop after a sane depth so one bad record cannot loop forever.
  const walkedGroups = new Set<number>();
  const walk = (nodes: EscherElement[], depth = 0) => {
    if (depth > 64) return;
    for (const node of nodes) {
      if (node.seqNum != null) order.set(node.seqNum, node.order);
      if (node.isGroup) {
        if (node.seqNum != null) {
          if (walkedGroups.has(node.seqNum)) continue;
          walkedGroups.add(node.seqNum);
          childrenOf.set(node.seqNum, node.children);
        }
        walk(node.children, depth + 1);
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

  // Fall back to every shape only when the file had no page records at all.
  // Parsed pages with empty shape lists are real pages and must stay empty.
  const hasPageRecords = contents.pages.size > 0;

  let textBoxes = 0;
  let shapeCount = 0;
  let imageCount = 0;
  let placeholderCount = 0;
  let tables = 0;
  const fonts = new Set<string>();
  const issues: PubIssue[] = [];
  const pages: PubPageReport[] = [];

  // Linked frames share one story. Flow it across them before building any
  // page so each frame receives its own slice instead of the whole text.
  // A table story's cell ends come from its TCD chunk, keyed by block index.
  const cellEndsByTextId = tableCellEndsByTextId(quill);

  const flowedHtml = buildFlows(
    contents,
    quill,
    palette,
    escher,
    pageSeqNums,
    childrenOf,
    pageW,
    pageH,
    fonts,
    issues,
  );

  const masterPagesBySeq = new Map(
    [...contents.pages.values()]
      .filter((page) => page.isMaster && !page.isDummy)
      .map((page) => [page.seqNum, page] as const),
  );

  pageSeqNums.forEach((seqNum, index) => {
    options.onProgress?.({ stage: "pages", done: index, total: pageSeqNums.length });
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

    const appliedMaster = info?.appliedMasterSeqNum;
    const master =
      appliedMaster != null && appliedMaster > 0
        ? masterPagesBySeq.get(appliedMaster)
        : undefined;

    // A page's own background wins; otherwise the master supplies it. Both
    // background shapes are consumed so they never double as ordinary objects.
    const bgSeqs = [info?.bgShapeSeqNum ?? null, master?.bgShapeSeqNum ?? null].filter(
      (seq): seq is number => seq != null,
    );
    const bgSeq = bgSeqs[0] ?? null;
    if (bgSeq != null) {
      const bg = escher.shapes.get(bgSeq);
      if (bg?.fill?.kind === "solid" && bg.fill.colorRef !== undefined) {
        page.background = rgbToHex(resolveColor(bg.fill.colorRef, palette));
      }
    }
    for (const seq of bgSeqs) {
      const bgInfo = contents.shapeInfos.get(seq);
      if (!bgInfo?.textId) consumed.add(seq);
    }

    const byOrder = (a: number, b: number) =>
      (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9);
    const masterSeqs = [...(master?.shapeSeqNums ?? [])].sort(byOrder);
    const pageSeqs = [...(info?.shapeSeqNums ?? [])].sort(byOrder);
    const list: number[] = [];
    const added = new Set<number>();
    const collect = (seq: number) => {
      if (added.has(seq)) return;
      added.add(seq);
      list.push(seq);
      const kids = childrenOf.get(seq);
      if (kids) for (const kid of kids) if (kid.seqNum != null) collect(kid.seqNum);
    };
    // Master furniture sits behind the page's own objects.
    for (const seq of masterSeqs) collect(seq);
    for (const seq of pageSeqs) collect(seq);
    if (!list.length && !hasPageRecords) for (const seq of escher.shapes.keys()) list.push(seq);

    /** Objects a damaged or unusual record stopped us converting. */
    const skipped: Array<{ where: string; detail: string }> = [];
    /** Shape sequence number to the id of the object it became on this page. */
    const seqToObjectId = new Map<number, string>();
    /** Wrap references from a text frame, resolved once the page is complete. */
    const pendingWrapRefs = new Map<string, { seqs: number[]; where: string }>();
    const remember = (seq: number, obj: SceneObject) => {
      seqToObjectId.set(seq, obj.id);
    };

    // One bad record must cost one object, not the whole page.
    const convertObject = (seq: number) => {
      let where = "";
      try {
        const shapeInfo = contents.shapeInfos.get(seq);
        const esc = escher.shapes.get(seq);
        if (!esc && !shapeInfo) return;

        const story = shapeInfo?.textId != null ? quill.texts.get(shapeInfo.textId) : undefined;
        const storyHtml = story ? (flowedHtml.get(seq) ?? storyToHtml(story, quill, palette, fonts)) : "";

        const rect = geometry(esc, shapeInfo, pageW, pageH);
        if (!rect) return;
        const { x, y, w, h } = rect;
        if (w < 1 || h < 1) return;
        where = frameLocation(x, y, w, h);

        // Only count what was actually added: a record that throws later must
        // not leave the report claiming a frame or picture that is not there.
        const countTable = (rebuilt = false) => {
          if (!shapeInfo?.isTable) return;
          tables += 1;
          // A rebuilt table keeps its grid, so only the fallback is a loss.
          if (rebuilt) return;
          issues.push({
            page: pageNo,
            where,
            detail: "Table flattened to text; cell borders, padding, and column widths were lost.",
          });
        };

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
        const decoded = image ? pictureSource(image, picturePixels(w, h)) : null;
        const imageSource = decoded?.url ?? null;

        // A table record describes a grid, so rebuild it as one instead of
        // letting its story become a single scattered block of text.
        if (shapeInfo?.isTable && shapeInfo.table) {
          const table = buildTable({
            tableInfo: shapeInfo.table,
            cellsInfo:
              shapeInfo.table.cellsSeqNum != null
                ? contents.cells.get(shapeInfo.table.cellsSeqNum)
                : undefined,
            shapeInfo,
            esc,
            story,
            cellEnds: shapeInfo.textId != null ? cellEndsByTextId.get(shapeInfo.textId) : undefined,
            quill,
            palette,
            fonts,
            x,
            y,
            w,
            h,
            rotation,
            fill,
            line,
            shadow,
            tableArtwork: artworkByTable.get(seq) ?? [],
            onArtworkIssue: (count, tableId) =>
              issues.push({
                page: pageNo,
                where,
                objectId: tableId,
                tag: "table-rules-missing",
                detail: `Table rebuilt; ${count} cell fill or rule record(s) used a pattern this importer does not support and were skipped.`,
              }),
          });
          if (table) {
            table.wrap = wrapFor(shapeInfo, esc);
            page.objects.push(table);
            remember(seq, table);
            countTable(true);
            issues.push({
              page: pageNo,
              where,
              objectId: table.id,
              tag: "table-rebuilt",
              detail: `Table rebuilt as a ${table.rows.length} × ${table.columns.length} editable grid with its stored column widths, row heights, cell text, fills, and rules.`,
            });
            return;
          }
        }

        if (storyHtml.trim() && storyHtml.replace(/<[^>]+>/g, "").trim()) {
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
          text.wrap = wrapFor(shapeInfo, esc);
          // Publisher stores the exact obstacle list on the text frame.
          // Without references the frame does not flow around other shapes.
          text.wrapAround = Boolean(shapeInfo?.wrapRefs?.length);
          if (shapeInfo?.wrapRefs?.length) {
            pendingWrapRefs.set(text.id, { seqs: [...shapeInfo.wrapRefs], where });
          }
          page.objects.push(text);
          remember(seq, text);
          textBoxes += 1;
          pageReport.textFrames += 1;
          countTable();
          return;
        }

        if (esc?.imgIndex != null) {
          if (imageSource) {
            const picture = imageObject({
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
            });
            picture.wrap = wrapFor(shapeInfo, esc);
            page.objects.push(picture);
            remember(seq, picture);
            imageCount += 1;
            pageReport.pictures += 1;
            countTable();
            if (decoded?.note) {
              issues.push({ page: pageNo, where, objectId: picture.id, tag: "picture-note", detail: decoded.note });
            }
            return;
          }

          const type = (image?.type ?? "unknown").toUpperCase();
          const placeholder = picturePlaceholder({ type, x, y, w, h, rotation });
          placeholder.wrap = wrapFor(shapeInfo, esc);
          page.objects.push(placeholder);
          remember(seq, placeholder);
          placeholderCount += 1;
          pageReport.placeholders += 1;
          countTable();
          issues.push({
            page: pageNo,
            where,
            objectId: placeholder.id,
            tag: "picture-skipped",
            detail: decoded?.note
              ? `${decoded.note} A labelled placeholder was put in its frame.`
              : `${type} picture not drawn (browsers cannot render this format); a labelled placeholder was put in its frame.`,
          });
          return;
        }

        if (fill || line.enabled) {
          const shape = shapeObject({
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
          });
          shape.wrap = wrapFor(shapeInfo, esc);
          page.objects.push(shape);
          remember(seq, shape);
          shapeCount += 1;
          countTable();
        }
      } catch (error) {
        skipped.push({ where, detail: oneLineError(error) });
      }
    };

    for (let listIndex = 0; listIndex < list.length; listIndex++) {
      const seq = list[listIndex];
      if (consumed.has(seq)) continue;
      if (page.objects.length >= MAX_PAGE_OBJECTS) {
        const remaining = list.length - listIndex;
        issues.push({
          page: pageNo,
          where: "",
          detail: `Page limit reached: ${remaining} further object${remaining === 1 ? "" : "s"} not imported (${MAX_PAGE_OBJECTS.toLocaleString("en-US")} per page).`,
        });
        break;
      }
      convertObject(seq);
    }

    // Resolve wrap targets now that every object on the page has an id.
    if (pendingWrapRefs.size) {
      for (const obj of page.objects) {
        if (obj.kind !== "text") continue;
        const pending = pendingWrapRefs.get(obj.id);
        if (!pending) continue;
        const ids: string[] = [];
        let missing = 0;
        for (const refSeq of pending.seqs) {
          const id = seqToObjectId.get(refSeq);
          if (id) ids.push(id);
          else missing += 1;
        }
        obj.wrapIds = ids;
        if (missing) {
          issues.push({
            page: pageNo,
            where: pending.where,
            detail: `${missing} text wrap target${missing === 1 ? "" : "s"} could not be found on the page; the frame flows around the ${missing === 1 ? "one that remains" : `${Math.max(0, ids.length)} that remain`}${ids.length === 0 ? "" : "s"}.`,
          });
        }
        // Tight, through and non-rectangular obstacles are approximated by
        // their axis-aligned rectangle; name that when the PDF would differ.
        for (const id of ids) {
          const target = page.objects.find((o) => o.id === id);
          if (!target) continue;
          const targetSeq = [...seqToObjectId.entries()].find(([, mapped]) => mapped === id)?.[0];
          const targetEsc = targetSeq != null ? escher.shapes.get(targetSeq) : undefined;
          const targetInfo = targetSeq != null ? contents.shapeInfos.get(targetSeq) : undefined;
          const rawType = targetInfo?.wrapTypeRaw ?? null;
          const shapeType = targetEsc?.shapeType ?? 1;
          const approx = targetEsc?.wrapTight || (rawType !== null && rawType !== 0x103 && rawType !== 0x100) || Math.abs(targetEsc?.rotation ?? 0) > 0.01 || (shapeType !== 1 && shapeType !== 0xca);
          if (approx) {
            issues.push({
              page: pageNo,
              where: pending.where,
              objectId: target.id,
              tag: "wrap-approximated",
              detail: `Wrap around ${frameLocation(target.x, target.y, target.w, target.h)} is approximated by its rectangle; tight, rotated and custom outlines follow the box.`,
            });
          }
        }
      }
    }

    // Fit notes need the finished page so wrap obstacles are all present.
    if (options.measureText !== false) {
      for (const obj of page.objects) {
        if (obj.kind === "table") {
          const note = tableFitIssue(obj, pageNo);
          if (note) issues.push(note);
        } else if (obj.kind === "text" && obj.name === "Publisher text") {
          const note = fitIssue(obj, pageNo, exclusionsForText(page, obj));
          if (note) issues.push(note);
        }
      }
    }

    // Name the frames that failed, but do not bury the report under thousands.
    for (const failure of skipped.slice(0, 10)) {
      issues.push({
        page: pageNo,
        where: failure.where,
        detail: `One object could not be read and was skipped: ${failure.detail}`,
      });
    }
    if (skipped.length > 10) {
      issues.push({
        page: pageNo,
        where: "",
        detail: `${skipped.length - 10} more object${skipped.length - 10 === 1 ? "" : "s"} could not be read and were skipped.`,
      });
    }

    if (!page.objects.length && !page.background) {
      page.background = doc.pageBackground;
    }
    doc.pages.push(page);
  });

  const unresolvedMasters = new Set<number>();
  for (const seq of pageSeqNums) {
    const applied = contents.pages.get(seq)?.appliedMasterSeqNum;
    if (applied != null && applied > 0 && !masterPagesBySeq.has(applied)) {
      unresolvedMasters.add(applied);
    }
  }

  // Container damage comes first: it explains anything odd that follows.
  const warnings: string[] = [...model.warnings];
  if (!textBoxes && !imageCount && !shapeCount) {
    warnings.push(
      "No drawable objects were found. The file may use only unsupported features, or be damaged.",
    );
  }
  warnings.push(
    "Publisher's layout format is proprietary: positions, text, pictures, and basic text wrap are recovered, but WordArt and complex shapes may be approximate.",
  );
  warnings.push(
    "Publisher page numbers, dates, and other field codes are imported as fixed text; use Insert fields to make them update.",
  );

  if (unresolvedMasters.size) {
    const missing = [...unresolvedMasters].join(", ");
    issues.unshift({
      page: null,
      where: "",
      detail: `Master page${unresolvedMasters.size === 1 ? "" : "s"} ${missing} could not be found; furniture from ${unresolvedMasters.size === 1 ? "it" : "them"} was not merged.`,
    });
  }
  issues.unshift({
    page: null,
    where: "",
    tag: "margins-estimated",
    detail: "Page margins were estimated (7% top/bottom, 7.5% left/right); Publisher's originals were not recovered.",
  });

  const fontList: PubFontInfo[] = [...fonts]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({
      name,
      used: closestFamily(name),
      shipped: shippedFamily(name) !== null,
      available: isFontAvailable(name),
    }));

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

/**
 * Work only the page can do. The import worker has no DOM, so it cannot parse a
 * frame's HTML to measure it or know which web fonts the page has loaded. The
 * page calls this after the worker returns; it is safe to call more than once
 * because the old fit notes are replaced, not added to.
 */
export function finishImportOnPage(result: PubImportResult): PubImportResult {
  if (typeof document === "undefined") return result;
  const { doc, report } = result;
  doc.pages.forEach((page, index) => {
    for (const obj of page.objects) {
      if (obj.kind === "table") {
        const note = tableFitIssue(obj, index + 1);
        if (note) report.issues.push(note);
        continue;
      }
      if (obj.kind !== "text" || obj.name !== "Publisher text") continue;
      const issue = fitIssue(obj, index + 1, exclusionsForText(page, obj));
      if (issue) report.issues.push(issue);
    }
  });
  for (const font of report.fonts) font.available = isFontAvailable(font.name);
  return result;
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
  const style = textStyleFor(shapeInfo, esc, story, quill, palette, fonts);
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

/** Frame-level text style, shared by the normal import and linked-frame flow. */
function textStyleFor(
  shapeInfo: ShapeInfo | undefined,
  esc: EscherShape | undefined,
  story: Story | undefined,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
  fonts: Set<string>,
): TextStyle {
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
  return {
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
}

interface TableBuildArgs {
  tableInfo: TableInfo;
  cellsInfo: TableCellInfo[] | undefined;
  shapeInfo: ShapeInfo;
  esc: EscherShape | undefined;
  story: Story | undefined;
  /** Cell ends from the story's TCD chunk, in bytes from the story start. */
  cellEnds: number[] | undefined;
  quill: QuillResult;
  palette: { r: number; g: number; b: number }[];
  fonts: Set<string>;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  fill: FillStyle | null;
  line: StrokeStyle;
  shadow: typeof DEFAULT_SHADOW;
  tableArtwork?: EscherTableArtwork[];
  onArtworkIssue?: (count: number, tableId: string) => void;
}

/**
 * Rebuilds a Publisher 2k2 table as a real table object: the stored grid, the
 * cell text in reading order, and each cell's own margins and base type. It
 * returns null when the grid or the cell text cannot be recovered, so the
 * caller keeps the old flattened-text fallback and reports it.
 */
function buildTable(args: TableBuildArgs): TableObject | null {
  const { tableInfo, cellsInfo, story } = args;
  if (!story) return null;
  const columns = Math.max(1, Math.min(64, Math.round(tableInfo.columns) || 1));
  const rows = Math.max(1, Math.min(1024, Math.round(tableInfo.rows) || 1));
  if (columns * rows > MAX_TABLE_CELLS) return null;

  const records = cellsInfo && cellsInfo.length ? cellsInfo : uniformCells(rows, columns);
  const grid = records.filter((cell) => cell.row < rows && cell.col < columns);
  if (!grid.length || grid.length > MAX_TABLE_CELLS) return null;

  // Separators first, then the TCD cell ends, then one paragraph per cell.
  const texts =
    separatorTexts(story, grid.length) ??
    (args.cellEnds ? splitStoryByEnds(story, args.cellEnds, grid.length) : null) ??
    paragraphTexts(story, grid.length);
  if (!texts) return null;

  const base = textStyleFor(args.shapeInfo, args.esc, story, args.quill, args.palette, args.fonts);
  const cells: TableCell[] = grid.map((cell, index) => {
    const margins = cell.marginsEmu;
    // The model has one padding value, so the cell's side margins become one.
    const padding = margins
      ? clampPadding((margins.left + margins.top) / 2 / EMU_PER_POINT)
      : clampPadding(base.padding);
    return {
      row: cell.row,
      col: cell.col,
      rowSpan: Math.min(rows - cell.row, Math.max(1, cell.lastRow - cell.row + 1)),
      colSpan: Math.min(columns - cell.col, Math.max(1, cell.lastCol - cell.col + 1)),
      html: storyToHtml(
        { paragraphs: texts[index] ?? [], blockIndex: story.blockIndex },
        args.quill,
        args.palette,
        args.fonts,
      ),
      style: { ...base, padding, columns: 1, columnGap: 0, valign: "top" },
    };
  });

  const widths =
    tableInfo.columnSizesEmu.length === columns
      ? tableInfo.columnSizesEmu.map((value) => value / EMU_PER_POINT)
      : Array.from({ length: columns }, () => args.w / columns);
  const heights =
    tableInfo.rowSizesEmu.length === rows
      ? tableInfo.rowSizesEmu.map((value) => value / EMU_PER_POINT)
      : Array.from({ length: rows }, () => args.h / rows);
  const columnWidths = widths.map((value) => (value > 0.1 ? value : args.w / columns));
  const rowHeights = heights.map((value) => (value > 0.1 ? value : args.h / rows));
  const unsupported = applyTableArtwork(
    cells,
    rows,
    columns,
    columnWidths.reduce((a, b) => a + b, 0),
    rowHeights.reduce((a, b) => a + b, 0),
    args.tableArtwork ?? [],
    args.palette,
  );
  const built = tableObject({
    x: args.x,
    y: args.y,
    w: args.w,
    h: args.h,
    rotation: args.rotation,
    name: "Publisher table",
    columns: columnWidths,
    rows: rowHeights,
    cells,
    fill: args.fill ?? { ...NO_FILL },
    stroke: args.line,
    shadow: args.shadow,
  });
  if (unsupported) args.onArtworkIssue?.(unsupported, built.id);
  return built;
}

/**
 * Applies Publisher's table fill and rule records to the rebuilt cells. A
 * record's grid corners are inclusive grid indices; a horizontal rule spans a
 * row boundary, and a vertical rule spans a column boundary. Returns how many
 * records used a pattern the model cannot carry.
 */
function applyTableArtwork(
  cells: TableCell[],
  rows: number,
  columns: number,
  tableWidth: number,
  tableHeight: number,
  artwork: EscherTableArtwork[],
  palette: { r: number; g: number; b: number }[],
): number {
  let unsupported = 0;
  const filledCells = new Set<number>();
  const resolveRule = (item: EscherTableArtwork): { color: string; width: number } | null | "bad" => {
    if (!item.fillEnabled) return null;
    const fill = item.fill;
    if (!fill || fill.kind !== "solid" || fill.colorRef === undefined) return "bad";
    const width = item.lineWidthEmu ? item.lineWidthEmu / EMU_PER_POINT : 0;
    if (!(width > 0)) return "bad";
    return { color: rgbToHex(resolveColor(fill.colorRef, palette)), width };
  };

  for (const item of artwork) {
    if (item.kind === 0) {
      const index = item.cellIndex ?? 0;
      if (index >= cells.length) {
        unsupported += 1;
        continue;
      }
      if (!item.fillEnabled) continue;
      const fill = item.fill;
      if (!fill || fill.kind !== "solid" || fill.colorRef === undefined) {
        unsupported += 1;
        continue;
      }
      if (filledCells.has(index)) {
        unsupported += 1;
        continue;
      }
      filledCells.add(index);
      cells[index].fill = rgbToHex(resolveColor(fill.colorRef, palette));
      continue;
    }
    if (item.kind !== 1 && item.kind !== 2) {
      unsupported += 1;
      continue;
    }
    const row = item.row ?? 0;
    const col = item.col ?? 0;
    const endRow = item.endRow ?? 0;
    const endCol = item.endCol ?? 0;
    const horizontal = item.kind === 1;
    const valid = horizontal
      ? row === endRow && endCol > col && row <= rows && col < columns && endCol <= columns
      : col === endCol && endRow > row && col <= columns && row < rows && endRow <= rows;
    if (!valid) {
      unsupported += 1;
      continue;
    }
    const rule = resolveRule(item);
    if (rule === "bad") {
      unsupported += 1;
      continue;
    }
    if (!rule) continue;
    if (horizontal && rule.width > tableHeight) {
      unsupported += 1;
      continue;
    }
    if (!horizontal && rule.width > tableWidth) {
      unsupported += 1;
      continue;
    }
    for (const cell of cells) {
      const cellRight = cell.col + cell.colSpan;
      const cellBottom = cell.row + cell.rowSpan;
      if (horizontal) {
        if (cellRight <= col || cell.col >= endCol) continue;
        if (cell.row === row) cell.borders = { ...cell.borders, top: { ...rule } };
        if (cellBottom === row) cell.borders = { ...cell.borders, bottom: { ...rule } };
      } else {
        if (cellBottom <= row || cell.row >= endRow) continue;
        if (cell.col === col) cell.borders = { ...cell.borders, left: { ...rule } };
        if (cellRight === col) cell.borders = { ...cell.borders, right: { ...rule } };
      }
    }
  }
  return unsupported;
}

function clampPadding(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(36, value);
}

function uniformCells(rows: number, columns: number): TableCellInfo[] {
  const cells: TableCellInfo[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      cells.push({ row, col, lastRow: row, lastCol: col, marginsEmu: null });
    }
  }
  return cells;
}

/**
 * A table's cells are one story, separated by 0x0F. Each group of paragraphs
 * between two separators is one cell, in reading order, and a merged cell
 * appears once. The story usually ends with one separator and an empty cell.
 */
function splitCellParagraphs(story: Story): StoryParagraph[][] {
  const groups: StoryParagraph[][] = [];
  let current: StoryParagraph[] = [];
  const close = () => {
    groups.push(current);
    current = [];
  };
  for (const para of story.paragraphs) {
    let spans: StorySpan[] = [];
    for (const span of para.spans) {
      const pieces = span.text.split(CELL_SEPARATOR);
      for (let i = 0; i < pieces.length; i++) {
        if (i > 0) {
          if (spans.length) current.push({ spans, style: para.style });
          spans = [];
          close();
        }
        if (pieces[i]) spans.push({ ...span, text: pieces[i] });
      }
    }
    if (spans.length) current.push({ spans, style: para.style });
  }
  if (current.length) groups.push(current);
  return groups;
}

function isEmptyGroup(group: StoryParagraph[]): boolean {
  return group.every((para) => para.spans.every((span) => !span.text.trim()));
}

/** The 0x0F-separated groups, when they pair with the cells. */
function separatorTexts(story: Story, count: number): StoryParagraph[][] | null {
  const groups = splitCellParagraphs(story);
  if (groups.length === count) return groups;
  if (groups.length > count && groups.slice(count).every(isEmptyGroup)) {
    return groups.slice(0, count);
  }
  return null;
}

/** A story with no separators still reads correctly one paragraph per cell. */
function paragraphTexts(story: Story, count: number): StoryParagraph[][] | null {
  if (story.paragraphs.length !== count) return null;
  return story.paragraphs.map((para) => [para]);
}

/** Maps each table story's text id to the cell ends its TCD chunk lists. */
function tableCellEndsByTextId(quill: QuillResult): Map<number, number[]> {
  const map = new Map<number, number[]>();
  if (!quill.tableCells.size) return map;
  for (const [textId, story] of quill.texts) {
    const ends = quill.tableCells.get(story.blockIndex);
    if (ends && ends.length > 1) map.set(textId, ends);
  }
  return map;
}

interface FlatChar {
  ch: string;
  style: CharStyle;
  paraStyle: ParaStyle;
}

/** The story as one run of characters, with a paragraph mark after each paragraph. */
function flattenStory(story: Story): FlatChar[] {
  const out: FlatChar[] = [];
  for (const para of story.paragraphs) {
    let endsWithMark = false;
    for (const span of para.spans) {
      endsWithMark = span.text.endsWith("\n");
      for (let i = 0; i < span.text.length; i++) {
        out.push({ ch: span.text[i], style: span.style, paraStyle: para.style });
      }
    }
    // Parsed stories keep their paragraph mark in the span text; synthetic
    // paragraphs may omit it.
    if (!endsWithMark) {
      out.push({
        ch: "\n",
        style: para.spans[para.spans.length - 1]?.style ?? {},
        paraStyle: para.style,
      });
    }
  }
  return out;
}

/** Rebuilds paragraphs from a slice of the flattened story. */
function charsToParagraphs(chars: FlatChar[]): StoryParagraph[] {
  const paragraphs: StoryParagraph[] = [];
  let spans: StorySpan[] = [];
  let text = "";
  let spanStyle: CharStyle = {};
  let paraStyle: ParaStyle = {};
  let started = false;

  const flushSpan = () => {
    if (text) spans.push({ text, style: spanStyle });
    text = "";
  };
  const flushParagraph = () => {
    flushSpan();
    if (spans.length) paragraphs.push({ spans, style: paraStyle });
    spans = [];
    started = false;
  };

  for (const entry of chars) {
    if (entry.ch === "\n") {
      flushParagraph();
      continue;
    }
    if (!started) {
      paraStyle = entry.paraStyle;
      spanStyle = entry.style;
      started = true;
    } else if (entry.style !== spanStyle) {
      flushSpan();
      spanStyle = entry.style;
    }
    text += entry.ch;
  }
  flushParagraph();
  return paragraphs;
}

/**
 * Splits a table story at the cell ends its TCD chunk lists. The ends are
 * exclusive character offsets into the story text. A list that does not pair
 * with the cells is refused, so the caller can fall back.
 */
function splitStoryByEnds(
  story: Story,
  ends: number[],
  count: number,
): StoryParagraph[][] | null {
  const flat = flattenStory(story);
  if (!flat.length) return null;
  const groups: StoryParagraph[][] = [];
  let start = 0;
  for (const end of ends) {
    const stop = Math.min(flat.length, Math.max(start, end));
    groups.push(charsToParagraphs(flat.slice(start, stop)));
    start = stop;
  }
  // The story ends with one more cell end and an empty cell.
  while (groups.length > count && isEmptyGroup(groups[groups.length - 1])) groups.pop();
  if (groups.length === count) return groups;
  if (groups.length > count && groups.slice(count).every(isEmptyGroup)) {
    return groups.slice(0, count);
  }
  return null;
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
      const text = span.text.replace(/\r/g, "").replace(/\n+$/g, "").replace(/\u000f/g, "");
      if (!text) continue;
      const family = cleanFontName(style.fontIndex != null ? quill.fonts[style.fontIndex] : undefined);
      if (family) fonts.add(family);
      const css = characterCss(style, family, quill, palette);
      const safe = escapeHtml(text).replace(/\n/g, "<br>");
      runs.push(css ? `<span style="${escapeHtml(css)}">${safe}</span>` : safe);
    }
    if (!runs.length) continue;
    parts.push(`<p style="${escapeHtml(paragraphCss(paraStyle, align))}">${bullet}${runs.join("")}</p>`);
  }
  return parts.join("");
}

function characterCss(
  style: CharStyle,
  family: string,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
): string {
  const css: string[] = [];
  if (family) css.push(`font-family:'${family}', sans-serif`);
  if (style.textSizePt && style.textSizePt > 0) css.push(`font-size:${round(style.textSizePt, 2)}pt`);
  const color = colorFromStyle(style, quill, palette);
  if (color) css.push(`color:${color}`);
  if (style.bold) css.push("font-weight:700");
  if (style.italic) css.push("font-style:italic");
  if (style.underline) css.push("text-decoration:underline");
  if (style.superSubType === 1) css.push("vertical-align:super;font-size:0.72em");
  else if (style.superSubType === 2) css.push("vertical-align:sub;font-size:0.72em");
  if (style.allCaps) css.push("text-transform:uppercase");
  else if (style.smallCaps) css.push("font-variant:small-caps");
  return css.join(";");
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
  return name
    .replace(/^@/, "")
    .replace(/[\u0000-\u001f\u007f"'\\<>;{}()]/g, "")
    .trim();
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

/**
 * Translate Publisher's wrap fields into the shared model. Field 4 is the
 * wrap mode (0x100 None, 0x103 or absent Square); field 5 picks a side
 * (0x101 Left, 0x102 Right, 0x103 Largest, otherwise Both). Distances come
 * from the Escher properties in EMU.
 */
function wrapFor(shapeInfo: ShapeInfo | undefined, esc: EscherShape | undefined): WrapStyle {
  const raw = shapeInfo?.wrapTypeRaw ?? null;
  if (raw === 0x100) return { ...NO_WRAP };
  const sideRaw = shapeInfo?.wrapSideRaw ?? null;
  const sides: WrapSides =
    sideRaw === 0x101 ? "left" : sideRaw === 0x102 ? "right" : sideRaw === 0x103 ? "largest" : "both";
  const d = esc?.wrapDistancesEmu;
  return {
    mode: "square",
    sides,
    left: Math.max(0, (d?.left ?? 0) / EMU_PER_POINT),
    top: Math.max(0, (d?.top ?? 0) / EMU_PER_POINT),
    right: Math.max(0, (d?.right ?? 0) / EMU_PER_POINT),
    bottom: Math.max(0, (d?.bottom ?? 0) / EMU_PER_POINT),
  };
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

/**
 * A picture is drawn at two pixels per point, which is sharp on screen and in
 * print, and capped so a large picture does not fill the document's memory.
 */
function picturePixels(w: number, h: number): number {
  return Math.round(Math.min(1024, Math.max(64, Math.max(w, h) * 2)));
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

/** One line for a report, without a stack from a minified bundle. */
function oneLineError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0].trim() || "no message";
}

/** A frame position the report can point at, in inches from the page corner. */
function frameLocation(x: number, y: number, w: number, h: number): string {
  const inch = (value: number) => round(value / 72, 1);
  return `frame at ${inch(x)}, ${inch(y)} in (${inch(w)} × ${inch(h)} in)`;
}

/**
 * Measures the frame with the same engine as the editor and both exporters,
 * including shrink-to-fit. A frame that still overflows at the smallest size
 * loses lines on screen and in print, so record both cases instead of letting
 * the change pass unmentioned.
 */
function fitIssue(obj: TextObject, pageNo: number, exclusions = [] as import("../textWrap").WrapExclusion[]): PubIssue | null {
  const fit = textFit(obj, exclusions);
  if (!fit || (fit.scale >= 0.98 && !fit.clipped)) return null;
  return {
    page: pageNo,
    where: frameLocation(obj.x, obj.y, obj.w, obj.h),
    objectId: obj.id,
    tag: fit.clipped ? "text-clipped" : "text-shrunk",
    detail: fit.clipped
      ? `Text still needs ${Math.ceil(fit.needed)} pt at ${Math.round(fit.scale * 100)}% of its set size; the frame holds ${Math.floor(fit.available)} pt, so the rest is clipped.`
      : `Text was shrunk to ${Math.round(fit.scale * 100)}% of its set size to fit the frame.`,
  };
}

/**
 * Cells run through the same shrink-to-fit as a frame, so a cell that shrinks
 * or clips must reach the report too. One note per table keeps it readable.
 */
function tableFitIssue(obj: TableObject, pageNo: number): PubIssue | null {
  let shrunk = 0;
  let clipped = 0;
  let smallest = 1;
  for (const cell of cellObjects(obj)) {
    const fit = textFit(cell);
    if (!fit) continue;
    if (fit.clipped) clipped += 1;
    else if (fit.scale < 0.98) shrunk += 1;
    if (fit.scale < smallest) smallest = fit.scale;
  }
  if (!shrunk && !clipped) return null;
  const parts: string[] = [];
  if (shrunk) {
    parts.push(
      `${shrunk} of ${obj.cells.length} cells were shrunk to fit, down to ${Math.round(smallest * 100)}% of the set size`,
    );
  }
  if (clipped) parts.push(`${clipped} still clip their text`);
  return {
    page: pageNo,
    where: frameLocation(obj.x, obj.y, obj.w, obj.h),
    objectId: obj.id,
    tag: "table-text",
    detail: `Table text: ${parts.join("; ")}.`,
  };
}

function textFit(obj: TextObject, exclusions: import("../textWrap").WrapExclusion[] = []): { scale: number; needed: number; available: number; clipped: boolean } | null {
  if (typeof document === "undefined") return null;
  const paragraphs = parseRichText(obj.html, obj.style.align);
  const metrics = objectTextMetrics(obj);
  const fitted = fitText(paragraphs, obj, metrics.colW, metrics.columns, metrics.boxH, undefined, exclusions);
  if (!fitted.clipped && fitted.scale === 1) return null;
  return {
    scale: fitted.scale,
    needed: fitted.layout.maxColumnHeight,
    available: metrics.boxH,
    clipped: fitted.clipped,
  };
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

interface FlowFrame {
  seqNum: number;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  style: TextStyle;
}

interface FlowRun {
  text: string;
  css: string;
  font: string;
  size: number;
}

type FlowTokenKind = "word" | "space" | "hard";

interface FlowToken {
  text: string;
  run: FlowRun;
  start: number;
  end: number;
  kind: FlowTokenKind;
}

interface FlowParagraph {
  runs: FlowRun[];
  tokens: FlowToken[];
  align: Align;
  spaceBefore: number;
  spaceAfter: number;
  lineHeightFactor: number;
  lineHeightPt: number | null;
  firstLineIndent: number;
  leftIndent: number;
  rightIndent: number;
  bullet: string;
  bulletFont: string;
  defaultSize: number;
}

interface FlowLine {
  start: number;
  end: number;
  height: number;
  /** True when this is the paragraph's final line. */
  last: boolean;
  /** True only when this line starts the paragraph, not a continuation. */
  first: boolean;
  nextTokenIndex: number;
}

interface FlowChunk {
  paragraph: FlowParagraph;
  start: number;
  end: number;
  first: boolean;
  last: boolean;
}

/**
 * Publisher links text frames by giving them the same story id. Group those
 * frames, order them the way a reader meets them, and flow the story across
 * them once, so columns continue the text instead of each repeating it.
 */
function buildFlows(
  contents: ContentsResult,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
  escher: EscherResult,
  pageSeqNums: number[],
  childrenOf: Map<number, EscherElement[]>,
  pageW: number,
  pageH: number,
  fonts: Set<string>,
  issues: PubIssue[],
): Map<number, string> {
  const pageOf = new Map<number, number>();
  const visit = (seq: number, page: number) => {
    if (pageOf.has(seq)) return;
    pageOf.set(seq, page);
    for (const child of childrenOf.get(seq) ?? []) {
      if (child.seqNum != null) visit(child.seqNum, page);
    }
  };
  pageSeqNums.forEach((seqNum, page) => {
    const info = contents.pages.get(seqNum);
    for (const seq of info?.shapeSeqNums ?? []) visit(seq, page);
  });

  const chains = new Map<number, number[]>();
  for (const [seq, info] of contents.shapeInfos) {
    if (info.textId == null || !pageOf.has(seq)) continue;
    const list = chains.get(info.textId);
    if (list) list.push(seq);
    else chains.set(info.textId, [seq]);
  }

  const html = new Map<number, string>();
  for (const [textId, seqs] of chains) {
    if (seqs.length < 2) continue;
    const story = quill.texts.get(textId);
    if (!story) continue;
    const frames: FlowFrame[] = [];
    for (const seq of seqs) {
      const info = contents.shapeInfos.get(seq);
      if (!info) continue;
      const esc = escher.shapes.get(seq);
      const rect = geometry(esc, info, pageW, pageH);
      if (!rect) continue;
      frames.push({
        seqNum: seq,
        page: pageOf.get(seq) ?? 0,
        ...rect,
        style: textStyleFor(info, esc, story, quill, palette, fonts),
      });
    }
    if (frames.length < 2) continue;
    frames.sort(
      (a, b) => a.page - b.page || a.y - b.y || a.x - b.x || a.seqNum - b.seqNum,
    );
    if (frames.length > MAX_LINKED_FRAMES) {
      const firstCut = frames[MAX_LINKED_FRAMES];
      issues.push({
        page: (pageOf.get(firstCut.seqNum) ?? 0) + 1,
        where: frameLocation(firstCut.x, firstCut.y, firstCut.w, firstCut.h),
        detail: `A linked text chain of ${frames.length} frames was cut to ${MAX_LINKED_FRAMES}; its remaining frames are left empty.`,
      });
      // Explicit empties, or the frames past the cap would show the whole story.
      for (const frame of frames.slice(MAX_LINKED_FRAMES)) html.set(frame.seqNum, "");
      frames.length = MAX_LINKED_FRAMES;
    }
    const flow = flowStory(story, quill, palette, frames, fonts);
    frames.forEach((frame, index) => html.set(frame.seqNum, flow.html[index] ?? ""));
  }
  return html;
}

function flowStory(
  story: Story,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
  frames: FlowFrame[],
  fonts: Set<string>,
): { html: string[] } {
  const paragraphs = resolveFlowParagraphs(story, quill, palette, frames[0].style, fonts);
  if (!paragraphs.length) return { html: frames.map(() => "") };

  const ctx = metricsContext();
  const out: string[] = [];
  let pIndex = 0;
  let tokenIndex = 0;

  for (let f = 0; f < frames.length; f++) {
    const capacity = flowCapacity(frames[f]);
    const chunks: FlowChunk[] = [];
    let used = 0;

    while (pIndex < paragraphs.length) {
      const paragraph = paragraphs[pIndex];
      const lines = wrapFlowParagraph(paragraph, tokenIndex, capacity.colW, ctx);
      if (!lines.length) {
        pIndex += 1;
        tokenIndex = 0;
        continue;
      }

      let consumed = 0;
      while (consumed < lines.length) {
        const line = lines[consumed];
        const before = line.first ? paragraph.spaceBefore : 0;
        const after = line.last ? paragraph.spaceAfter : 0;
        if (used > 0 && used + before + line.height + after > capacity.height) break;
        used += before + line.height + after;
        consumed += 1;
      }
      if (!consumed) break;

      const firstLine = lines[0];
      const lastLine = lines[consumed - 1];
      chunks.push({
        paragraph,
        start: firstLine.start,
        end: lastLine.end,
        first: firstLine.first,
        last: lastLine.last,
      });
      tokenIndex = lastLine.nextTokenIndex;
      if (lastLine.last) {
        pIndex += 1;
        tokenIndex = 0;
      }
      if (used >= capacity.height) break;
    }

    out.push(renderFlowFrame(chunks));
    if (pIndex >= paragraphs.length) break;
  }

  if (pIndex < paragraphs.length && out.length) {
    out[out.length - 1] += renderFlowRemainder(paragraphs, pIndex, tokenIndex);
  }
  return { html: out };
}

function flowCapacity(frame: FlowFrame): { colW: number; height: number } {
  const padding = frame.style.padding;
  const boxW = Math.max(8, frame.w - padding * 2);
  const boxH = Math.max(8, frame.h - padding * 2);
  const columns = Math.max(1, Math.min(6, frame.style.columns || 1));
  const gap = frame.style.columnGap || 0;
  const colW = columns > 1 ? Math.max(20, (boxW - gap * (columns - 1)) / columns) : boxW;
  return { colW, height: boxH * columns };
}

function resolveFlowParagraphs(
  story: Story,
  quill: QuillResult,
  palette: { r: number; g: number; b: number }[],
  base: TextStyle,
  fonts: Set<string>,
): FlowParagraph[] {
  const out: FlowParagraph[] = [];
  for (const para of story.paragraphs) {
    const paraStyle = { ...defaultParagraphStyle(quill, para.style), ...para.style };
    const defaultChar = defaultCharacterStyle(quill, para.style);
    const runs: FlowRun[] = [];
    for (const span of para.spans) {
      const style = { ...defaultChar, ...span.style };
      // A cell separator must never reach ordinary flowed text.
      const text = span.text.replace(/\r/g, "").replace(/\n+$/g, "").replace(/\u000f/g, "");
      if (!text) continue;
      const fontName = cleanFontName(style.fontIndex != null ? quill.fonts[style.fontIndex] : undefined);
      if (fontName) fonts.add(fontName);
      const family = fontName || base.fontFamily;
      const size = style.textSizePt && style.textSizePt > 0 ? style.textSizePt : base.fontSize;
      const font = `${style.italic ? "italic " : ""}${style.bold ? "700 " : ""}${size}px ${fontStack(family)}`;
      runs.push({
        text,
        css: characterCss(style, fontName, quill, palette),
        font,
        size,
      });
    }
    if (!runs.length) continue;

    const spaceBefore = emuToPoints(paraStyle.spaceBeforeEmu);
    const spaceAfter = emuToPoints(paraStyle.spaceAfterEmu);
    const firstLine = emuToPoints(paraStyle.firstLineIndentEmu);
    const left = emuToPoints(paraStyle.leftIndentEmu);
    const right = emuToPoints(paraStyle.rightIndentEmu);
    const linePt = paraStyle.lineSpacingPt;
    const multiple = paraStyle.lineSpacingMultiple;

    out.push({
      runs,
      tokens: tokenizeFlowParagraph(runs),
      align: alignFromPublisher(paraStyle.align) ?? base.align,
      spaceBefore: spaceBefore > 0.01 && spaceBefore < 144 ? spaceBefore : 0,
      spaceAfter: spaceAfter > 0.01 && spaceAfter < 144 ? spaceAfter : 0,
      lineHeightFactor: multiple && multiple > 0.5 && multiple < 5 ? multiple : base.lineHeight,
      lineHeightPt: linePt && linePt > 1 && linePt < 400 ? linePt : null,
      firstLineIndent:
        Math.abs(firstLine) > 0.01 && Math.abs(firstLine) < 288 ? firstLine : 0,
      leftIndent: left > 0.01 && left < 288 ? left : 0,
      rightIndent: right > 0.01 && right < 288 ? right : 0,
      bullet: paraStyle.bulletChar ? "\u2022 " : "",
      bulletFont: `${base.italic ? "italic " : ""}${base.bold ? "700 " : ""}${base.fontSize}px ${fontStack(base.fontFamily)}`,
      defaultSize: base.fontSize,
    });
  }
  return out;
}

function tokenizeFlowParagraph(runs: FlowRun[]): FlowToken[] {
  const tokens: FlowToken[] = [];
  let offset = 0;
  for (const run of runs) {
    const text = run.text;
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "\n") {
        tokens.push({ text: "\n", run, start: offset + i, end: offset + i + 1, kind: "hard" });
        i += 1;
        continue;
      }
      if (/\s/.test(ch)) {
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j]) && text[j] !== "\n") j += 1;
        tokens.push({ text: text.slice(i, j), run, start: offset + i, end: offset + j, kind: "space" });
        i = j;
        continue;
      }
      let j = i + 1;
      while (j < text.length && !/\s/.test(text[j])) j += 1;
      tokens.push({ text: text.slice(i, j), run, start: offset + i, end: offset + j, kind: "word" });
      i = j;
    }
    offset += text.length;
  }
  return tokens;
}

function measureFlowText(
  ctx: CanvasRenderingContext2D | null,
  text: string,
  font: string,
  size: number,
): number {
  if (!ctx) return text.length * size * 0.5;
  ctx.font = font;
  setCanvasLetterSpacing(ctx, 0);
  return ctx.measureText(text).width;
}

/**
 * Wraps from a token index so a paragraph split across frames can continue at
 * the next frame's width. Soft breaks are left as spaces; the editor re-wraps
 * the fragment naturally.
 */
function wrapFlowParagraph(
  paragraph: FlowParagraph,
  startToken: number,
  colW: number,
  ctx: CanvasRenderingContext2D | null,
): FlowLine[] {
  const tokens = paragraph.tokens;
  const available = Math.max(20, colW - paragraph.leftIndent - paragraph.rightIndent);
  const lines: FlowLine[] = [];
  let index = startToken;
  let firstLine = true;

  while (index < tokens.length) {
    const limit = Math.max(
      20,
      available - (firstLine && startToken === 0 ? paragraph.firstLineIndent : 0),
    );
    let width = 0;
    let start = -1;
    let end = -1;
    let maxSize = paragraph.defaultSize;
    let consumed = false;

    if (firstLine && startToken === 0 && paragraph.bullet) {
      width = measureFlowText(ctx, paragraph.bullet, paragraph.bulletFont, paragraph.defaultSize);
      start = 0;
      end = 0;
    }

    while (index < tokens.length) {
      const token = tokens[index];
      if (token.kind === "hard") {
        if (start < 0) {
          start = token.start;
          end = token.start;
        }
        index += 1;
        consumed = true;
        break;
      }
      const tokenWidth = measureFlowText(ctx, token.text, token.run.font, token.run.size);
      if (token.kind === "space") {
        if (start < 0) {
          index += 1;
          continue;
        }
        if (width + tokenWidth <= limit) {
          width += tokenWidth;
          end = token.end;
          maxSize = Math.max(maxSize, token.run.size);
          index += 1;
          consumed = true;
          continue;
        }
        // Keep the space with this line so words do not merge when the
        // fragment is re-wrapped by the editor.
        end = token.end;
        index += 1;
        consumed = true;
        break;
      }
      if (start < 0) {
        start = token.start;
        end = token.end;
        width = tokenWidth;
        maxSize = Math.max(maxSize, token.run.size);
        index += 1;
        consumed = true;
        continue;
      }
      if (width + tokenWidth <= limit) {
        width += tokenWidth;
        end = token.end;
        maxSize = Math.max(maxSize, token.run.size);
        index += 1;
        consumed = true;
        continue;
      }
      break;
    }

    if (!consumed && start < 0) break;
    const last = index >= tokens.length;
    lines.push({
      start: start < 0 ? 0 : start,
      end: end < 0 ? 0 : end,
      height:
        paragraph.lineHeightPt ?? Math.max(paragraph.defaultSize, maxSize) * paragraph.lineHeightFactor,
      last,
      first: firstLine && startToken === 0,
      nextTokenIndex: index,
    });
    firstLine = false;
    if (last) break;
  }

  return lines;
}

function renderFlowFrame(chunks: FlowChunk[]): string {
  return chunks
    .map((chunk) => {
      const paragraph = chunk.paragraph;
      const css = flowParagraphCss(paragraph, chunk.first, chunk.last);
      const bullet = chunk.first ? paragraph.bullet : "";
      const body = `${escapeHtml(bullet)}${paragraphSlice(paragraph, chunk.start, chunk.end)}`;
      return `<p style="${escapeHtml(css)}">${body || "<br>"}</p>`;
    })
    .join("");
}

function flowParagraphCss(paragraph: FlowParagraph, first: boolean, last: boolean): string {
  const css = ["margin:0", `text-align:${paragraph.align}`];
  if (first && paragraph.spaceBefore > 0) {
    css.push(`margin-top:${round(paragraph.spaceBefore, 2)}pt`);
  }
  if (last && paragraph.spaceAfter > 0) {
    css.push(`margin-bottom:${round(paragraph.spaceAfter, 2)}pt`);
  }
  if (paragraph.lineHeightPt) {
    css.push(`line-height:${round(paragraph.lineHeightPt, 2)}pt`);
  } else {
    css.push(`line-height:${round(paragraph.lineHeightFactor, 3)}`);
  }
  if (first && Math.abs(paragraph.firstLineIndent) > 0.01) {
    css.push(`text-indent:${round(paragraph.firstLineIndent, 2)}pt`);
  }
  if (paragraph.leftIndent > 0) css.push(`margin-left:${round(paragraph.leftIndent, 2)}pt`);
  if (paragraph.rightIndent > 0) css.push(`margin-right:${round(paragraph.rightIndent, 2)}pt`);
  return css.join(";");
}

function paragraphSlice(paragraph: FlowParagraph, start: number, end: number): string {
  const parts: string[] = [];
  let offset = 0;
  for (const run of paragraph.runs) {
    const runStart = offset;
    const runEnd = offset + run.text.length;
    offset = runEnd;
    const from = Math.max(start, runStart);
    const to = Math.min(end, runEnd);
    if (to <= from) continue;
    const text = run.text.slice(from - runStart, to - runStart);
    if (!text) continue;
    const safe = escapeHtml(text).replace(/\n/g, "<br>");
    parts.push(run.css ? `<span style="${escapeHtml(run.css)}">${safe}</span>` : safe);
  }
  return parts.join("");
}

function renderFlowRemainder(
  paragraphs: FlowParagraph[],
  pIndex: number,
  tokenIndex: number,
): string {
  const parts: string[] = [];
  for (let index = pIndex; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs[index];
    const start = index === pIndex ? (paragraph.tokens[tokenIndex]?.start ?? 0) : 0;
    const end = paragraph.runs.reduce((sum, run) => sum + run.text.length, 0);
    if (end <= start) continue;
    const atStart = index !== pIndex || tokenIndex === 0;
    const css = flowParagraphCss(paragraph, atStart, index === paragraphs.length - 1);
    const bullet = atStart ? paragraph.bullet : "";
    const body = `${escapeHtml(bullet)}${paragraphSlice(paragraph, start, end)}`;
    if (body) parts.push(`<p style="${escapeHtml(css)}">${body}</p>`);
  }
  return parts.join("");
}
