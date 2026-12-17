import {
  DEFAULT_SHADOW,
  DEFAULT_TEXT_STYLE,
  NO_FILL,
  NO_STROKE,
  NO_WRAP,
  type Doc,
  type FillStyle,
  type ImageObject,
  type Margins,
  type Page,
  type SceneObject,
  type ShapeKind,
  type ShapeObject,
  type StrokeStyle,
  type TableCell,
  type TableObject,
  type TextObject,
} from "./types";

let counter = 0;

export function uid(prefix = "o"): string {
  counter += 1;
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${counter}_${rand}`;
}

export const DEFAULT_MARGINS: Margins = { top: 54, right: 54, bottom: 54, left: 54 };

export function createDoc(opts: Partial<Doc> & { w?: number; h?: number } = {}): Doc {
  const pageW = opts.w ?? opts.pageW ?? 612;
  const pageH = opts.h ?? opts.pageH ?? 792;
  return {
    version: 1,
    title: opts.title ?? "Untitled publication",
    pageW,
    pageH,
    margins: opts.margins ?? { ...DEFAULT_MARGINS },
    pageBackground: opts.pageBackground ?? "#ffffff",
    pages: opts.pages ?? [createPage("Page 1")],
    guidesV: opts.guidesV ?? [],
    guidesH: opts.guidesH ?? [],
  };
}

export function createPage(name: string, objects: SceneObject[] = []): Page {
  return { id: uid("pg"), name, objects, background: "" };
}

export function textObject(partial: Partial<TextObject> & { html?: string }): TextObject {
  const style = { ...DEFAULT_TEXT_STYLE, ...(partial.style ?? {}) };
  return {
    id: uid("tx"),
    kind: "text",
    name: partial.name ?? "Text Box",
    x: 60,
    y: 60,
    w: 260,
    h: 100,
    rotation: 0,
    opacity: 1,
    locked: false,
    shadow: { ...DEFAULT_SHADOW },
    wrap: { ...NO_WRAP },
    wrapAround: true,
    html: partial.html ?? "<p>Type something</p>",
    fill: { ...NO_FILL },
    stroke: { ...NO_STROKE },
    radius: 0,
    ...partial,
    // Always a complete style: a partial or missing one must not drop the
    // defaults that every renderer reads.
    style: { ...style, ...(partial.style ?? {}) },
  };
}

export function shapeObject(partial: Partial<ShapeObject> & { shape?: ShapeKind }): ShapeObject {
  return {
    id: uid("sh"),
    kind: "shape",
    name: partial.name ?? "Shape",
    x: 80,
    y: 80,
    w: 180,
    h: 120,
    rotation: 0,
    opacity: 1,
    locked: false,
    shadow: { ...DEFAULT_SHADOW },
    wrap: { ...NO_WRAP },
    shape: partial.shape ?? "rect",
    fill: partial.fill ?? { type: "solid", color: "#e8dfd0", color2: "#c2571f", angle: 45 },
    stroke: partial.stroke ?? { ...NO_STROKE },
    radius: 12,
    label: "",
    ...partial,
  };
}

export function tableObject(
  partial: Partial<TableObject> & { columns: number[]; rows: number[]; cells: TableCell[] },
): TableObject {
  return {
    id: uid("tb"),
    kind: "table",
    name: partial.name ?? "Table",
    x: 60,
    y: 60,
    w: 300,
    h: 120,
    rotation: 0,
    opacity: 1,
    locked: false,
    shadow: { ...DEFAULT_SHADOW },
    wrap: { ...NO_WRAP },
    fill: { ...NO_FILL },
    stroke: { ...NO_STROKE },
    radius: 0,
    ...partial,
  };
}

export function imageObject(partial: Partial<ImageObject> & { src: string }): ImageObject {
  return {
    id: uid("im"),
    kind: "image",
    name: partial.name ?? "Picture",
    x: 100,
    y: 100,
    w: 240,
    h: 180,
    rotation: 0,
    opacity: 1,
    locked: false,
    shadow: { ...DEFAULT_SHADOW },
    wrap: { ...NO_WRAP },
    fit: "cover",
    radius: 0,
    stroke: { ...NO_STROKE },
    ...partial,
  };
}

export function cloneDoc(doc: Doc): Doc {
  return JSON.parse(JSON.stringify(doc)) as Doc;
}

export function pageIndexOf(doc: Doc, id: string): number {
  return doc.pages.findIndex((p) => p.id === id);
}

export function allObjects(doc: Doc): SceneObject[] {
  return doc.pages.flatMap((p) => p.objects);
}

export function findObject(doc: Doc, id: string): SceneObject | undefined {
  for (const page of doc.pages) {
    const obj = page.objects.find((o) => o.id === id);
    if (obj) return obj;
  }
  return undefined;
}

export function pageOfObject(doc: Doc, id: string): Page | undefined {
  return doc.pages.find((p) => p.objects.some((o) => o.id === id));
}

export function filterObject<T extends SceneObject>(obj: SceneObject, kind: T["kind"]): T | null {
  return obj.kind === kind ? (obj as T) : null;
}

export function solid(color: string): FillStyle {
  return { type: "solid", color, color2: color, angle: 45 };
}

export function stroke(color: string, width = 1, dash: StrokeStyle["dash"] = "solid"): StrokeStyle {
  return { enabled: true, color, width, dash };
}

export function plainDoc(title: string, w = 612, h = 792): Doc {
  return createDoc({ title, w, h, pages: [createPage("Page 1")] });
}

/* ------------------------------------------------------------------ */
/* Starter publications                                                */
/* ------------------------------------------------------------------ */

const FLYER_BODY =
  "<p>Two blocks of riverside warehouses, forty makers, and a kitchen court that runs until the lights go out. Bring a tote, bring a friend, tip the band.</p>";

function flyer(): Doc {
  const doc = createDoc({
    title: "Night Market — event flyer",
    pageBackground: "#11201d",
    margins: { top: 48, right: 48, bottom: 48, left: 48 },
  });
  const page = doc.pages[0];
  page.objects.push(
    shapeObject({
      shape: "ellipse",
      x: 352,
      y: -96,
      w: 340,
      h: 340,
      name: "Sun disc",
      fill: { type: "gradient", color: "#f2a43a", color2: "#c2401c", angle: 135 },
      opacity: 0.95,
    }),
    shapeObject({
      shape: "line",
      x: 48,
      y: 352,
      w: 516,
      h: 0,
      name: "Rule",
      fill: { ...NO_FILL },
      stroke: stroke("#f4ede1", 1.5),
    }),
    textObject({
      x: 48,
      y: 58,
      w: 300,
      h: 22,
      name: "Eyebrow",
      html: "<p>SATURDAY · SEPTEMBER 14 · 6–11 PM</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 9.5,
        color: "#f2b56b",
        letterSpacing: 1.6,
        padding: 0,
      },
    }),
    textObject({
      x: 44,
      y: 92,
      w: 460,
      h: 220,
      name: "Headline",
      html: "<p>NIGHT</p><p>MARKET</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Archivo Black",
        fontSize: 82,
        color: "#f7f1e6",
        lineHeight: 0.92,
        padding: 0,
        letterSpacing: -1,
      },
    }),
    textObject({
      x: 48,
      y: 322,
      w: 400,
      h: 26,
      name: "Subhead",
      html: "<p><i>Food trucks, makers &amp; late-night music under the string lights.</i></p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 14,
        color: "#cfdad3",
        padding: 0,
      },
    }),
    shapeObject({
      shape: "roundRect",
      x: 48,
      y: 386,
      w: 206,
      h: 104,
      name: "Vendors card",
      radius: 6,
      fill: solid("#f4ede1"),
    }),
    textObject({
      x: 66,
      y: 400,
      w: 174,
      h: 76,
      name: "Vendors",
      html:
        '<p style="font-size:32pt;line-height:1">35</p><p style="font-size:9pt;letter-spacing:1.2pt">VENDORS · 4 BANDS</p>',
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Archivo Black",
        color: "#11201d",
        padding: 0,
        lineHeight: 1.05,
      },
    }),
    textObject({
      x: 48,
      y: 512,
      w: 430,
      h: 104,
      name: "Description",
      html: FLYER_BODY,
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 12.5,
        lineHeight: 1.5,
        color: "#dfe6df",
        padding: 0,
      },
    }),
    textObject({
      x: 48,
      y: 640,
      w: 300,
      h: 34,
      name: "Venue",
      html: "<p>RIVERSIDE SQUARE · PIER 4</p><p>FREE ENTRY · ALL AGES</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 9,
        letterSpacing: 1.2,
        lineHeight: 1.7,
        color: "#f2b56b",
        padding: 0,
      },
    }),
    shapeObject({
      shape: "rect",
      x: 0,
      y: 718,
      w: 612,
      h: 74,
      name: "Footer band",
      fill: solid("#f2a43a"),
    }),
    textObject({
      x: 48,
      y: 738,
      w: 420,
      h: 34,
      name: "Footer",
      html: "<p>NIGHTMARKET.CO · @NIGHTMARKET</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Archivo Black",
        fontSize: 14,
        color: "#11201d",
        letterSpacing: 0.6,
        padding: 0,
      },
    }),
  );
  return doc;
}

const NEWS_LOREM =
  "The first frost arrived on a Tuesday, quiet enough that only the kale noticed. By the weekend the whole valley had turned, and the market tables were carrying winter squash like small orange planets. We spent the morning talking to growers about what the cold means for the season ahead.";

const NEWS_LOREM_2 =
  "What follows is a partial accounting: a list of what survived, what thrived, and what we will be eating until the turn of the year. There are recipes, too, though none of them are strict. Cook by feel. Taste as you go. Share with someone who needs it.";

function newsletter(): Doc {
  const doc = createDoc({
    title: "The Field Notes — newsletter",
    pageBackground: "#f8f4ea",
    margins: { top: 48, right: 54, bottom: 48, left: 54 },
  });
  const [p1, p2] = [doc.pages[0], createPage("Page 2")];
  doc.pages.push(p2);
  p1.objects.push(
    textObject({
      x: 54,
      y: 42,
      w: 504,
      h: 30,
      name: "Date line",
      html: "<p>VOL. 12 — NO. 4 · AUTUMN 2026 · FIELD NOTES FROM THE VALLEY</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 8,
        letterSpacing: 1.4,
        color: "#7d6b52",
        padding: 0,
      },
    }),
    textObject({
      x: 50,
      y: 66,
      w: 512,
      h: 82,
      name: "Masthead",
      html: "<p>The Field Notes</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Playfair Display",
        fontSize: 58,
        color: "#2c2a23",
        align: "center",
        padding: 0,
        lineHeight: 1,
      },
    }),
    shapeObject({
      shape: "rect",
      x: 54,
      y: 156,
      w: 504,
      h: 3,
      name: "Masthead rule",
      fill: solid("#2c2a23"),
    }),
    textObject({
      x: 54,
      y: 178,
      w: 504,
      h: 54,
      name: "Standfirst",
      html:
        "<p><i>Notes on the harvest, the people who grew it, and the long slow work of putting a field to bed.</i></p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 13,
        color: "#5a5346",
        align: "center",
        padding: 0,
      },
    }),
    textObject({
      x: 54,
      y: 246,
      w: 300,
      h: 240,
      name: "Lead story",
      html: `<p style="font-size:26pt;line-height:1.05;margin-bottom:8pt">The first frost</p><p>${NEWS_LOREM}</p>`,
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 11,
        color: "#2c2a23",
        lineHeight: 1.45,
        padding: 0,
      },
    }),
    shapeObject({
      shape: "rect",
      x: 380,
      y: 246,
      w: 178,
      h: 150,
      name: "Photo frame",
      fill: { type: "gradient", color: "#c8b78f", color2: "#8a795a", angle: 120 },
      stroke: stroke("#2c2a23", 1),
    }),
    textObject({
      x: 380,
      y: 404,
      w: 178,
      h: 30,
      name: "Caption",
      html: "<p>Rows seven and eight, the morning after the cold.</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 8,
        italic: true,
        color: "#6d6455",
        padding: 0,
        lineHeight: 1.3,
      },
    }),
    shapeObject({
      shape: "line",
      x: 54,
      y: 512,
      w: 504,
      h: 0,
      name: "Divider",
      fill: { ...NO_FILL },
      stroke: stroke("#b9ac94", 0.8),
    }),
    textObject({
      x: 54,
      y: 530,
      w: 300,
      h: 200,
      name: "Second story",
      html: `<p style="font-size:15pt;line-height:1.2;margin-bottom:6pt">What we ate, and what we kept</p><p>${NEWS_LOREM_2}</p>`,
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 10,
        color: "#2c2a23",
        lineHeight: 1.45,
        padding: 0,
      },
    }),
    shapeObject({
      shape: "roundRect",
      x: 380,
      y: 530,
      w: 178,
      h: 178,
      name: "Sidebar",
      radius: 2,
      fill: solid("#e9dfc9"),
    }),
    textObject({
      x: 396,
      y: 546,
      w: 146,
      h: 148,
      name: "Sidebar text",
      html:
        '<p style="font-size:8pt;letter-spacing:1.2pt;margin-bottom:6pt">IN THE PANTRY</p><p style="font-size:10pt;line-height:1.5">Squash · leeks · quince · chicories · the last of the tomatoes, ripened on the sill · walnuts · a jar of honey from the hives by the barn</p>',
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 9,
        color: "#413c31",
        padding: 0,
        lineHeight: 1.5,
      },
    }),
    textObject({
      x: 54,
      y: 742,
      w: 504,
      h: 16,
      name: "Folio",
      html: "<p>THE FIELD NOTES · 1</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 7.5,
        letterSpacing: 1.2,
        color: "#8a7c64",
        padding: 0,
      },
    }),
  );

  p2.objects.push(
    textObject({
      x: 54,
      y: 54,
      w: 504,
      h: 20,
      name: "Kicker",
      html: "<p>CONTINUED FROM PAGE ONE</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 8,
        letterSpacing: 1.4,
        color: "#7d6b52",
        padding: 0,
      },
    }),
    textObject({
      x: 54,
      y: 86,
      w: 504,
      h: 80,
      name: "Page 2 title",
      html: "<p>A short list of things worth keeping</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Playfair Display",
        fontSize: 34,
        color: "#2c2a23",
        padding: 0,
        lineHeight: 1.1,
      },
    }),
    textObject({
      x: 54,
      y: 168,
      w: 504,
      h: 380,
      name: "Columns",
      html: `<p>${NEWS_LOREM} ${NEWS_LOREM_2}</p><p>${NEWS_LOREM_2} ${NEWS_LOREM}</p>`,
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Source Serif 4",
        fontSize: 10.5,
        color: "#2c2a23",
        lineHeight: 1.5,
        columns: 2,
        columnGap: 22,
        align: "justify",
        padding: 0,
      },
    }),
    textObject({
      x: 54,
      y: 742,
      w: 504,
      h: 16,
      name: "Folio",
      html: "<p>THE FIELD NOTES · 2</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 7.5,
        letterSpacing: 1.2,
        color: "#8a7c64",
        padding: 0,
      },
    }),
  );
  return doc;
}

function businessCard(): Doc {
  const doc = createDoc({
    title: "Business card",
    pageW: 252,
    pageH: 144,
    pageBackground: "#f6f1e7",
    margins: { top: 12, right: 14, bottom: 12, left: 14 },
  });
  const page = doc.pages[0];
  page.objects.push(
    shapeObject({
      shape: "rect",
      x: 0,
      y: 0,
      w: 8,
      h: 144,
      name: "Spine",
      fill: solid("#c2571f"),
    }),
    textObject({
      x: 26,
      y: 24,
      w: 190,
      h: 34,
      name: "Name",
      html: "<p>Elena Marsh</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Playfair Display",
        fontSize: 20,
        color: "#24211b",
        padding: 0,
        lineHeight: 1.1,
      },
    }),
    textObject({
      x: 26,
      y: 58,
      w: 190,
      h: 16,
      name: "Role",
      html: "<p>BOOK DESIGN &amp; TYPESETTING</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Space Mono",
        fontSize: 6.5,
        letterSpacing: 1.4,
        color: "#8a6a4f",
        padding: 0,
      },
    }),
    shapeObject({
      shape: "line",
      x: 26,
      y: 82,
      w: 60,
      h: 0,
      name: "Rule",
      fill: { ...NO_FILL },
      stroke: stroke("#c2571f", 1.4),
    }),
    textObject({
      x: 26,
      y: 92,
      w: 200,
      h: 40,
      name: "Contact",
      html:
        "<p>elena@marshpress.studio</p><p>+1 415 555 0134 · marshpress.studio</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Inter",
        fontSize: 7.5,
        color: "#4c463c",
        padding: 0,
        lineHeight: 1.6,
      },
    }),
    shapeObject({
      shape: "ellipse",
      x: 196,
      y: 92,
      w: 34,
      h: 34,
      name: "Mark",
      fill: { ...NO_FILL },
      stroke: stroke("#24211b", 1),
    }),
    textObject({
      x: 200,
      y: 101,
      w: 26,
      h: 16,
      name: "Initials",
      html: "<p>EM</p>",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontFamily: "Playfair Display",
        fontSize: 8,
        color: "#24211b",
        align: "center",
        padding: 0,
      },
    }),
  );
  return doc;
}

export interface Template {
  id: string;
  name: string;
  blurb: string;
  swatch: string;
  size: string;
  build: () => Doc;
  pageW: number;
  pageH: number;
}

export const TEMPLATES: Template[] = [
  {
    id: "flyer",
    name: "Event flyer",
    blurb: "Bold display type, a warm gradient, and a details block — ready for a date change.",
    swatch: "linear-gradient(135deg,#11201d 55%, #f2a43a 55%)",
    size: "Letter · portrait",
    build: flyer,
    pageW: 612,
    pageH: 792,
  },
  {
    id: "newsletter",
    name: "Newsletter",
    blurb: "A two-page serif newsletter with a masthead, columns, and a pantry sidebar.",
    swatch: "linear-gradient(135deg,#d9c9a5 55%, #2c2a23 55%)",
    size: "Letter · 2 pages",
    build: newsletter,
    pageW: 612,
    pageH: 792,
  },
  {
    id: "card",
    name: "Business card",
    blurb: "A small, quiet card: warm paper, a terracotta spine, and one good serif.",
    swatch: "linear-gradient(135deg,#f6f1e7 60%, #c2571f 60%)",
    size: "3.5 × 2 in",
    build: businessCard,
    pageW: 252,
    pageH: 144,
  },
];
