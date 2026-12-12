/**
 * Browser half of the page diff harness (see scripts/diff.ts).
 *
 * Bun bundles this file for the browser and evaluates it in headless Chrome,
 * where canvas, fonts and the PNG exporter exist. It is dev-only: nothing in
 * the app imports it. Bun calls it through window.__pressworkDiff.
 */
import { exportPdf } from "../src/export/pdf";
import { exportPagePng } from "../src/export/png";
import { importPub, type PubImportReport } from "../src/format/pub/index";

/** Width of the canvas both pages are drawn into before they are compared. */
const COMPARE_WIDTH = 512;
/** A pixel counts as changed above this mean channel difference (0–255). */
const CHANGED_ABOVE = 12;

export interface RenderInput {
  pubBase64: string;
  fileName: string;
  wantPdf: boolean;
  /** Pixel density to render at; match the reference PDF's DPI so the score is fair. */
  scale: number;
}

export interface RenderSummary {
  pageCount: number;
  pageW: number;
  pageH: number;
  report: PubImportReport;
}

/** Mean colour difference and the share of pixels over the threshold, in percent. */
export interface PageScore {
  mean: number;
  changed: number;
  /** Data URL of the pair's difference image, red where the pages disagree. */
  diff: string;
}

export interface ScoreInput {
  title: string;
  referenceLabel: string;
  /** Width of one page preview in the contact sheet, in CSS pixels. */
  previewWidth: number;
  /** True when the reference is Presswork's own export, not a Publisher PDF. */
  plumbing: boolean;
  /** Tallest the contact sheet may be, in pixels. */
  maxHeight: number;
}

export interface ScoreSummary {
  scores: Array<PageScore | null>;
  extraReferencePages: number;
  sheet: { width: number; height: number };
}

interface RenderState {
  pageW: number;
  pageH: number;
  pngs: string[];
  pdf: Blob | null;
}

let state: RenderState | null = null;
const references: string[] = [];

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("An image could not be decoded."));
    img.src = src;
  });
}

/**
 * Draws an image into a fixed-size canvas, white behind it and fitted inside
 * the box without stretching, so two sources of different resolution compare
 * on the same pixels.
 */
async function pixelsAt(src: string, width: number, height: number): Promise<Uint8ClampedArray> {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("The browser could not create a canvas.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  const iw = img.naturalWidth || width;
  const ih = img.naturalHeight || height;
  const scale = Math.min(width / iw, height / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
  return ctx.getImageData(0, 0, width, height).data;
}

async function comparePair(a: string, b: string, pageW: number, pageH: number): Promise<PageScore> {
  const width = COMPARE_WIDTH;
  const height = Math.max(1, Math.round(width * (pageH / pageW)));
  const [left, right] = await Promise.all([pixelsAt(a, width, height), pixelsAt(b, width, height)]);
  const total = width * height;
  let sum = 0;
  let changed = 0;
  // White where the pages agree, red where they do not: the overlay view.
  const overlay = new ImageData(width, height);
  for (let i = 0; i < left.length; i += 4) {
    const delta =
      (Math.abs(left[i] - right[i]) +
        Math.abs(left[i + 1] - right[i + 1]) +
        Math.abs(left[i + 2] - right[i + 2])) /
      3;
    sum += delta;
    if (delta > CHANGED_ABOVE) changed++;
    const shade = Math.max(0, 255 - delta * 4);
    overlay.data[i] = 255;
    overlay.data[i + 1] = shade;
    overlay.data[i + 2] = shade;
    overlay.data[i + 3] = 255;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The browser could not create a canvas.");
  ctx.putImageData(overlay, 0, 0);
  return {
    mean: Number(((sum / total / 255) * 100).toFixed(2)),
    changed: Number(((changed / total) * 100).toFixed(2)),
    diff: canvas.toDataURL("image/png"),
  };
}

function element(tag: string, css: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.style.cssText = css;
  if (text != null) node.textContent = text;
  return node;
}

function pane(label: string, src: string | undefined, width: number, height: number, images: HTMLImageElement[]): HTMLElement {
  const box = element(
    "div",
    "display:flex;flex-direction:column;gap:6px;width:" + width + "px",
  );
  box.appendChild(element("div", "font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#6b655c", label));
  if (!src) {
    const missing = element(
      "div",
      `width:${width}px;height:${height}px;box-sizing:border-box;border:1px dashed #c9c2b6;display:flex;align-items:center;justify-content:center;font-size:12px;color:#8a8378;background:#faf8f4`,
      "no reference page",
    );
    box.appendChild(missing);
    return box;
  }
  const img = new Image();
  img.src = src;
  img.style.cssText = `display:block;width:${width}px;height:${height}px;border:1px solid #d9d2c6;background:#ffffff`;
  images.push(img);
  box.appendChild(img);
  return box;
}

async function buildSheet(
  input: ScoreInput,
  scores: Array<PageScore | null>,
  attempt = 0,
): Promise<{ width: number; height: number }> {
  if (!state) throw new Error("No page has been rendered yet.");
  const previewW = Math.max(120, Math.round(input.previewWidth));
  const previewH = Math.max(1, Math.round(previewW * (state.pageH / state.pageW)));
  const pad = 24;
  const gap = 18;
  const width = pad * 2 + previewW * 3 + gap * 2;
  document.head.replaceChildren();
  document.head.appendChild(
    Object.assign(document.createElement("style"), { textContent: "html,body{margin:0;padding:0;background:#ffffff;}" }),
  );

  const root = element(
    "div",
    `width:${width}px;padding:${pad}px;box-sizing:border-box;background:#ffffff;color:#1e1b16;font-family:-apple-system,'Segoe UI',sans-serif`,
  );
  root.appendChild(element("div", "font-size:19px;font-weight:600;margin-bottom:4px", input.title));
  root.appendChild(
    element(
      "div",
      "font-size:12px;color:#57534b;margin-bottom:4px",
      `${state.pngs.length} page${state.pngs.length === 1 ? "" : "s"} · ${Math.round(state.pageW)} × ${Math.round(state.pageH)} pt · reference: ${input.referenceLabel}`,
    ),
  );
  if (input.plumbing) {
    root.appendChild(
      element(
        "div",
        "font-size:12px;color:#8a4b16;margin-bottom:4px",
        "Plumbing check: the reference is Presswork's own PDF export, so these scores test the wiring, not import fidelity.",
      ),
    );
  }
  root.appendChild(element("div", "height:12px"));

  const images: HTMLImageElement[] = [];
  state.pngs.forEach((png, index) => {
    const score = scores[index];
    const caption = score
      ? `Page ${index + 1} — mean difference ${score.mean.toFixed(2)}% · ${score.changed.toFixed(1)}% of pixels differ`
      : `Page ${index + 1} — no reference page`;
    const row = element("div", "margin-bottom:" + gap + "px");
    row.appendChild(element("div", "font-size:13px;font-weight:600;margin-bottom:6px", caption));
    const grid = element("div", "display:flex;gap:" + gap + "px");
    grid.appendChild(pane("Presswork", png, previewW, previewH, images));
    grid.appendChild(pane("Reference", references[index], previewW, previewH, images));
    grid.appendChild(pane("Difference", score?.diff, previewW, previewH, images));
    row.appendChild(grid);
    root.appendChild(row);
  });

  document.body.replaceChildren(root);
  await Promise.all(images.map((img) => img.decode().catch(() => undefined)));
  const rect = root.getBoundingClientRect();
  const measured = { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
  // Chrome cannot capture a very tall page, so shrink the previews to fit.
  if (measured.height > input.maxHeight && attempt < 4 && previewW > 120) {
    const factor = Math.sqrt(input.maxHeight / measured.height);
    return buildSheet({ ...input, previewWidth: Math.max(120, Math.floor(previewW * factor)) }, scores, attempt + 1);
  }
  return measured;
}

async function render(input: RenderInput): Promise<RenderSummary | { error: string }> {
  try {
    const { doc, report } = importPub(bytesFromBase64(input.pubBase64), input.fileName);
    const scale = Math.min(2, Math.max(1, input.scale || 1));
    const pngs: string[] = [];
    for (let index = 0; index < doc.pages.length; index++) {
      pngs.push(await exportPagePng(doc, index, scale));
    }
    const pdf = input.wantPdf ? await exportPdf(doc) : null;
    state = { pageW: doc.pageW, pageH: doc.pageH, pngs, pdf };
    references.length = 0;
    return { pageCount: doc.pages.length, pageW: doc.pageW, pageH: doc.pageH, report };
  } catch (error) {
    // Return the message instead of throwing: a thrown error arrives with a
    // minified class name and a bundle stack, which hides the real sentence.
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function pagePng(index: number): string {
  const png = state?.pngs[index];
  if (!png) throw new Error(`Page ${index + 1} has not been rendered.`);
  return png;
}

async function pdfBase64(): Promise<string> {
  if (!state?.pdf) throw new Error("No PDF was exported.");
  const bytes = new Uint8Array(await state.pdf.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function setReference(index: number, png: string): void {
  references[index] = png;
}

async function score(input: ScoreInput): Promise<ScoreSummary> {
  if (!state) throw new Error("No page has been rendered yet.");
  const scores: Array<PageScore | null> = [];
  for (let index = 0; index < state.pngs.length; index++) {
    const reference = references[index];
    scores.push(reference ? await comparePair(state.pngs[index], reference, state.pageW, state.pageH) : null);
  }
  const sheet = await buildSheet(input, scores);
  const extraReferencePages = Math.max(0, references.filter(Boolean).length - state.pngs.length);
  return { scores, extraReferencePages, sheet };
}

(globalThis as unknown as { __pressworkDiff: unknown }).__pressworkDiff = {
  render,
  pagePng,
  pdfBase64,
  setReference,
  score,
};

export {};
