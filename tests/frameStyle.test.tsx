import "./security/dom";
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PageView } from "../src/components/PageView";
import { runFont } from "../src/format/textRender";
import { createDoc, createPage, shapeObject, textObject } from "../src/model/doc";
import { parseRichText } from "../src/model/html";
import type { SceneObject } from "../src/model/types";

function markup(obj: SceneObject): string {
  const page = { ...createPage("One"), objects: [obj] };
  return renderToStaticMarkup(<PageView doc={createDoc({ pages: [page] })} page={page} scale={1} />);
}

test("an outline with no fill strokes the shape and paints nothing inside", () => {
  const html = markup(
    shapeObject({
      shape: "star",
      fill: { type: "none", color: "#000000", color2: "#000000", angle: 0 },
      stroke: { enabled: true, color: "#9b2c1f", width: 3, dash: "dash" },
    }),
  );
  expect(html).toContain('stroke="#9b2c1f"');
  expect(html).toContain('stroke-dasharray="6 4"');
  expect(html).not.toMatch(/background:\s*#9b2c1f/);
});

test("a dashed line draws its dashes, even when the rule is 0 high", () => {
  const html = markup(
    shapeObject({ shape: "line", w: 200, h: 0, stroke: { enabled: true, color: "#9b2c1f", width: 2, dash: "dash" } }),
  );
  expect(html).toContain("<line ");
  expect(html).toContain('stroke-dasharray="6 4"');
  expect(html).toContain("min-height:1px");
});

test("a frame's bold, italic and underline reach the canvas", () => {
  const obj = textObject({ html: "<p>Title</p>" });
  Object.assign(obj.style, { bold: true, italic: true, underline: true });
  const html = markup(obj);
  expect(html).toContain("font-weight:700");
  expect(html).toContain("font-style:italic");
  expect(html).toContain("text-decoration:underline");
});

test("a run can switch off its frame's bold", () => {
  const obj = textObject({ html: "" });
  obj.style.bold = true;
  const [{ runs }] = parseRichText('<p>Bold <span style="font-weight:normal">plain</span></p>');
  expect(runFont(runs[0], 20, obj)).toContain("700 ");
  expect(runFont(runs[1], 20, obj)).not.toContain("700 ");
});
