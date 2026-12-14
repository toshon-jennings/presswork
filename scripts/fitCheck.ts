/**
 * Editor-versus-PNG check for shrink-to-fit.
 *
 *   bun run fitcheck <file.pub>
 *
 * The PNG exporter paints from the canvas layout; the editor wraps real HTML.
 * This script measures each frame that shrink-to-fit reduces in both places
 * and writes a contact sheet that puts the editor's frame beside the PNG crop.
 * Output goes to fixtures/diff/<name>/fit/. Dev-only.
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fitReport, type PageCheck } from "../src/format/fitReport";

const USAGE = `Shrink-to-fit check: editor against PNG export.

  bun run fitcheck <file.pub>

Options:
  --out <dir>   where to write the output (default fixtures/diff/<name>/fit)
  -h, --help    show this text

Needs Google Chrome. Set CHROME_PATH if Chrome is not in the usual place.`;

const COMMAND_TIMEOUT_MS = 180000;

interface MeasureResult {
  pageW: number;
  pageH: number;
  pages: PageCheck[];
}

interface SheetResult {
  width: number;
  height: number;
  shrunk: number;
  overflows: number;
  wide: number;
}

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0].trim().replace(/^Uncaught\s+/, "") || "The check failed without a message.";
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

class Cdp {
  private ws: WebSocket;
  private nextId = 0;
  private waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message?: string } };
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
    entrypoints: [join(import.meta.dir, "fitCheckPage.ts")],
    target: "browser",
    format: "iife",
    minify: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success || !result.outputs.length) {
    const detail = result.logs.map((log) => String(log)).join("\n");
    throw new Error(`Could not build the browser half of the check.\n${detail}`);
  }
  return result.outputs[0].text();
}

async function run(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes("-h") || argv.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  let pubPath = "";
  let outDir = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") outDir = argv[++i] ?? "";
    else if (argv[i].startsWith("-")) fail(`Unknown option ${argv[i]}.\n\n${USAGE}`);
    else if (!pubPath) pubPath = argv[i];
    else fail(`Too many files.\n\n${USAGE}`);
  }
  if (!pubPath) fail(`Give the .pub file to check.\n\n${USAGE}`);
  pubPath = resolve(pubPath);
  if (!existsSync(pubPath)) fail(`No file at ${pubPath}.`);

  const name = basename(pubPath, extname(pubPath));
  const target = resolve(outDir || join("fixtures", "diff", name, "fit"));
  await mkdir(target, { recursive: true });

  const chrome = findChrome();
  if (!chrome) fail("No Chrome or Chromium found. Install Chrome, or set CHROME_PATH to the binary.");

  // The editor's own stylesheet resets paragraph margins and heading spacing;
  // without it the DOM measurement would use the browser's defaults.
  const styles = await Bun.file(join(import.meta.dir, "..", "src", "styles.css")).text();
  const bundle = await buildBrowserBundle();
  const profile = await mkdtemp(join(tmpdir(), "presswork-fit-"));
  const { proc, port } = await launchChrome(chrome, profile);
  let cdp: Cdp | null = null;
  const cleanup = async () => {
    cdp?.close();
    proc.kill();
    await rm(profile, { recursive: true, force: true });
  };

  try {
    const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" });
    if (!targetResponse.ok) throw new Error(`Chrome would not open a page (HTTP ${targetResponse.status}).`);
    const page = (await targetResponse.json()) as { webSocketDebuggerUrl?: string };
    if (!page.webSocketDebuggerUrl) throw new Error("Chrome opened no debugging socket.");
    cdp = await Cdp.open(page.webSocketDebuggerUrl, 15000);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1200,
      height: 1600,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(
      cdp,
      `document.open();document.write(${JSON.stringify(
        `<!doctype html><html><head><style>${styles}</style></head><body></body></html>`,
      )});document.close();`,
    );
    await evaluate(cdp, bundle);
    if (!(await evaluate(cdp, "typeof window.__pressworkFit === 'object'"))) {
      throw new Error("The browser half of the check did not load.");
    }

    const pubBase64 = Buffer.from(await Bun.file(pubPath).arrayBuffer()).toString("base64");
    console.log(`Importing ${basename(pubPath)} and measuring the editor…`);
    const measured = (await evaluate(
      cdp,
      `window.__pressworkFit.measure(${JSON.stringify({ pubBase64, fileName: basename(pubPath) })})`,
    )) as MeasureResult;

    // The decision and the report text live in src/format/fitReport.ts, so
    // `bun test` runs this same path on made-up frames.
    const report = fitReport({
      name,
      pageW: measured.pageW,
      pageH: measured.pageH,
      pages: measured.pages,
    });
    const reportText = report.text;
    await Bun.write(join(target, "fit-report.txt"), reportText);
    console.log(`\n${reportText.trimEnd()}`);

    const sheet = (await evaluate(cdp, "window.__pressworkFit.buildSheet()")) as SheetResult;
    console.log(`\nText past the edge in ${sheet.wide} frame(s).`);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: sheet.width,
      height: sheet.height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await Bun.sleep(200);
    const screenshot = (await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: sheet.width, height: sheet.height, scale: 1 },
    })) as { data: string };
    const sheetPath = join(target, "editor-vs-png.png");
    await Bun.write(sheetPath, Buffer.from(screenshot.data, "base64"));
    console.log(`\nSheet:  ${sheetPath}`);
    console.log(`Report: ${join(target, "fit-report.txt")}`);
    if (report.exitCode) console.error(`\n${report.problems.join(" ")}`);
    return report.exitCode;
  } finally {
    await cleanup();
  }
}

run()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`\n${firstLine(error)}\n`);
    process.exit(1);
  });
