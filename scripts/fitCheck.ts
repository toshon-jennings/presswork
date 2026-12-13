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

const USAGE = `Shrink-to-fit check: editor against PNG export.

  bun run fitcheck <file.pub>

Options:
  --out <dir>   where to write the output (default fixtures/diff/<name>/fit)
  -h, --help    show this text

Needs Google Chrome. Set CHROME_PATH if Chrome is not in the usual place.`;

const COMMAND_TIMEOUT_MS = 180000;

interface FrameCheck {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  setSize: number;
  fitScale: number;
  /** True when the height, not just the width, made the text shrink. */
  shrunk: boolean;
  /** How far the rightmost DOM text line passes the body's right edge, in pt. */
  pastRight: number;
  /** The widest DOM text line, in pt. */
  widestLine: number;
  /** How far the canvas layout draws past the frame's right edge, in pt. */
  canvasPast: number;
  /** True when the width, not the height, forced the text to shrink. */
  narrow: boolean;
  boxH: number;
  canvasHeight: number;
  editorHeight: number;
  editorFont: number;
  lines: number;
  colW: number;
  bodyWidth: number;
  lineWidths: number[];
  domLineWidths: number[];
  domFont: string;
  canvasFont: string;
}

interface PageCheck {
  index: number;
  frames: FrameCheck[];
}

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
  narrow: number;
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

    const all = measured.pages.flatMap((entry) => entry.frames.map((frame) => ({ page: entry.index + 1, frame })));
    const shrunk = all.filter((entry) => entry.frame.shrunk);
    // A line wider than the body is cut at the frame edge, exactly like a
    // frame too short for its text, but shrink-to-fit only looks at height.
    const wide = all.filter((entry) => entry.frame.pastRight > 1 || entry.frame.canvasPast > 1);
    const lines: string[] = [
      `Shrink-to-fit check — ${name}`,
      `Original size: ${Math.round(measured.pageW)} × ${Math.round(measured.pageH)} pt`,
      `Shrunk frames: ${shrunk.length}`,
      "",
      "Page  Frame                    Fit    Canvas    Editor    Frame   Editor fits",
    ];
    let mismatches = 0;
    let roundingClips = 0;
    for (const { page, frame } of shrunk) {
      // The bug is an extra line: the browser broke a line the canvas kept.
      // A line box can also render a fraction taller, which is a 1 pt shave at
      // most; count that separately instead of hiding it.
      const extraLine = frame.domLineWidths.length > frame.lines;
      const tooTall = frame.editorHeight > frame.boxH + 1.1;
      const fits = !extraLine && !tooTall;
      if (!fits) mismatches++;
      else if (frame.editorHeight > frame.boxH + 0.05) roundingClips++;
      lines.push(
        `${String(page).padStart(4)}  ${frame.name.slice(0, 22).padEnd(22)}  ${(Math.round(frame.fitScale * 100) + "%").padStart(4)}  ` +
          `${(frame.canvasHeight.toFixed(1) + " pt").padStart(8)}  ${(frame.editorHeight.toFixed(1) + " pt").padStart(8)}  ` +
          `${(frame.boxH.toFixed(1) + " pt").padStart(7)}  ${fits ? (frame.editorHeight > frame.boxH + 0.05 ? `+${(frame.editorHeight - frame.boxH).toFixed(1)}` : "yes") : "NO"}`,
      );
      if (!fits) {
        lines.push(
          `      canvas wraps ${frame.lines} line(s) at ${frame.colW.toFixed(1)} pt: ${frame.lineWidths
            .map((width) => width.toFixed(1))
            .join(", ")}`,
        );
        lines.push(
          `      editor body ${frame.bodyWidth.toFixed(1)} pt wide, base font ${frame.editorFont.toFixed(1)} px ` +
            `(set ${frame.setSize} × ${frame.fitScale.toFixed(3)} = ${(frame.setSize * frame.fitScale).toFixed(1)})`,
        );
        lines.push(`      DOM lines: ${frame.domLineWidths.join(", ")}`);
        lines.push(`      DOM font: ${frame.domFont}`);
        lines.push(`      canvas font: ${frame.canvasFont}`);
      }
    }
    const worst = shrunk.reduce(
      (best, { frame }) => {
        const delta = Math.abs(frame.editorHeight - frame.canvasHeight);
        return delta > best.delta ? { delta, frame } : best;
      },
      { delta: 0, frame: null as FrameCheck | null },
    );
    lines.push("");
    lines.push(
      worst.frame
        ? `Largest editor/PNG height gap: ${worst.delta.toFixed(1)} pt (${worst.frame.name}, ${worst.frame.lines} lines).`
        : "No frame shrank in this file.",
    );
    lines.push(
      mismatches
        ? `Editor clips ${mismatches} shrunk frame(s): the DOM wraps more lines than the PNG or is more than 1 pt too tall.`
        : "Every shrunk frame keeps the PNG's line count and fits its box within 1 pt in the editor.",
    );
    if (roundingClips) {
      lines.push(
        `${roundingClips} frame(s) sit 1 pt taller than the box from line-box rounding, with the same lines as the PNG.`,
      );
    }
    if (wide.length) {
      lines.push("");
      lines.push(
        `Wide lines: ${wide.length} frame(s) draw text past the right edge of the text body, so the edge cuts it.`,
      );
      lines.push("");
      lines.push("Page  Frame                    Fit  Column   Widest  Past edge  Canvas");
      for (const { page, frame } of wide) {
        lines.push(
          `${String(page).padStart(4)}  ${frame.name.slice(0, 22).padEnd(22)}  ${(Math.round(frame.fitScale * 100) + "%").padStart(4)}  ` +
            `${(frame.bodyWidth.toFixed(1) + " pt").padStart(7)}  ${(frame.widestLine.toFixed(1) + " pt").padStart(7)}  ` +
            `${("+" + frame.pastRight.toFixed(1) + " pt").padStart(9)}  ${frame.canvasPast ? "+" + frame.canvasPast.toFixed(1) : "-"}`,
        );
        lines.push(
          `      canvas wraps ${frame.lines} line(s) at ${frame.colW.toFixed(1)} pt: ${frame.lineWidths
            .map((width) => width.toFixed(1))
            .join(", ")}` + (frame.canvasPast ? `; the canvas paints ${frame.canvasPast.toFixed(1)} pt past the frame` : ""),
        );
        lines.push(`      DOM lines: ${frame.domLineWidths.join(", ")}`);
      }
    } else {
      lines.push("");
      lines.push(`No line is drawn past its frame: the widest of ${all.length} text frame(s) stays inside.`);
    }
    const narrow = all.filter((entry) => entry.frame.narrow);
    if (narrow.length) {
      lines.push("");
      lines.push(
        `Too narrow for the text: ${narrow.length} frame(s) shrank to fit the width, not the height. At the set size the text is wider than the frame, and the fitted line ends at the frame edge.`,
      );
      lines.push("");
      lines.push("Page  Frame                    Fit   Column   Widest  Height left");
      for (const { page, frame } of narrow) {
        const widest = frame.lineWidths.length ? Math.max(...frame.lineWidths) : 0;
        lines.push(
          `${String(page).padStart(4)}  ${frame.name.slice(0, 22).padEnd(22)}  ${(Math.round(frame.fitScale * 100) + "%").padStart(4)}  ` +
            `${(frame.colW.toFixed(1) + " pt").padStart(7)}  ${(widest.toFixed(1) + " pt").padStart(7)}  ` +
            `${((frame.boxH - frame.canvasHeight).toFixed(1) + " pt").padStart(10)}`,
        );
      }
    }

    const report = `${lines.join("\n")}\n`;
    await Bun.write(join(target, "fit-report.txt"), report);
    console.log(`\n${report.trimEnd()}`);

    const sheet = (await evaluate(cdp, "window.__pressworkFit.buildSheet()")) as SheetResult;
    console.log(`\nText past the edge in ${sheet.wide} frame(s); too narrow for their text in ${sheet.narrow}.`);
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
    if (mismatches || wide.length) {
      const parts: string[] = [];
      if (mismatches) parts.push(`${mismatches} shrunk frame(s) do not fit in the editor, though the PNG does.`);
      if (wide.length) parts.push(`${wide.length} frame(s) cut text at the right edge.`);
      console.error(`\n${parts.join(" ")}`);
      return 1;
    }
    return 0;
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
