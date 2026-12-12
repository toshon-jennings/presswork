/**
 * Page-by-page diff harness: import a Publisher file, render every page, and
 * compare it with a reference PDF.
 *
 *   bun run diff <file.pub> <reference.pdf>
 *   bun run diff <file.pub> --self
 *
 * The reference PDF is rasterised with pdftoppm (poppler) or mutool (mupdf).
 * The Presswork pages are rendered by the app's own PNG exporter inside
 * headless Chrome, so the harness sees exactly what the editor and PDF export
 * do. Output goes to fixtures/diff/<name>/: page-N.png, contact-sheet.png,
 * report.txt and, with --self, the PDF the app exported.
 *
 * Dev-only: nothing in the app imports this file.
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import type { PubImportReport } from "../src/format/pub/index";

const USAGE = `Page-by-page import diff.

  bun run diff <file.pub> <reference.pdf>   compare with a Publisher-exported PDF
  bun run diff <file.pub> --self            use Presswork's own PDF export

Options:
  --out <dir>   where to write the output (default fixtures/diff/<name>)
  --dpi <n>     resolution for the reference PDF (default 110)
  --preview <n> width of one page in the contact sheet (default 420)
  -h, --help    show this text

Needs pdftoppm (poppler) or mutool (mupdf-tools), and Google Chrome.
Set CHROME_PATH if Chrome is not in the usual place.`;

/** Chrome cannot capture an image taller than this, so the sheet is scaled to fit. */
const MAX_SHEET_HEIGHT = 16000;
/** No single Chrome command may take longer than this. */
const COMMAND_TIMEOUT_MS = 180000;

interface Rasteriser {
  kind: "pdftoppm" | "mutool";
  path: string;
}

interface PageScore {
  mean: number;
  changed: number;
}

interface ScoreSummary {
  scores: Array<PageScore | null>;
  extraReferencePages: number;
  sheet: { width: number; height: number };
}

interface RenderSummary {
  pageCount: number;
  pageW: number;
  pageH: number;
  report: PubImportReport;
}

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/** One readable line from an error, without a stack from a minified bundle. */
function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const line = message.split("\n")[0].trim().replace(/^Uncaught\s+/, "");
  // A Chrome exception starts with the class name, which the minified bundle
  // renames. Drop it so the importer's own sentence is what the user reads.
  return line.replace(/^[A-Za-z_$][\w$]{0,40}:\s+/, "") || "The harness failed without a message.";
}

function parseArguments(argv: string[]) {
  const options = {
    pubPath: "",
    referencePath: "",
    outDir: "",
    dpi: 110,
    previewWidth: 420,
    self: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg === "--self") {
      options.self = true;
    } else if (arg === "--out") {
      options.outDir = argv[++i] ?? "";
    } else if (arg === "--dpi") {
      options.dpi = Number(argv[++i]);
    } else if (arg === "--preview") {
      options.previewWidth = Number(argv[++i]);
    } else if (arg.startsWith("-")) {
      fail(`Unknown option ${arg}.\n\n${USAGE}`);
    } else if (!options.pubPath) {
      options.pubPath = arg;
    } else if (!options.referencePath) {
      options.referencePath = arg;
    } else {
      fail(`Too many files. Give one .pub file and one reference PDF.\n\n${USAGE}`);
    }
  }
  return options;
}

function findRasteriser(): Rasteriser | null {
  const pdftoppm = Bun.which("pdftoppm");
  if (pdftoppm) return { kind: "pdftoppm", path: pdftoppm };
  const mutool = Bun.which("mutool");
  if (mutool) return { kind: "mutool", path: mutool };
  return null;
}

function findChrome(): string | null {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "google-chrome",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
  ];
  for (const candidate of candidates) {
    if (candidate.includes("/")) {
      if (existsSync(candidate)) return candidate;
      continue;
    }
    const found = Bun.which(candidate);
    if (found) return found;
  }
  return null;
}

function pageNumber(file: string): number {
  const match = /(\d+)\.png$/.exec(file);
  return match ? Number(match[1]) : 0;
}

async function rasterise(
  tool: Rasteriser,
  pdfPath: string,
  directory: string,
  dpi: number,
): Promise<string[]> {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  const prefix = join(directory, "page");
  const command =
    tool.kind === "pdftoppm"
      ? [tool.path, "-r", String(dpi), "-png", pdfPath, prefix]
      : [tool.path, "draw", "-r", String(dpi), "-o", `${prefix}-%d.png`, pdfPath];
  const proc = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
  const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  if (code !== 0) {
    throw new Error(`Rasterising the reference PDF failed (${tool.kind} exited ${code}).\n${stderr.trim()}`);
  }
  const files = (await readdir(directory)).filter((file) => file.endsWith(".png")).sort((a, b) => pageNumber(a) - pageNumber(b));
  if (!files.length) throw new Error(`No page images came out of ${basename(pdfPath)}. Is the PDF readable?`);
  return files.map((file) => join(directory, file));
}

/** Width and height in pixels from a PNG's IHDR chunk. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x89504e47) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** A raster page's size in points, from its pixel size and the DPI it was made at. */
async function referencePageSize(file: string, dpi: number): Promise<{ width: number; height: number } | null> {
  const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
  const size = pngSize(bytes);
  if (!size) return null;
  return { width: (size.width / dpi) * 72, height: (size.height / dpi) * 72 };
}

function describePaper(reference: { width: number; height: number } | null, pageW: number, pageH: number): string {
  const pt = (value: number) => Math.round(value);
  if (!reference) return `Page size: ${pt(pageW)} × ${pt(pageH)} pt (reference size unknown)`;
  const same = Math.abs(reference.width - pageW) <= 2 && Math.abs(reference.height - pageH) <= 2;
  const rotated = Math.abs(reference.width - pageH) <= 2 && Math.abs(reference.height - pageW) <= 2;
  const shown = `${pt(reference.width)} × ${pt(reference.height)} pt`;
  if (same) return `Page size: ${pt(pageW)} × ${pt(pageH)} pt, matching the reference`;
  if (rotated) return `Page size: import ${pt(pageW)} × ${pt(pageH)} pt, reference ${shown} — orientation differs`;
  return `Page size: import ${pt(pageW)} × ${pt(pageH)} pt, reference ${shown} — the paper size or orientation may differ`;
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
      // The timer must be cleared, or a finished command still waits for it
      // before the process can exit.
      const timer = setTimeout(() => {
        rejectOpening(new Error("Chrome did not accept a debugging connection."));
      }, timeoutMs);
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

  /** A hung renderer must not hold the terminal forever. */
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
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const description: string =
      result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "Evaluation failed.";
    throw new Error(firstLine(description));
  }
  return result.result?.value;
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

async function buildBrowserBundle(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, "diffPage.ts")],
    target: "browser",
    format: "iife",
    minify: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success || !result.outputs.length) {
    const detail = result.logs.map((log) => String(log)).join("\n");
    throw new Error(`Could not build the browser half of the harness.\n${detail}`);
  }
  return result.outputs[0].text();
}

function dataUrlFor(bytes: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
}

function scoreTable(scores: Array<PageScore | null>): string[] {
  const percent = (value: number | null | undefined) => (value == null ? "n/a" : `${value.toFixed(2)}%`);
  const lines = ["Page   Mean difference   Pixels over threshold"];
  scores.forEach((score, index) => {
    lines.push(`${String(index + 1).padStart(4)}   ${percent(score?.mean).padStart(15)}   ${percent(score?.changed).padStart(21)}`);
  });
  return lines;
}

async function run(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  if (!options.pubPath) fail(`Give the .pub file to import.\n\n${USAGE}`);
  if (!options.self && !options.referencePath) fail(`Give the reference PDF, or use --self.\n\n${USAGE}`);
  if (!Number.isFinite(options.dpi) || options.dpi <= 0) fail("--dpi needs a positive number.");
  if (!Number.isFinite(options.previewWidth) || options.previewWidth < 120) fail("--preview needs a number of 120 or more.");

  const pubPath = resolve(options.pubPath);
  if (!existsSync(pubPath)) fail(`No file at ${pubPath}.`);
  const name = basename(pubPath, extname(pubPath));
  const outDir = resolve(options.outDir || join("fixtures", "diff", name));
  await mkdir(outDir, { recursive: true });

  const rasteriser = findRasteriser();
  const chrome = findChrome();
  if (!chrome) fail("No Chrome or Chromium found. Install Chrome, or set CHROME_PATH to the binary.");
  if (!rasteriser) {
    fail(
      "No PDF rasteriser found. Install poppler (pdftoppm) or mupdf-tools (mutool):\n" +
        "  brew install poppler\n" +
        "  brew install mupdf-tools\n" +
        "Then run this command again.",
    );
  }

  let referenceFiles: string[] = [];
  let referenceLabel = "";
  if (!options.self) {
    const referencePath = resolve(options.referencePath);
    if (!existsSync(referencePath)) fail(`No file at ${referencePath}.`);
    referenceFiles = await rasterise(rasteriser, referencePath, join(outDir, "ref"), options.dpi);
    referenceLabel = basename(referencePath);
  }

  const bundle = await buildBrowserBundle();
  const profile = await mkdtemp(join(tmpdir(), "presswork-diff-"));
  const { proc, port } = await launchChrome(chrome, profile);
  let cdp: Cdp | null = null;
  let cleanedUp = false;
  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    cdp?.close();
    proc.kill();
    await rm(profile, { recursive: true, force: true });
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
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1200,
      height: 1600,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(cdp, bundle);
    const ready = await evaluate(cdp, "typeof window.__pressworkDiff === 'object'");
    if (!ready) throw new Error("The browser half of the harness did not load.");

    // A shorter run must not leave a longer run's pages behind.
    for (const file of await readdir(outDir)) {
      if (/^page-\d+\.png$/.test(file)) await rm(join(outDir, file), { force: true });
    }

    const pubBase64 = Buffer.from(await Bun.file(pubPath).arrayBuffer()).toString("base64");
    console.log(`Importing ${basename(pubPath)} (${(Bun.file(pubPath).size / 1024).toFixed(0)} kB)…`);
    const rendered = (await evaluate(
      cdp,
      `window.__pressworkDiff.render(${JSON.stringify({
        pubBase64,
        fileName: basename(pubPath),
        wantPdf: options.self,
        // Same pixels per point as the reference raster, so 1 pt is 1 pt in both
        // images before they are compared.
        scale: Math.min(2, Math.max(1, options.dpi / 72)),
      })})`,
    )) as RenderSummary | { error: string };
    if ("error" in rendered) throw new Error(`Import failed: ${firstLine(rendered.error)}`);
    const summary = rendered as RenderSummary;

    console.log(`Rendered ${summary.pageCount} page(s) at ${Math.round(summary.pageW)} × ${Math.round(summary.pageH)} pt.`);

    for (let index = 0; index < summary.pageCount; index++) {
      const png = (await evaluate(cdp, `window.__pressworkDiff.pagePng(${index})`)) as string;
      await Bun.write(join(outDir, `page-${index + 1}.png`), Buffer.from(png.split(",")[1] ?? "", "base64"));
    }

    if (options.self) {
      const pdf = (await evaluate(cdp, "window.__pressworkDiff.pdfBase64()")) as string;
      const pdfPath = join(outDir, "reference.presswork.pdf");
      await Bun.write(pdfPath, Buffer.from(pdf, "base64"));
      referenceFiles = await rasterise(rasteriser, pdfPath, join(outDir, "ref"), options.dpi);
      referenceLabel = `${basename(pdfPath)} (exported by Presswork)`;
      console.log(`Exported Presswork's own PDF for the reference: ${pdfPath}`);
    }

    const referenceDataUrls: string[] = [];
    for (const file of referenceFiles) {
      referenceDataUrls.push(dataUrlFor(new Uint8Array(await Bun.file(file).arrayBuffer())));
    }
    if (referenceDataUrls.length < summary.pageCount) {
      console.log(`The reference has ${referenceDataUrls.length} page(s); the remaining import pages stay unscored.`);
    }
    for (let index = 0; index < referenceDataUrls.length; index++) {
      await evaluate(cdp, `window.__pressworkDiff.setReference(${index}, ${JSON.stringify(referenceDataUrls[index])})`);
    }

    const scored = (await evaluate(
      cdp,
      `window.__pressworkDiff.score(${JSON.stringify({
        title: name,
        referenceLabel,
        previewWidth: options.previewWidth,
        plumbing: options.self,
        maxHeight: MAX_SHEET_HEIGHT,
      })})`,
    )) as ScoreSummary;

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: scored.sheet.width,
      height: scored.sheet.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const screenshot = (await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: scored.sheet.width, height: scored.sheet.height, scale: 1 },
    })) as { data: string };
    const sheetPath = join(outDir, "contact-sheet.png");
    await Bun.write(sheetPath, Buffer.from(screenshot.data, "base64"));

    const referenceSize = referenceFiles.length ? await referencePageSize(referenceFiles[0], options.dpi) : null;
    const missingFonts = summary.report.fonts.filter((font) => !font.available).map((font) => font.name);
    const lines: string[] = [
      `Presswork import diff — ${name}`,
      `Generated: ${new Date().toISOString()}`,
      `Source: ${pubPath}`,
      `Reference: ${referenceLabel}`,
      `Pages: ${summary.pageCount} · ${describePaper(referenceSize, summary.pageW, summary.pageH)}`,
      `Placeholders: ${summary.report.placeholders} · issues: ${summary.report.issues.length}`,
      `Fonts requested but not installed: ${missingFonts.length ? missingFonts.join(", ") : "none"}`,
    ];
    if (options.self) {
      lines.push("Plumbing check: the reference was exported by Presswork, so these scores test the wiring, not fidelity.");
    }
    lines.push("", ...scoreTable(scored.scores));
    if (scored.extraReferencePages > 0) {
      lines.push("", `The reference PDF has ${scored.extraReferencePages} more page(s) than the import.`);
    }
    if (summary.report.issues.length) {
      lines.push("", "Import report:");
      for (const issue of summary.report.issues) {
        const where = issue.page == null ? "document" : `page ${issue.page}${issue.where ? ` · ${issue.where}` : ""}`;
        lines.push(`  ${where}: ${issue.detail}`);
      }
    }
    const reportText = `${lines.join("\n")}\n`;
    const reportPath = join(outDir, "report.txt");
    await Bun.write(reportPath, reportText);

    console.log("");
    console.log(reportText.trimEnd());
    console.log(`\nPages:         ${join(outDir, "page-1.png")} …`);
    console.log(`Contact sheet: ${sheetPath}`);
    console.log(`Report:        ${reportPath}`);

    if (scored.scores.every((score) => score == null)) {
      throw new Error("No page had a reference image, so there is nothing to score.");
    }
  } finally {
    process.off("SIGINT", onInterrupt);
    await cleanup();
  }
}

run()
  .then(() => 0)
  .catch((error) => {
    console.error(`\n${firstLine(error)}\n`);
    return 1;
  })
  .then((code) => {
    // Chrome and its profile are already gone; exit rather than wait on any
    // socket or timer that survived.
    process.exit(code);
  });
