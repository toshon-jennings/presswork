import { useEffect, useRef, useState } from "react";
import { exportPagePng } from "../../export/png";
import { downloadBlob, safeFilename } from "../../lib/files";
import { drawLoupe, inkPixels, INKS, NUDGE, separate, snap, verdict, type Coverage, type Ink, type Offset } from "../../model/plates";
import type { Doc } from "../../model/types";

/** Trim around the page, in points, where the register marks sit. */
const TRIM = 26;
const LOUPE = 208;
const ZOOM = 8;
const MAX_PIXELS = 4_500_000;

interface Sheet {
  width: number;
  height: number;
  density: number;
  coverage: Coverage;
}

type Offsets = Record<Ink, Offset>;

/** A new sheet always starts out of register, by a different amount each time. */
function misregister(): Offsets {
  const throwOut = (): Offset => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 3 + Math.random() * 4;
    return { x: snap(Math.cos(angle) * distance), y: snap(Math.sin(angle) * distance) };
  };
  return { c: throwOut(), m: throwOut(), y: throwOut(), k: { x: 0, y: 0 } };
}

async function makePlates(doc: Doc, pageIndex: number): Promise<Sheet> {
  const w = doc.pageW + TRIM * 2;
  const h = doc.pageH + TRIM * 2;
  const density = Math.min(2.5, Math.sqrt(MAX_PIXELS / (w * h)));
  const image = new Image();
  image.src = await exportPagePng(doc, pageIndex, density);
  await image.decode();

  const canvas = document.createElement("canvas");
  const width = (canvas.width = Math.round(w * density));
  const height = (canvas.height = Math.round(h * density));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("The browser could not create a canvas.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.scale(density, density);
  ctx.drawImage(image, TRIM, TRIM, doc.pageW, doc.pageH);
  const coverage = separate(ctx.getImageData(0, 0, width, height).data);

  // Register marks go on every plate, so they turn black only when all four agree.
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 1;
  const mid = TRIM / 2;
  for (const [x, y] of [[mid, mid], [w - mid, mid], [mid, h - mid], [w - mid, h - mid]]) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.moveTo(x - 9, y);
    ctx.lineTo(x + 9, y);
    ctx.moveTo(x, y - 9);
    ctx.lineTo(x, y + 9);
    ctx.stroke();
  }
  const marks = ctx.getImageData(0, 0, width, height).data;
  INKS.forEach(({ ink }, index) => {
    const plate = coverage[ink];
    for (let i = 0; i < plate.length; i += 1) plate[i] = Math.max(plate[i], marks[i * 4 + 3]);
    // The colour bar: a solid patch and a half tint of each ink.
    [255, 128].forEach((tone, step) => {
      const left = Math.round((w / 2 + (index * 2 + step - 4) * 14) * density);
      const right = Math.round(left + 14 * density);
      for (let y = Math.round((h - 19) * density); y < Math.round((h - 7) * density); y += 1) {
        plate.fill(tone, y * width + left, y * width + right);
      }
    });
  });
  return { width, height, density, coverage };
}

interface PressCheckProps {
  doc: Doc;
  pageIndex: number;
  active: boolean;
}

export function PressCheck({ doc, pageIndex, active }: PressCheckProps) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [failed, setFailed] = useState(false);
  const [offsets, setOffsets] = useState(misregister);
  const [ink, setInk] = useState<Ink>("m");
  const [at, setAt] = useState<Offset>({ x: TRIM / 2, y: TRIM / 2 });
  const [approved, setApproved] = useState(false);
  const plates = useRef<Partial<Record<Ink, HTMLCanvasElement | null>>>({});
  const root = useRef<HTMLDivElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; from: Offset; scale: number; moved: boolean } | null>(null);
  const printed = useRef<{ doc: Doc; pageIndex: number } | null>(null);

  const w = doc.pageW + TRIM * 2;
  const h = doc.pageH + TRIM * 2;

  // Arrow keys should work as soon as the window opens.
  useEffect(() => root.current?.focus(), []);

  // Edits made in Presswork reach the press when this window comes forward again.
  useEffect(() => {
    if (!active || (printed.current?.doc === doc && printed.current.pageIndex === pageIndex)) return;
    let stale = false;
    setFailed(false);
    makePlates(doc, pageIndex).then(
      (next) => {
        if (stale) return;
        printed.current = { doc, pageIndex };
        setSheet(next);
        setApproved(false);
      },
      () => !stale && setFailed(true),
    );
    return () => {
      stale = true;
    };
  }, [active, doc, pageIndex]);

  useEffect(() => {
    if (!sheet) return;
    for (const { ink: id } of INKS) {
      const canvas = plates.current[id];
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) continue;
      canvas.width = sheet.width;
      canvas.height = sheet.height;
      const pixels = ctx.createImageData(sheet.width, sheet.height);
      inkPixels(id, sheet.coverage[id], pixels.data);
      ctx.putImageData(pixels, 0, 0);
    }
  }, [sheet]);

  useEffect(() => {
    const canvas = loupe.current;
    const ctx = canvas?.getContext("2d");
    if (!sheet || !canvas || !ctx) return;
    const frame = requestAnimationFrame(() => {
      const pixels = ctx.createImageData(canvas.width, canvas.height);
      drawLoupe(sheet.coverage, offsets, { ...sheet, at, zoom: (ZOOM * canvas.width) / LOUPE, size: canvas.width }, pixels.data);
      ctx.putImageData(pixels, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [sheet, offsets, at]);

  const move = (to: (from: Offset) => Offset) => {
    if (ink === "k") return;
    setApproved(false);
    setOffsets((all) => {
      const next = to(all[ink]);
      const clamp = (value: number) => snap(Math.max(-20, Math.min(20, value)));
      return { ...all, [ink]: { x: clamp(next.x), y: clamp(next.y) } };
    });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const by = event.shiftKey ? NUDGE * 4 : NUDGE;
    move((from) => ({ x: from.x + step[0] * by, y: from.y + step[1] * by }));
  };

  /** Dragging moves the chosen plate, one to one with what is on screen. */
  const dragging = (scaleOf: (el: HTMLElement) => number, onClick?: (point: Offset) => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, from: offsets[ink], scale: scaleOf(e.currentTarget), moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const held = drag.current;
      if (!held) return;
      const dx = e.clientX - held.x;
      const dy = e.clientY - held.y;
      if (!held.moved && Math.hypot(dx, dy) < 3) return;
      held.moved = true;
      move(() => ({ x: held.from.x + dx / held.scale, y: held.from.y + dy / held.scale }));
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const held = drag.current;
      drag.current = null;
      if (!held || held.moved || !onClick) return;
      const box = e.currentTarget.getBoundingClientRect();
      onClick({ x: (e.clientX - box.left) / held.scale, y: (e.clientY - box.top) / held.scale });
    },
    onPointerCancel: () => {
      drag.current = null;
    },
  });

  const savePrint = () => {
    if (!sheet) return;
    const canvas = document.createElement("canvas");
    canvas.width = sheet.width;
    canvas.height = sheet.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "multiply";
    for (const { ink: id } of INKS) {
      const plate = plates.current[id];
      if (plate) ctx.drawImage(plate, offsets[id].x * sheet.density, offsets[id].y * sheet.density);
    }
    canvas.toBlob((blob) => blob && downloadBlob(blob, safeFilename(`${doc.title}-press-check`, "png")));
  };

  // The button just pressed goes away, so hand its focus back to the window.
  const approve = (next: boolean) => {
    setApproved(next);
    root.current?.focus();
  };

  const result = approved ? verdict(offsets) : null;

  return (
    <div ref={root} className="presscheck" tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="presscheck-bed">
        {failed ? (
          <p role="alert">This page could not be turned into plates. Close this window and try again.</p>
        ) : (
          <div
            className={`presscheck-sheet ${sheet ? "is-inked" : ""}`}
            style={{ aspectRatio: `${w} / ${h}`, "--ratio": w / h } as React.CSSProperties}
            {...dragging((el) => el.clientWidth / w, setAt)}
          >
            {INKS.map(({ ink: id }) => (
              <canvas
                key={id}
                ref={(el) => {
                  plates.current[id] = el;
                }}
                aria-hidden="true"
                style={{ translate: `${(offsets[id].x / w) * 100}% ${(offsets[id].y / h) * 100}%` }}
              />
            ))}
            <span className="presscheck-spot" style={{ left: `${(at.x / w) * 100}%`, top: `${(at.y / h) * 100}%` }} />
            {result && <span className="presscheck-stamp">OK to print</span>}
          </div>
        )}
      </div>

      <div className="presscheck-panel">
        <div className="presscheck-loupe" {...dragging(() => ZOOM)}>
          <canvas ref={loupe} width={LOUPE * 2} height={LOUPE * 2} aria-label="Loupe, eight times actual size" role="img" />
        </div>
        <div className="presscheck-inks" role="group" aria-label="Plate to move">
          {INKS.map(({ ink: id, name }) => (
            <button key={id} type="button" className={`ink-${id}`} aria-pressed={ink === id} disabled={id === "k"} onClick={() => setInk(id)}>
              <i />
              {name}
              {id === "k" && <small>stays put</small>}
            </button>
          ))}
        </div>
        <div className="presscheck-notes" role="status">
          {result ? (
            <>
              <strong>{result.title}</strong>
              <p>{result.detail}</p>
            </>
          ) : (
            <p>Pick a plate, then drag it or use the arrow keys until the register mark turns solid black. Click the sheet to move the loupe.</p>
          )}
        </div>
        <div className="presscheck-actions">
          {result ? (
            <>
              <button type="button" className="primary-button" onClick={savePrint}>
                Save as PNG
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setOffsets(misregister());
                  approve(false);
                }}
              >
                Knock it out again
              </button>
            </>
          ) : (
            <button type="button" className="primary-button" disabled={!sheet} onClick={() => approve(true)}>
              Approve the sheet
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
