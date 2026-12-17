/**
 * End-to-end check in headless Chrome against the built app.
 *
 *   bun run build
 *   bun run e2e
 *
 * Drives the real UI from the start screen through the sample .pub:
 * import badges, preflight dialog, palette contrast warning, text editing,
 * live fields in a text frame and a table cell, save/reopen, image/PDF export,
 * CSV merge with unique page object IDs, and Word HTML paste with lists and a
 * heading. Assertions read rendered DOM, saved project JSON, exported PDF text
 * (pdftotext/pdftohtml) and exported PNG pixels.
 */
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inflateZlib } from "../src/format/pictures/zlib";

const COMMAND_TIMEOUT_MS = 60000;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function firstLine(error: unknown): string {
  return String(error instanceof Error ? error.message : error).split("\n")[0];
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function findChrome(): string | null {
  const env = process.env.CHROME_PATH;
  if (env && existsSync(env)) return env;
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  return null;
}

function runTool(name: string, args: string[]): string {
  const binary =
    Bun.which(name) ??
    (existsSync(`/opt/homebrew/bin/${name}`) ? `/opt/homebrew/bin/${name}` : null);
  if (!binary) throw new Error(`Required check tool "${name}" was not found.`);
  const result = Bun.spawnSync([binary, ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`${name} failed: ${new TextDecoder().decode(result.stderr).trim()}`);
  }
  return new TextDecoder().decode(result.stdout);
}

function pdfText(file: string): string {
  return runTool("pdftotext", ["-enc", "UTF-8", file, "-"])
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pdfFontSizes(file: string): { xml: string; sizes: Map<string, number> } {
  const xml = runTool("pdftohtml", ["-xml", "-stdout", "-i", file]);
  const sizes = new Map<string, number>();
  for (const match of xml.matchAll(/<fontspec\b[^>]*\bid="(\d+)"[^>]*\bsize="([\d.]+)"/g)) {
    sizes.set(match[1], Number(match[2]));
  }
  return { xml, sizes };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** PDF text extraction can drop spaces between positioned glyphs. */
function pdfContains(haystack: string, needle: string): boolean {
  const pattern = needle.trim().split(/\s+/).map(escapeRegex).join("\\s*");
  return new RegExp(pattern, "i").test(haystack);
}

function pdfTextFontSize(file: string, needle: string): number | null {
  const { xml, sizes } = pdfFontSizes(file);
  const wanted = needle.replace(/\s+/g, "").toLowerCase();
  for (const match of xml.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const text = match[2].replace(/<[^>]+>/g, "").replace(/\s+/g, "").toLowerCase();
    if (!text.includes(wanted)) continue;
    const font = /\bfont="(\d+)"/.exec(match[1]);
    if (font) return sizes.get(font[1]) ?? null;
  }
  return null;
}

interface PngImage {
  width: number;
  height: number;
  data: Uint8Array; // RGBA
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(bytes: Uint8Array): PngImage {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert(view.getUint32(0, false) === 0x89504e47, "PNG signature is missing.");
  let at = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  let interlace = 0;
  const idat: Uint8Array[] = [];
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at, false);
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = view.getUint32(at + 8, false);
      height = view.getUint32(at + 12, false);
      bitDepth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + length;
  }
  assert(width > 0 && height > 0, "PNG has no size.");
  assert(bitDepth === 8 && interlace === 0, "PNG is not an 8-bit non-interlaced image.");
  assert(colorType === 2 || colorType === 6, `PNG colour type ${colorType} is not supported by the check.`);
  const channels = colorType === 6 ? 4 : 3;
  const packed = new Uint8Array(idat.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of idat) {
    packed.set(part, cursor);
    cursor += part.length;
  }
  const raw = inflateZlib(packed);
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  const source = new Uint8Array(stride);
  const output = new Uint8Array(width * height * 4);
  let rawAt = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rawAt++];
    for (let x = 0; x < stride; x++) {
      const value = raw[rawAt++];
      const left = x >= channels ? source[x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let decoded = value;
      if (filter === 1) decoded = (value + left) & 0xff;
      else if (filter === 2) decoded = (value + up) & 0xff;
      else if (filter === 3) decoded = (value + Math.floor((left + up) / 2)) & 0xff;
      else if (filter === 4) decoded = (value + paeth(left, up, upLeft)) & 0xff;
      else assert(filter === 0, `PNG filter ${filter} is not supported.`);
      source[x] = decoded;
      pixels[y * stride + x] = decoded;
    }
    for (let x = 0; x < width; x++) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      output[dst] = pixels[y * stride + src];
      output[dst + 1] = pixels[y * stride + src + 1];
      output[dst + 2] = pixels[y * stride + src + 2];
      output[dst + 3] = channels === 4 ? pixels[y * stride + src + 3] : 255;
    }
  }
  return { width, height, data: output };
}

function changedInRect(a: PngImage, b: PngImage, rect: { x: number; y: number; w: number; h: number }, scale: number): number {
  assert(a.width === b.width && a.height === b.height, "PNG sizes do not match.");
  const x0 = Math.max(0, Math.floor(rect.x * scale));
  const y0 = Math.max(0, Math.floor(rect.y * scale));
  const x1 = Math.min(a.width, Math.ceil((rect.x + rect.w) * scale));
  const y1 = Math.min(a.height, Math.ceil((rect.y + rect.h) * scale));
  let changed = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * a.width + x) * 4;
      if (
        Math.abs(a.data[at] - b.data[at]) > 4 ||
        Math.abs(a.data[at + 1] - b.data[at + 1]) > 4 ||
        Math.abs(a.data[at + 2] - b.data[at + 2]) > 4 ||
        Math.abs(a.data[at + 3] - b.data[at + 3]) > 4
      ) {
        changed += 1;
      }
    }
  }
  return changed;
}

interface InkBand {
  y0: number;
  y1: number;
  height: number;
  pixels: number;
  xMin: number;
  xMax: number;
  /** x positions of the first few dark runs, to spot a bullet marker. */
  runs: Array<{ x0: number; x1: number; count: number }>;
}

function inkBands(image: PngImage, rect: { x: number; y: number; w: number; h: number }, scale: number): InkBand[] {
  const x0 = Math.max(0, Math.floor(rect.x * scale));
  const y0 = Math.max(0, Math.floor(rect.y * scale));
  const x1 = Math.min(image.width, Math.ceil((rect.x + rect.w) * scale));
  const y1 = Math.min(image.height, Math.ceil((rect.y + rect.h) * scale));
  const rows: Array<{ y: number; xs: number[] }> = [];
  for (let y = y0; y < y1; y++) {
    const xs: number[] = [];
    for (let x = x0; x < x1; x++) {
      const at = (y * image.width + x) * 4;
      const r = image.data[at];
      const g = image.data[at + 1];
      const b = image.data[at + 2];
      const a = image.data[at + 3];
      if (a > 128 && r < 120 && g < 120 && b < 120) xs.push(x - x0);
    }
    rows.push({ y, xs });
  }
  const bands: InkBand[] = [];
  let current: { start: number; end: number; rows: number[][] } | null = null;
  let blank = 0;
  const flush = () => {
    if (!current) return;
    const all = current.rows.flat().sort((a, b) => a - b);
    if (all.length) {
      const runs: Array<{ x0: number; x1: number; count: number }> = [];
      let start = all[0];
      let prev = all[0];
      let count = 1;
      for (let i = 1; i < all.length; i++) {
        const x = all[i];
        if (x > prev + 1) {
          runs.push({ x0: start, x1: prev, count });
          start = x;
          count = 0;
        }
        prev = x;
        count += 1;
      }
      runs.push({ x0: start, x1: prev, count });
      bands.push({
        y0: current.start,
        y1: current.end,
        height: current.end - current.start + 1,
        pixels: all.length,
        xMin: all[0],
        xMax: all[all.length - 1],
        runs: runs.slice(0, 8),
      });
    }
    current = null;
  };
  for (const row of rows) {
    if (row.xs.length) {
      if (!current) current = { start: row.y, end: row.y, rows: [] };
      current.end = row.y;
      current.rows.push(row.xs);
      blank = 0;
    } else if (current) {
      blank += 1;
      if (blank >= 2) flush();
    }
  }
  flush();
  return bands;
}

function diffInkBands(
  before: PngImage,
  after: PngImage,
  rect: { x: number; y: number; w: number; h: number },
  scale: number,
): InkBand[] {
  const x0 = Math.max(0, Math.floor(rect.x * scale));
  const y0 = Math.max(0, Math.floor(rect.y * scale));
  const x1 = Math.min(after.width, Math.ceil((rect.x + rect.w) * scale));
  const y1 = Math.min(after.height, Math.ceil((rect.y + rect.h) * scale));
  const rows: Array<{ y: number; xs: number[] }> = [];
  for (let y = y0; y < y1; y++) {
    const xs: number[] = [];
    for (let x = x0; x < x1; x++) {
      const at = (y * after.width + x) * 4;
      const changed =
        Math.abs(before.data[at] - after.data[at]) > 10 ||
        Math.abs(before.data[at + 1] - after.data[at + 1]) > 10 ||
        Math.abs(before.data[at + 2] - after.data[at + 2]) > 10 ||
        Math.abs(before.data[at + 3] - after.data[at + 3]) > 10;
      const bright = (after.data[at] + after.data[at + 1] + after.data[at + 2]) / 3;
      if (changed && after.data[at + 3] > 128 && bright < 190) xs.push(x - x0);
    }
    rows.push({ y, xs });
  }
  const bands: InkBand[] = [];
  let current: { start: number; end: number; rows: number[][] } | null = null;
  let blank = 0;
  const flush = () => {
    if (!current) return;
    const all = current.rows.flat().sort((a, b) => a - b);
    if (all.length) {
      const runs: Array<{ x0: number; x1: number; count: number }> = [];
      let start = all[0];
      let prev = all[0];
      let count = 1;
      for (let i = 1; i < all.length; i++) {
        const x = all[i];
        if (x > prev + 1) {
          runs.push({ x0: start, x1: prev, count });
          start = x;
          count = 0;
        }
        prev = x;
        count += 1;
      }
      runs.push({ x0: start, x1: prev, count });
      bands.push({
        y0: current.start,
        y1: current.end,
        height: current.end - current.start + 1,
        pixels: all.length,
        xMin: all[0],
        xMax: all[all.length - 1],
        runs: runs.slice(0, 10),
      });
    }
    current = null;
  };
  for (const row of rows) {
    if (row.xs.length) {
      if (!current) current = { start: row.y, end: row.y, rows: [] };
      current.end = row.y;
      current.rows.push(row.xs);
      blank = 0;
    } else if (current) {
      blank += 1;
      if (blank >= 2) flush();
    }
  }
  flush();
  return bands;
}

function totalChanged(a: PngImage, b: PngImage): number {
  assert(a.width === b.width && a.height === b.height, "PNG sizes do not match.");
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (
      Math.abs(a.data[i] - b.data[i]) > 4 ||
      Math.abs(a.data[i + 1] - b.data[i + 1]) > 4 ||
      Math.abs(a.data[i + 2] - b.data[i + 2]) > 4 ||
      Math.abs(a.data[i + 3] - b.data[i + 3]) > 4
    ) {
      changed += 1;
    }
  }
  return changed;
}

class Cdp {
  private ws: WebSocket;
  private nextId = 0;
  private waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
      };
      if (message.id == null) return;
      const pending = this.waiting.get(message.id);
      if (!pending) return;
      this.waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message ?? "Chrome refused the command."));
      else pending.resolve(message.result);
    });
  }

  static async open(url: string, timeoutMs: number): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolveOpening, rejectOpening) => {
      const timer = setTimeout(() => rejectOpening(new Error("Chrome did not accept a debugging connection.")), timeoutMs);
      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolveOpening();
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        rejectOpening(new Error("Could not connect to Chrome."));
      });
    });
    return new Cdp(ws);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = ++this.nextId;
    return new Promise((resolveCommand, rejectCommand) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        rejectCommand(new Error(`Chrome did not answer ${method} within ${COMMAND_TIMEOUT_MS / 1000}s.`));
      }, COMMAND_TIMEOUT_MS);
      this.waiting.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolveCommand(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          rejectCommand(error);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.ws.close();
  }
}

async function evaluate(cdp: Cdp, expression: string): Promise<any> {
  const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    const description = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "Evaluation failed.";
    throw new Error(`${firstLine(description)} | in: ${expression.replace(/\s+/g, " ").slice(0, 180)}`);
  }
  return result.result?.value;
}

async function waitFor(cdp: Cdp, expression: string, timeoutMs = 20000): Promise<any> {
  const started = Date.now();
  for (;;) {
    const value = await evaluate(cdp, expression);
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for: ${expression}`);
    await Bun.sleep(100);
  }
}

async function launchChrome(chrome: string, profile: string): Promise<{ proc: ReturnType<typeof Bun.spawn>; port: number }> {
  const proc = Bun.spawn(
    [
      chrome,
      "--headless=new",
      "--disable-gpu",
      "--disable-extensions",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const portFile = join(profile, "DevToolsActivePort");
  const started = Date.now();
  while (Date.now() - started < 20000) {
    if (existsSync(portFile)) {
      const text = await Bun.file(portFile).text();
      const port = Number(text.split("\n")[0]);
      if (Number.isFinite(port) && port > 0) return { proc, port };
    }
    if (proc.exitCode !== null) break;
    await Bun.sleep(100);
  }
  proc.kill();
  throw new Error("Chrome did not start in headless mode. Set CHROME_PATH to the Chrome or Chromium binary.");
}

async function downloadSnapshot(dir: string): Promise<Map<string, string>> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const snapshot = new Map<string, string>();
  for (const name of names) {
    try {
      const info = await stat(join(dir, name));
      snapshot.set(name, `${info.size}:${info.mtimeMs}`);
    } catch {
      // The browser may be renaming a finished download.
    }
  }
  return snapshot;
}

async function waitForNewExtension(
  dir: string,
  extension: string,
  before: Map<string, string>,
  timeoutMs = 30000,
): Promise<string> {
  const started = Date.now();
  for (;;) {
    const names = (await readdir(dir).catch(() => [] as string[])).filter(
      (name) => name.toLowerCase().endsWith(extension) && !name.endsWith(".crdownload"),
    );
    for (const name of names) {
      const file = join(dir, name);
      let info;
      try {
        info = await stat(file);
      } catch {
        continue;
      }
      const signature = `${info.size}:${info.mtimeMs}`;
      if (!before.has(name) || before.get(name) !== signature) {
        await Bun.sleep(250);
        return file;
      }
    }
    if (Date.now() - started > timeoutMs) throw new Error(`No new ${extension} download appeared in ${dir}`);
    await Bun.sleep(150);
  }
}

async function clickPoint(cdp: Cdp, x: number, y: number, clickCount = 1): Promise<void> {
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount });
}

async function clickElementExpr(cdp: Cdp, expression: string): Promise<void> {
  const point = await evaluate(
    cdp,
    `(() => {
      const el = ${expression};
      if (!el) throw new Error("Element not found or not clickable");
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) throw new Error("Element has no clickable size");
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
    })()`,
  );
  await clickPoint(cdp, point.x, point.y);
}

async function doubleClickExpr(cdp: Cdp, expression: string): Promise<void> {
  const point = await evaluate(
    cdp,
    `(() => {
      const el = ${expression};
      if (!el) throw new Error("Element not found for double click");
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
    })()`,
  );
  await clickPoint(cdp, point.x, point.y, 1);
  await clickPoint(cdp, point.x, point.y, 2);
}

function collectObjectIds(doc: { pages?: Array<{ objects?: Array<{ id?: string }> }> }): string[] {
  const ids: string[] = [];
  for (const page of doc.pages ?? []) {
    for (const object of page.objects ?? []) {
      if (object.id) ids.push(object.id);
    }
  }
  return ids;
}

function textAndTableHtml(doc: { pages?: Array<{ objects?: any[] }> }): { text: string[]; tables: string[] } {
  const text: string[] = [];
  const tables: string[] = [];
  for (const page of doc.pages ?? []) {
    for (const object of page.objects ?? []) {
      if (object.kind === "text" && typeof object.html === "string") text.push(object.html);
      if (object.kind === "table" && Array.isArray(object.cells)) {
        tables.push(object.cells.map((cell: { html?: string }) => cell.html ?? "").join(" | "));
      }
    }
  }
  return { text, tables };
}

async function run(): Promise<void> {
  const dist = resolve(import.meta.dir, "..", "dist");
  if (!existsSync(join(dist, "index.html"))) fail("Run `bun run build` before `bun run e2e`.");
  const chrome = findChrome();
  if (!chrome) fail("No Chrome or Chromium found. Install Chrome, or set CHROME_PATH to the binary.");

  const prefix = "/presswork/";
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      let path = decodeURIComponent(url.pathname);
      if (!path.startsWith(prefix)) return new Response("Not found", { status: 404 });
      path = path.slice(prefix.length) || "index.html";
      if (path.endsWith("/")) path += "index.html";
      const file = Bun.file(join(dist, path));
      return file.exists().then((ok) => (ok ? new Response(file) : new Response("Not found", { status: 404 })));
    },
  });
  const profile = await mkdtemp(join(tmpdir(), "presswork-e2e-profile-"));
  const downloads = await mkdtemp(join(tmpdir(), "presswork-e2e-downloads-"));
  const { proc, port } = await launchChrome(chrome, profile);
  let cdp: Cdp | null = null;
  const cleanup = async () => {
    cdp?.close();
    proc.kill();
    server.stop(true);
    await rm(profile, { recursive: true, force: true });
    await rm(downloads, { recursive: true, force: true });
  };
  const onInterrupt = () => {
    void cleanup().then(() => process.exit(130));
  };
  process.on("SIGINT", onInterrupt);

  try {
    const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" });
    if (!targetResponse.ok) throw new Error(`Chrome would not open a page (HTTP ${targetResponse.status}).`);
    const target = (await targetResponse.json()) as { webSocketDebuggerUrl?: string };
    if (!target.webSocketDebuggerUrl) throw new Error("Chrome opened no debugging socket.");
    cdp = await Cdp.open(target.webSocketDebuggerUrl, 15000);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const clickRibbonTab = async (label: string) => {
      await clickElementExpr(
        cdp!,
        `[...document.querySelectorAll('.ribbon-tab')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})`,
      );
      await waitFor(
        cdp!,
        `Boolean([...document.querySelectorAll('.ribbon-tab')].find((b) => b.textContent.trim() === ${JSON.stringify(label)} && b.classList.contains('active')))`,
      );
    };
    const clickRibbonButton = async (label: string) => {
      await waitFor(
        cdp!,
        `Boolean([...document.querySelectorAll('.ribbon button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)} || b.title === ${JSON.stringify(label)}))`,
      );
      await clickElementExpr(
        cdp!,
        `[...document.querySelectorAll('.ribbon button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)} || b.title === ${JSON.stringify(label)})`,
      );
    };
    const clickFileAction = async (label: string) => {
      await clickRibbonTab("File");
      await waitFor(
        cdp!,
        `Boolean([...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(label)})))`,
      );
      await clickElementExpr(
        cdp!,
        `[...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(label)}))`,
      );
    };
    const exportPng = async (): Promise<string> => {
      const before = await downloadSnapshot(downloads);
      await clickFileAction("Export page as PNG");
      const file = await waitForNewExtension(downloads, ".png", before);
      await waitFor(cdp!, "!document.querySelector('.busy-overlay')");
      return file;
    };
    const saveProject = async (): Promise<string> => {
      await evaluate(
        cdp!,
        `(() => { try { Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true }); } catch {} })()`,
      );
      const before = await downloadSnapshot(downloads);
      await evaluate(cdp!, "document.querySelector('.save-button').click()");
      const file = await waitForNewExtension(downloads, ".presswork", before);
      return file;
    };
    const loadProject = async (file: string) => {
      const base64 = Buffer.from(await Bun.file(file).arrayBuffer()).toString("base64");
      await evaluate(
        cdp!,
        `(() => {
          const input = document.querySelector('input[type="file"][accept*=".presswork"]');
          if (!input) throw new Error('Project input not found');
          const bytes = Uint8Array.from(atob(${JSON.stringify(base64)}), (c) => c.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], 'reopened.presswork', { type: 'application/json' }));
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        })()`,
      );
    };

    const baseUrl = `http://127.0.0.1:${server.port}${prefix}`;
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitFor(cdp, "Boolean(document.querySelector('.start-screen'))");
    console.log("1. Start screen loaded under /presswork/.");

    await evaluate(
      cdp,
      `(() => { const button = [...document.querySelectorAll('.start-nav')].find((b) => b.textContent.trim() === 'Open'); if (!button) throw new Error('Open tab not found'); button.click(); })()`,
    );
    await waitFor(cdp, "Boolean([...document.querySelectorAll('button')].find((b) => b.textContent.includes('Try a sample .pub')))");
    await evaluate(
      cdp,
      `(() => { const button = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Try a sample .pub')); button.click(); })()`,
    );
    await waitFor(cdp, "Boolean(document.querySelector('.text-obj[data-obj]'))");
    await waitFor(cdp, "Boolean([...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start editing'))");
    await evaluate(
      cdp,
      `(() => { const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start editing'); button.click(); })()`,
    );
    await waitFor(cdp, "!document.querySelector('.modal-backdrop')");
    console.log("2. Sample .pub opened through the worker and import report.");

    // --- On-page import badges are real hit-testable controls. -------------
    await waitFor(cdp, "document.querySelectorAll('.import-badge').length >= 2");
    const badgeLabels = await evaluate(
      cdp,
      "[...document.querySelectorAll('.import-badge')].map((b) => b.textContent.trim())",
    );
    assert(badgeLabels.includes("table rebuilt"), "Expected a 'table rebuilt' import badge.");
    assert(badgeLabels.includes("margins estimated"), "Expected a 'margins estimated' import badge.");

    await clickElementExpr(
      cdp,
      `[...document.querySelectorAll('.import-badge')].find((b) => b.textContent.trim() === 'table rebuilt')`,
    );
    await waitFor(cdp, "Boolean(document.querySelector('.selection-box'))");
    const selectedObject = await evaluate(
      cdp,
      "document.querySelector('.selection-layer')?.parentElement?.querySelector('.selection-box') ? 'ok' : null",
    );
    assert(selectedObject === "ok", "Clicking the table badge did not select the object.");

    await clickElementExpr(
      cdp,
      `[...document.querySelectorAll('.import-badge')].find((b) => b.textContent.trim() === 'margins estimated')`,
    );
    await waitFor(cdp, "Boolean(document.querySelector('.modal-backdrop'))");
    const reopenedReport = await evaluate(cdp, "document.querySelector('.modal-backdrop')?.textContent ?? ''");
    assert(reopenedReport.includes("Publisher file opened"), "Margins badge did not reopen the import report.");
    assert(reopenedReport.includes("Page margins were estimated"), "Import report lacks its margins note.");
    await evaluate(
      cdp,
      `(() => { [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'Start editing')?.click(); })()`,
    );
    await waitFor(cdp, "!document.querySelector('.modal-backdrop')");
    console.log("3. Import badge clicks selected the table and reopened the import report.");

    // --- Preflight list renders in the PDF dialog. --------------------------
    await clickFileAction("Export as PDF");
    await waitFor(cdp, "Boolean(document.querySelector('.preflight-list'))");
    const preflight = await evaluate(
      cdp,
      `(() => {
        const items = [...document.querySelectorAll('.preflight-list .preflight-item')].map((el) => el.textContent.trim());
        const hint = document.querySelector('.dialog-field .report-hint')?.textContent ?? '';
        return { items, text: document.querySelector('.dialog-field')?.textContent ?? '', all: document.querySelector('.modal')?.textContent ?? '' };
      })()`,
    );
    assert(preflight.items.length >= 2, "Preflight list did not render its warning items.");
    assert(
      preflight.all.includes("Font Arial") && preflight.all.includes("Font Calibri"),
      "Preflight list does not name the substituted fonts.",
    );
    assert(preflight.all.includes("2 warnings"), "Preflight summary does not report 2 warnings.");
    await evaluate(
      cdp,
      `(() => { [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'Cancel')?.click(); })()`,
    );
    await waitFor(cdp, "!document.querySelector('.modal-backdrop')");
    console.log("4. Preflight list rendered in the PDF export dialog.");

    // --- Palette contrast warning, then restore the white page. -------------
    await clickRibbonTab("Page Design");
    await waitFor(cdp, `Boolean(document.querySelector('.ribbon button.swatch[title="#11201d"]'))`);
    await clickElementExpr(cdp, `document.querySelector('.ribbon button.swatch[title="#11201d"]')`);
    await waitFor(cdp, "Boolean(document.querySelector('.contrast-warning'))");
    const warningText = await evaluate(cdp, "document.querySelector('.contrast-warning')?.textContent ?? ''");
    assert(warningText.includes("Low contrast"), "Palette contrast warning heading is missing.");
    assert(/below 4\.5:1/.test(warningText), "Palette contrast warning does not mention the 4.5:1 limit.");
    await clickElementExpr(cdp, `document.querySelector('.ribbon button.swatch[title="#ffffff"]')`);
    await waitFor(cdp, "Boolean(document.querySelector('.contrast-ok')) && !document.querySelector('.contrast-warning')");
    console.log("5. Palette warning appeared on a dark background and cleared after restore.");

    // --- Edit the sample text inline. ---------------------------------------
    await doubleClickExpr(cdp, "document.querySelector('.page-stage .text-obj[data-obj]')");
    await waitFor(cdp, "Boolean(document.querySelector('.page-stage .text-body.editable'))");
    await evaluate(
      cdp,
      `(() => {
        const editable = document.querySelector('.page-stage .text-body.editable');
        const range = document.createRange();
        range.selectNodeContents(editable);
        range.collapse(false);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('insertText', false, ' — SAMPLE EDIT CHECK');
        editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' — SAMPLE EDIT CHECK' }));
        editable.blur();
      })()`,
    );
    await waitFor(cdp, "!document.querySelector('.page-stage .text-body.editable')");
    await waitFor(cdp, "document.querySelector('.page-stage').textContent.includes('SAMPLE EDIT CHECK')");
    console.log("6. Text edited in the real editor.");

    const baselinePngFile = await exportPng();
    const baselinePng = decodePng(new Uint8Array(await Bun.file(baselinePngFile).arrayBuffer()));

    // --- Insert a live date field into the normal text frame. ---------------
    await doubleClickExpr(cdp, "document.querySelector('.page-stage .text-obj[data-obj]')");
    await waitFor(cdp, "Boolean(document.querySelector('.page-stage .text-body.editable'))");
    await clickRibbonTab("Insert");
    await waitFor(cdp, "Boolean(document.querySelector('.page-stage .text-body.editable'))");
    await clickRibbonButton("Date");
    await waitFor(cdp, "document.querySelector('.page-stage .text-body.editable')?.textContent.includes('{{date}}')");
    const expectedDate = await evaluate(
      cdp,
      "new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())",
    );
    await evaluate(cdp, "document.querySelector('.page-stage .text-body.editable')?.blur()");
    await waitFor(cdp, "!document.querySelector('.page-stage .text-body.editable')");
    await waitFor(
      cdp,
      `document.querySelector('.page-stage')?.textContent.includes(${JSON.stringify(expectedDate)})`,
    );
    console.log(`7. Date field inserted in the text frame; editor shows "${expectedDate}".`);

    // --- Insert the title field into a table cell, plus a CSV placeholder. --
    await doubleClickExpr(cdp, "document.querySelector('.page-stage .table-obj[data-obj]')");
    await waitFor(cdp, "Boolean(document.querySelector('.page-stage .table-obj.is-editing'))");
    await clickElementExpr(cdp, `document.querySelector('.page-stage .table-obj.is-editing .table-cell[data-cell-index="0"]')`);
    await waitFor(
      cdp,
      "Boolean(document.querySelector('.page-stage .table-obj.is-editing .table-cell[data-cell-index=\"0\"] .text-body.editable'))",
    );
    await clickRibbonButton("Title");
    await waitFor(
      cdp,
      "document.querySelector('.page-stage .table-cell[data-cell-index=\"0\"] .text-body.editable')?.textContent.includes('{{title}}')",
    );
    await evaluate(
      cdp,
      `(() => {
        const editable = document.querySelector('.page-stage .table-cell[data-cell-index="0"] .text-body.editable');
        const range = document.createRange();
        range.selectNodeContents(editable);
        range.collapse(false);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('insertText', false, ' {{Name}}');
        editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' {{Name}}' }));
        editable.blur();
      })()`,
    );
    await waitFor(
      cdp,
      "document.querySelector('.page-stage .table-cell[data-cell-index=\"0\"]')?.textContent.includes('{{Name}}')",
    );
    const blankPoint = await evaluate(
      cdp,
      `(() => {
        const shell = document.querySelector('.page-stage .page-shell');
        if (!shell) throw new Error('Page shell not found');
        shell.scrollIntoView({ block: 'center', inline: 'center' });
        const r = shell.getBoundingClientRect();
        return { x: r.left + 30, y: r.bottom - 30 };
      })()`,
    );
    await clickPoint(cdp, blankPoint.x, blankPoint.y);
    await waitFor(cdp, "!document.querySelector('.page-stage .table-obj.is-editing')");
    await waitFor(
      cdp,
      "document.querySelector('.page-stage .table-cell[data-cell-index=\"0\"]')?.textContent.includes('native authored') && !document.querySelector('.page-stage .table-cell[data-cell-index=\"0\"]')?.textContent.includes('{{title}}')",
    );
    console.log("8. Title field inserted in a table cell; editor shows the resolved title.");

    // --- Save: raw tokens must be in the .presswork file. -------------------
    const fieldProjectFile = await saveProject();
    const fieldProjectText = await Bun.file(fieldProjectFile).text();
    const fieldProject = JSON.parse(fieldProjectText) as { magic?: string; doc?: { pages?: any[] } };
    assert(fieldProject.magic, "Saved .presswork file has no magic field.");
    const fieldContent = textAndTableHtml(fieldProject.doc ?? {});
    assert(
      fieldContent.text.some((html) => html.includes("SAMPLE EDIT CHECK") && html.includes("{{date}}")),
      "Saved .presswork does not store the raw {{date}} token in the text frame.",
    );
    assert(
      fieldContent.tables.some((html) => html.includes("{{title}}") && html.includes("{{Name}}")),
      "Saved .presswork does not store the raw {{title}} token in the table cell.",
    );

    // --- Reopen: resolved values must show, raw tokens must stay saved. -----
    await loadProject(fieldProjectFile);
    await waitFor(
      cdp,
      `Boolean(document.querySelector('.page-stage .text-obj[data-obj]')) && document.querySelector('.page-stage')?.textContent.includes('SAMPLE EDIT CHECK')`,
    );
    await waitFor(cdp, "!document.querySelector('.busy-overlay')");
    await waitFor(
      cdp,
      `document.querySelector('.page-stage .table-cell[data-cell-index="0"]')?.textContent.includes('native authored') && document.querySelector('.page-stage')?.textContent.includes(${JSON.stringify(expectedDate)})`,
    );
    console.log("9. Reopened saved .presswork; raw tokens were stored and resolved values render.");

    // --- Export PDF and check the field text is in the page. ---------------
    const beforePdf = await downloadSnapshot(downloads);
    await clickFileAction("Export as PDF");
    await waitFor(cdp, "Boolean(document.querySelector('.preflight-list'))");
    await evaluate(
      cdp,
      `(() => { const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Export PDF'); if (!button) throw new Error('Export PDF button not found'); button.click(); })()`,
    );
    const fieldPdfFile = await waitForNewExtension(downloads, ".pdf", beforePdf);
    await waitFor(cdp, "!document.querySelector('.busy-overlay') && !document.querySelector('.modal-backdrop')");
    const fieldPdfText = pdfText(fieldPdfFile);
    assert(pdfContains(fieldPdfText, expectedDate), `Exported PDF does not contain the date field text "${expectedDate}". PDF text: ${fieldPdfText.slice(0, 500)}`);
    assert(pdfContains(fieldPdfText, "native authored"), "Exported PDF does not contain the title field text.");
    console.log("10. Exported PDF contains both resolved live-field values.");

    // --- Export PNG and compare the changed regions with the baseline. -----
    const fieldPngFile = await exportPng();
    const fieldPng = decodePng(new Uint8Array(await Bun.file(fieldPngFile).arrayBuffer()));
    assert(fieldPng.width === baselinePng.width && fieldPng.height === baselinePng.height, "PNG export size changed.");
    const pngScale = fieldPng.width / 612;
    const textFrameChanged = changedInRect(
      baselinePng,
      fieldPng,
      { x: 72, y: 36, w: 468, h: 36 },
      pngScale,
    );
    const tableChanged = changedInRect(
      baselinePng,
      fieldPng,
      { x: 72, y: 288, w: 360, h: 100 },
      pngScale,
    );
    assert(textFrameChanged > 100, `PNG text frame did not change after inserting the date field (${textFrameChanged} px).`);
    assert(tableChanged > 50, `PNG table cell did not change after inserting the title field (${tableChanged} px).`);
    const fieldPngTotalChanged = totalChanged(baselinePng, fieldPng);
    console.log(
      `11. Exported PNG reflects the fields (text frame ${textFrameChanged} px, table ${tableChanged} px changed).`,
    );
    assert(fieldPngTotalChanged > 0, "PNG export did not change after inserting fields.");

    // --- CSV template merge. ------------------------------------------------
    await clickRibbonTab("Insert");
    await waitFor(cdp, "Boolean(document.querySelector('.ribbon button') && [...document.querySelectorAll('.ribbon button')].some((b) => b.textContent.trim() === 'Merge CSV'))");
    const csv = "Name,City\nAda,Bath\nBen,Leeds\n";
    await evaluate(
      cdp,
      `(() => {
        const input = document.querySelector('input[type="file"][accept*=".csv"]');
        if (!input) throw new Error('CSV input not found');
        const transfer = new DataTransfer();
        transfer.items.add(new File([${JSON.stringify(csv)}], 'people.csv', { type: 'text/csv' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
    );
    await waitFor(cdp, "document.querySelector('.pane-count')?.textContent.trim() === '2'");
    await waitFor(
      cdp,
      "document.querySelector('.page-stage')?.textContent.includes('Ada') && !document.querySelector('.page-stage')?.textContent.includes('{{Name}}')",
    );
    const mergedProjectFile = await saveProject();
    const mergedProject = JSON.parse(await Bun.file(mergedProjectFile).text()) as { doc?: { pages?: any[] } };
    const mergedPages = mergedProject.doc?.pages ?? [];
    assert(mergedPages.length === 2, `CSV merge made ${mergedPages.length} pages instead of 2.`);
    const mergedIds = collectObjectIds(mergedProject.doc ?? {});
    assert(mergedIds.length > 0, "CSV merge produced no objects.");
    assert(new Set(mergedIds).size === mergedIds.length, "CSV merge duplicated object IDs across pages.");
    const mergedContent = textAndTableHtml(mergedProject.doc ?? {});
    assert(
      mergedContent.tables.some((html) => html.includes("Ada") && html.includes("{{title}}")),
      "CSV merge did not put Ada into the first page table cell.",
    );
    assert(
      mergedContent.tables.some((html) => html.includes("Ben") && html.includes("{{title}}")),
      "CSV merge did not put Ben into the second page table cell.",
    );
    await clickElementExpr(cdp, "document.querySelectorAll('.thumb-card')[1]");
    await waitFor(
      cdp,
      "document.querySelector('.page-stage')?.textContent.includes('Ben') && !document.querySelector('.page-stage')?.textContent.includes('{{Name}}')",
    );
    await clickElementExpr(cdp, "document.querySelectorAll('.thumb-card')[0]");
    await waitFor(cdp, "document.querySelector('.page-stage')?.textContent.includes('Ada')");
    console.log(`12. CSV merge produced 2 pages with ${mergedIds.length} unique object IDs and Ada/Ben content.`);

    // Capture PNG before Word paste (same 2-page document, page 1 current).
    const preWordPngFile = await exportPng();
    const preWordPng = decodePng(new Uint8Array(await Bun.file(preWordPngFile).arrayBuffer()));

    // --- Paste Word HTML with a heading and list into a new text box. ------
    await clickRibbonTab("Home");
    await clickRibbonButton("Text box");
    await waitFor(cdp, "Boolean(document.querySelector('.page-stage .text-body.editable'))");
    const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><body>
      <h1>WORD HEADING</h1>
      <p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;&nbsp;</span></span>WORD BULLET ONE</p>
      <p class="MsoListParagraphCxSpLast" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;</span></span>WORD BULLET TWO</p>
      <p class="MsoNormal">WORD BODY</p>
    </body></html>`;
    const wordId = await evaluate(
      cdp,
      `(() => {
        const editable = document.querySelector('.page-stage .text-body.editable');
        if (!editable) throw new Error('New text box is not editable');
        const wrap = editable.closest('.text-obj');
        const id = wrap?.getAttribute('data-obj');
        if (!id) throw new Error('New text box has no object id');
        const range = document.createRange();
        range.selectNodeContents(editable);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const transfer = new DataTransfer();
        transfer.setData('text/html', ${JSON.stringify(wordHtml)});
        transfer.setData('text/plain', 'WORD HEADING\\nWORD BULLET ONE\\nWORD BULLET TWO\\nWORD BODY');
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
        editable.dispatchEvent(event);
        return id;
      })()`,
    );
    await waitFor(
      cdp,
      "document.querySelector('.page-stage .text-body.editable')?.textContent.includes('WORD BULLET TWO')",
    );
    const editingWord = await evaluate(
      cdp,
      `(() => {
        const editable = document.querySelector('.page-stage .text-body.editable');
        const h1 = editable?.querySelector('h1');
        const ul = editable?.querySelector('ul');
        const li = ul?.querySelector('li');
        if (!editable || !h1 || !ul || !li) return null;
        const hs = getComputedStyle(h1);
        const ls = getComputedStyle(li);
        return {
          h1Text: h1.textContent,
          h1Size: parseFloat(hs.fontSize),
          h1Weight: hs.fontWeight,
          h1Margin: parseFloat(hs.marginTop),
          listStyle: getComputedStyle(ul).listStyleType,
          liDisplay: ls.display,
          items: [...ul.querySelectorAll('li')].map((item) => item.textContent),
          raw: editable.innerHTML,
        };
      })()`,
    );
    assert(editingWord, "Pasted Word HTML did not create h1/ul/li elements in the editor.");
    assert(editingWord.h1Text === "WORD HEADING", `Unexpected heading text: ${editingWord.h1Text}`);
    assert(editingWord.items.length === 2 && editingWord.items[0] === "WORD BULLET ONE" && editingWord.items[1] === "WORD BULLET TWO", "Word list items did not keep their text.");
    assert(editingWord.h1Size >= 20, `Word heading is not larger than body text (${editingWord.h1Size}px).`);
    assert(editingWord.h1Weight === "700" || editingWord.h1Weight === "bold", `Word heading is not bold (${editingWord.h1Weight}).`);
    assert(editingWord.listStyle !== "none", "Word list has no visible list marker style.");
    assert(editingWord.liDisplay === "list-item", "Word list items are not rendered as list items.");
    await evaluate(cdp, "document.querySelector('.page-stage .text-body.editable')?.blur()");
    await waitFor(cdp, "!document.querySelector('.page-stage .text-body.editable')");
    await waitFor(
      cdp,
      `Boolean(document.querySelector('.page-stage .text-obj[data-obj="${wordId}"] h1')) && document.querySelector('.page-stage .text-obj[data-obj="${wordId}"]')?.textContent.includes('WORD BULLET TWO')`,
    );
    const wordBox = await evaluate(
      cdp,
      `(() => {
        const el = document.querySelector('.page-stage .text-obj[data-obj="${wordId}"]');
        return { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.style.width), h: parseFloat(el.style.height) };
      })()`,
    );
    console.log("13. Word HTML pasted into the editor; heading and list styles are present.");

    // --- PNG and PDF after Word paste. --------------------------------------
    const afterWordPngFile = await exportPng();
    const afterWordPng = decodePng(new Uint8Array(await Bun.file(afterWordPngFile).arrayBuffer()));
    const wordScale = afterWordPng.width / 612;
    const wordChanged = changedInRect(preWordPng, afterWordPng, wordBox, wordScale);
    assert(wordChanged > 100, `PNG did not show the pasted Word text (${wordChanged} px changed in the text box).`);
    const wordBands = diffInkBands(preWordPng, afterWordPng, wordBox, wordScale);
    assert(wordBands.length === 4, `PNG Word paste expected 4 text bands (heading, 2 list items, body), got ${wordBands.length}.`);
    const [headingBand, bulletOneBand, bulletTwoBand, bodyBand] = wordBands;
    assert(
      headingBand.height >= bodyBand.height * 1.5,
      `PNG heading band (${headingBand.height}px) is not clearly taller than the body band (${bodyBand.height}px).`,
    );
    for (const [index, band] of [bulletOneBand, bulletTwoBand].entries()) {
      assert(band.runs.length >= 2, `PNG list item ${index + 1} has no separate bullet marker and text runs.`);
      const marker = band.runs[0];
      const text = band.runs[1];
      assert(marker.x1 - marker.x0 < text.x1 - text.x0, `PNG list item ${index + 1} marker is wider than its text run.`);
      assert(text.x0 - marker.x1 >= 4, `PNG list item ${index + 1} has no gap after its bullet marker.`);
      assert(band.xMin > bodyBand.xMin, `PNG list item ${index + 1} starts at the body left edge instead of a hanging marker.`);
    }

    const beforeWordPdf = await downloadSnapshot(downloads);
    await clickFileAction("Export as PDF");
    await waitFor(cdp, "Boolean(document.querySelector('.preflight-list'))");
    await evaluate(
      cdp,
      `(() => { const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Export PDF'); if (!button) throw new Error('Export PDF button not found'); button.click(); })()`,
    );
    const wordPdfFile = await waitForNewExtension(downloads, ".pdf", beforeWordPdf);
    await waitFor(cdp, "!document.querySelector('.busy-overlay') && !document.querySelector('.modal-backdrop')");
    const wordPdfText = pdfText(wordPdfFile);
    assert(pdfContains(wordPdfText, "WORD HEADING"), "Exported PDF does not contain the Word heading.");
    assert(pdfContains(wordPdfText, "WORD BODY"), "Exported PDF does not contain the Word body paragraph.");
    assert(/•\s*WORD\s*BULLET\s*ONE/i.test(wordPdfText), `Exported PDF does not show the first list marker: ${wordPdfText.slice(0, 500)}`);
    assert(/•\s*WORD\s*BULLET\s*TWO/i.test(wordPdfText), "Exported PDF does not show the second list marker.");
    const headingSize = pdfTextFontSize(wordPdfFile, "WORD HEADING");
    const bodySize = pdfTextFontSize(wordPdfFile, "WORD BODY");
    assert(headingSize != null && bodySize != null, "Could not read Word heading/body font sizes from the exported PDF.");
    assert(headingSize > bodySize * 1.2, `Word heading (${headingSize}pt) is not styled larger than body (${bodySize}pt) in the PDF.`);
    console.log(
      `14. PNG and PDF show the Word paste (PNG ${wordChanged} px changed; PDF heading ${headingSize}pt vs body ${bodySize}pt, list markers present).`,
    );

    console.log("\nEnd-to-end check passed.");
  } finally {
    await cleanup();
  }
}

run().catch((error) => {
  console.error(`\n${firstLine(error)}`);
  process.exit(1);
});
