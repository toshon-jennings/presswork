import { createDoc, createPage, shapeObject, solid, stroke, textObject } from "./doc";
import { DEFAULT_TEXT_STYLE, NO_FILL, type Doc, type SceneObject, type ShapeObject, type TextStyle } from "./types";

type Box = [x: number, y: number, w: number, h: number];

const text = (name: string, [x, y, w, h]: Box, html: string, style: Partial<TextStyle>, rotation = 0) =>
  textObject({ name, x, y, w, h, html, rotation, style: { ...DEFAULT_TEXT_STYLE, padding: 0, ...style } });

const shape = (name: string, kind: ShapeObject["shape"], [x, y, w, h]: Box, color: string, rotation = 0) =>
  shapeObject({ name, shape: kind, x, y, w, h, rotation, radius: 0, fill: solid(color) });

const border = (name: string, [x, y, w, h]: Box, color: string, width: number, fill: string) =>
  shapeObject({ name, shape: "rect", x, y, w, h, radius: 0, fill: solid(fill), stroke: stroke(color, width) });

const publication = (title: string, pageBackground: string, objects: SceneObject[], w = 612, h = 792): Doc =>
  createDoc({ title, pageBackground, w, h, pages: [createPage("Page 1", objects)] });

const COMIC = "Comic Sans MS";

/* ------------------------------------------------------------------ */
/* Print Shop '97                                                      */
/* ------------------------------------------------------------------ */

function garageSale(): Doc {
  const list = { fontFamily: COMIC, fontSize: 17, lineHeight: 1.55, color: "#1c1a5e" };
  return publication("Garage sale", "#ffe94a", [
    border("Border", [22, 22, 568, 748], "#d5201f", 9, "#ffe94a"),
    text("Headline", [40, 48, 532, 104], "<p>GARAGE</p>", { fontFamily: "Impact", fontSize: 98, lineHeight: 1, align: "center", color: "#d5201f" }),
    text("Headline 2", [40, 148, 532, 124], "<p>SALE!!!</p>", { fontFamily: "Impact", fontSize: 116, lineHeight: 1, align: "center", color: "#1c1a5e" }),
    text("When", [60, 286, 492, 34], "<p><b>Saturday, 8 AM until Gary makes an offer</b></p>", { fontFamily: COMIC, fontSize: 20, align: "center", color: "#1e1b16" }),
    text("Items, left", [62, 348, 240, 200], "<p>Fax machine (still warm)</p><p>Encyclopedia, A to M</p><p>4 beige monitors</p><p>Exercise bike, like new</p><p>Exercise bike, new</p>", list),
    text("Items, right", [330, 348, 236, 100], "<p>Cable that fits nothing</p><p>Box of the other cables</p><p>Fondue set (2 of 6 forks)</p>", list),
    shape("Starburst", "star", [368, 428, 200, 196], "#d5201f", 12),
    text("Starburst text", [418, 510, 100, 42], "<p>WOW!</p>", { fontFamily: "Impact", fontSize: 32, lineHeight: 1.1, align: "center", color: "#ffffff" }, -8),
    shape("Arrow", "arrow", [52, 612, 330, 124], "#1c1a5e"),
    text("Arrow text", [70, 652, 250, 44], "<p>THIS WAY-ISH</p>", { fontFamily: "Impact", fontSize: 36, lineHeight: 1.1, align: "center", color: "#ffe94a" }),
    text("Small print", [398, 652, 168, 60], "<p>No early birds.</p><p>You know who you are.</p>", { fontFamily: COMIC, fontSize: 14, lineHeight: 1.4, align: "center" }),
  ]);
}

function lostCat(): Doc {
  const orange = "#dd8a3a";
  const whisker = (x: number, y: number, rotation: number) =>
    shapeObject({ name: "Whisker", shape: "line", x, y, w: 58, h: 2, rotation, fill: { ...NO_FILL }, stroke: stroke("#4a2c12", 1.5) });
  const tabs = Array.from({ length: 8 }, (_, i) => i).flatMap((i): SceneObject[] => {
    const x = i * 76.5;
    // Somebody has already taken one.
    if (i === 5) return [shape("Missing tab", "rect", [x, 676, 76.5, 116], "#cfc9bd")];
    return [
      textObject({ name: `Tab ${i + 1}`, x, y: 676, w: 76.5, h: 116, html: "<p></p>", stroke: stroke("#8d877b", 1, "dash") }),
      text(`Tab ${i + 1} text`, [x - 13.75, 712, 104, 44], "<p><b>KERNING</b></p><p>555-0197</p>", { fontFamily: "Arial", fontSize: 14, lineHeight: 1.35, align: "center", valign: "middle" }, 90),
    ];
  });
  return publication("Lost cat", "#ffffff", [
    text("Headline", [30, 34, 552, 112], "<p>LOST CAT</p>", { fontFamily: "Impact", fontSize: 108, lineHeight: 1, align: "center" }),
    shape("Photo background", "rect", [146, 164, 320, 256], "#cfe0ea"),
    shape("Body", "ellipse", [216, 330, 180, 90], orange),
    shape("Left ear", "triangle", [232, 196, 58, 66], orange, -16),
    shape("Right ear", "triangle", [322, 196, 58, 66], orange, 16),
    shape("Head", "ellipse", [226, 222, 160, 134], orange),
    shape("Left eye", "ellipse", [256, 264, 30, 32], "#f3f0c4"),
    shape("Right eye", "ellipse", [326, 264, 30, 32], "#f3f0c4"),
    shape("Left pupil", "ellipse", [267, 267, 8, 26], "#1e1b16"),
    shape("Right pupil", "ellipse", [337, 267, 8, 26], "#1e1b16"),
    shape("Nose", "triangle", [298, 304, 16, 11], "#8c3b3b", 180),
    whisker(188, 310, 8),
    whisker(188, 324, -8),
    whisker(366, 310, -8),
    whisker(366, 324, 8),
    text("Name", [60, 438, 492, 44], "<p><b>Answers to “Kerning.” Mostly doesn’t.</b></p>", { fontFamily: COMIC, fontSize: 24, align: "center" }),
    text("Details", [84, 490, 444, 92], "<p>Orange. Round. Last seen asleep on the good printer, where it is warm. Please do not chase him. He needs a lot of space.</p>", { fontFamily: "Times New Roman", fontSize: 18, lineHeight: 1.4, align: "center" }),
    text("Reward", [60, 598, 492, 50], "<p>REWARD: ½ REAM OF PAPER</p>", { fontFamily: "Impact", fontSize: 36, lineHeight: 1.1, align: "center", color: "#d5201f" }),
    ...tabs,
  ]);
}

function bestBoss(): Doc {
  const navy = "#1b2a5c";
  const gold = "#c4982f";
  const line = (x: number) =>
    shapeObject({ name: "Signature line", shape: "line", x, y: 508, w: 190, h: 2, fill: { ...NO_FILL }, stroke: stroke(navy, 1) });
  const caption = { fontFamily: "Times New Roman", fontSize: 13, align: "center" as const, color: navy };
  return publication("World’s Best Boss certificate", "#fdf8e6", [
    border("Outer border", [24, 24, 744, 564], navy, 10, "#fdf8e6"),
    border("Inner border", [42, 42, 708, 528], gold, 2.5, "#fdf8e6"),
    text("Certificate", [70, 78, 652, 38], "<p><i>Certificate of Achievement</i></p>", { fontFamily: "Times New Roman", fontSize: 28, align: "center", color: navy }),
    text("Title", [60, 128, 672, 90], "<p><b>World’s Best Boss</b></p>", { fontFamily: "Playfair Display", fontSize: 68, lineHeight: 1.1, align: "center", color: gold }),
    text("Presented", [70, 232, 652, 26], "<p>is hereby awarded to</p>", { ...caption, fontSize: 17 }),
    text("Name", [70, 264, 652, 54], "<p><b>YOUR BOSS’S NAME HERE</b></p>", { fontFamily: COMIC, fontSize: 34, align: "center", color: "#d5201f" }),
    text("Citation", [156, 332, 480, 64], "<p>for excellence in delegation, and for leaving at 4:30 on Fridays so that the rest of us could too</p>", { ...caption, fontSize: 18, italic: true, lineHeight: 1.4 }),
    shape("Ribbon, left", "rect", [366, 478, 22, 74], "#d5201f", 14),
    shape("Ribbon, right", "rect", [404, 478, 22, 74], "#d5201f", -14),
    shape("Seal", "ellipse", [344, 408, 104, 104], gold),
    shape("Seal star", "star", [360, 420, 72, 72], "#fdf8e6"),
    line(96),
    text("Signature", [96, 474, 190, 32], "<p><i>Everyone</i></p>", { fontFamily: "Times New Roman", fontSize: 25, lineHeight: 1.2, align: "center", color: navy }),
    text("Signature caption", [96, 514, 190, 22], "<p>Signed (it was optional)</p>", caption),
    line(506),
    text("Date", [506, 474, 190, 32], "<p><i>Friday, 4:29 PM</i></p>", { fontFamily: "Times New Roman", fontSize: 22, lineHeight: 1.2, align: "center", color: navy }),
    text("Date caption", [506, 514, 190, 22], "<p>Date</p>", caption),
  ], 792, 612);
}

export const PRINT_SHOP = [
  { file: "Garage sale.pub", build: garageSale },
  { file: "Lost cat.pub", build: lostCat },
  { file: "Best boss.pub", build: bestBoss },
];

/* ------------------------------------------------------------------ */
/* Typesetter front page                                               */
/* ------------------------------------------------------------------ */

export interface Story {
  headline: string;
  deck: string;
  body: string[];
  caption: string;
}

export const STORIES: Story[] = [
  {
    headline: "LOCAL CAT ELECTED MAYOR",
    deck: "Landslide win for a candidate who slept through every debate",
    body: [
      "Voters turned out in record numbers on Tuesday to elect a large orange cat to the city’s highest office. The mayor accepted the result by leaving the room.",
      "The new administration has promised a warm lap in every home and an inquiry into the closed door upstairs. A spokesperson said the mayor would take no questions before dinner, or during it.",
      "The opposition, a goldfish, has asked for a recount and a lid.",
    ],
    caption: "The mayor declined to look at the camera.",
  },
  {
    headline: "MAN FINDS PEN THAT WORKS",
    deck: "Drawer had been searched many times before",
    body: [
      "A local man opened the kitchen drawer on Monday and took out a pen that worked on the first try. Witnesses describe a clean blue line and then silence.",
      "“I drew a little spiral,” he said. “Then another one. I didn’t want to push it.”",
      "The pen has since been lent to a colleague. Search teams are not optimistic.",
    ],
    caption: "The drawer, shown here before the search.",
  },
  {
    headline: "PRINTER WORKS FIRST TIME",
    deck: "Engineers called in to find out what went right",
    body: [
      "An office printer produced one page, on request, with no further discussion. Staff on the third floor gathered around the machine in disbelief.",
      "Nobody had turned it off and on again. Nobody had opened the little door at the back. The cyan was, by all accounts, fine.",
      "The page has been framed. A second page was attempted at noon and the printer is now asking for magenta.",
    ],
    caption: "The page in question. Tray 2 was not involved.",
  },
  {
    headline: "TOWN RUNS OUT OF COMMAS",
    deck: "Residents urged to pause for breath on their own",
    body: [
      "Officials confirmed on Friday that the last comma in town was used in a grocery list that did not strictly need it. Supplies of the semicolon remain high because nobody is sure how to use one.",
      "Shops are asking customers to order one thing at a time. The school play has been running for nine hours without a break.",
      "“Let’s eat Grandma” said one child. Grandma has gone to stay with friends.",
    ],
    caption: "The empty comma drawer at the town print shop.",
  },
  {
    headline: "CLIP ART DUCK RETIRES",
    deck: "Star of ten thousand newsletters leaves the pond at last",
    body: [
      "After decades of service to church bulletins, bake sales and at least one legal notice, the clip art duck has announced its retirement.",
      "“It never once asked what the newsletter was about,” said a former colleague, a pair of shaking hands. “It just stood in the corner and faced left.”",
      "The duck plans to spend more time facing right.",
    ],
    caption: "The duck asked us not to use a photo.",
  },
];

export interface Setting {
  /** What was in the stick when the press rolled; unset letters are underscores. */
  headline: string;
  finished: boolean;
  seconds: number;
  spoiled: number;
}

export function frontPage(story: Story, setting: Setting): Doc {
  const ink = "#1e1b16";
  const serif = "Source Serif 4";
  const rule = (name: string, y: number, width: number) =>
    shapeObject({ name, shape: "line", x: 48, y, w: 516, h: 0, fill: { ...NO_FILL }, stroke: stroke(ink, width) });
  const today = new Date().toLocaleDateString([], { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const spoiled = setting.spoiled === 0
    ? "Nothing went in the hellbox."
    : `${setting.spoiled} wrong ${setting.spoiled === 1 ? "letter" : "letters"} went in the hellbox.`;
  const colophon = setting.finished
    ? `This headline was set by hand, one letter at a time, in ${setting.seconds} seconds. ${spoiled}`
    : `The press rolled before this headline was finished. We regret the gaps. ${spoiled}`;

  return publication(`The Daily Press — ${story.headline.toLowerCase()}`, "#f7f4ec", [
    text("Masthead", [48, 36, 516, 66], "<p><b>The Daily Press</b></p>", { fontFamily: "Playfair Display", fontSize: 52, lineHeight: 1.15, align: "center", color: ink }),
    rule("Rule", 108, 2.5),
    text("Dateline", [48, 114, 516, 18], `<p>${today} · Late edition</p>`, { fontFamily: serif, fontSize: 11, align: "center", color: ink }),
    rule("Rule", 136, 0.75),
    text("Headline", [48, 154, 516, 126], `<p>${setting.headline}</p>`, { fontFamily: "Archivo Black", fontSize: 50, lineHeight: 1.08, align: "center", valign: "middle", color: ink }),
    text("Deck", [68, 290, 476, 30], `<p><i>${story.deck}</i></p>`, { fontFamily: serif, fontSize: 17, align: "center", color: ink }),
    shapeObject({ name: "Photo", shape: "rect", x: 48, y: 340, w: 330, h: 176, radius: 0, fill: { type: "gradient", color: "#b9b3a6", color2: "#5f5a50", angle: 135 } }),
    text("Caption", [48, 522, 330, 20], `<p><i>${story.caption}</i></p>`, { fontFamily: serif, fontSize: 11, color: ink }),
    textObject({
      name: "Colophon", x: 396, y: 340, w: 168, h: 176, html: `<p><b>Set by hand</b></p><p>${colophon}</p>`,
      style: { ...DEFAULT_TEXT_STYLE, fontFamily: serif, fontSize: 13, lineHeight: 1.42, padding: 14, color: ink },
      stroke: stroke(ink, 1),
    }),
    text("Story", [48, 562, 516, 190], story.body.map((p) => `<p>${p}</p>`).join(""), { fontFamily: serif, fontSize: 13.5, lineHeight: 1.42, columns: 2, columnGap: 20, color: ink }),
  ]);
}
