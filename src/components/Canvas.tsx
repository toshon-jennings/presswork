import { useCallback, useEffect, useRef, useState } from "react";
import { cloneDoc } from "../model/doc";
import type { Doc, SceneObject } from "../model/types";
import type { EditorApi } from "../state/useEditor";
import { readImageFile } from "../lib/files";
import { sanitizeRichHtml } from "../model/html";
import { PageView } from "./PageView";
import type { ImportBadge } from "../format/importBadges";

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

interface MoveDrag {
  mode: "move";
  start: { x: number; y: number };
  before: Doc;
  ids: string[];
  initial: { id: string; x: number; y: number; w: number; h: number }[];
  moved: boolean;
}
interface ResizeDrag {
  mode: "resize";
  handle: Handle;
  start: { x: number; y: number };
  before: Doc;
  initial: SceneObject;
  moved: boolean;
}
interface RotateDrag {
  mode: "rotate";
  start: { x: number; y: number };
  before: Doc;
  initial: SceneObject;
  moved: boolean;
}
interface MarqueeDrag {
  mode: "marquee";
  start: { x: number; y: number };
  before: Doc;
  moved: boolean;
}
type DragState = MoveDrag | ResizeDrag | RotateDrag | MarqueeDrag;

interface CanvasProps {
  api: EditorApi;
  onImageDropped: (src: string, size: { w: number; h: number }) => void;
  notify: (message: string, kind?: "info" | "error") => void;
  importBadges?: ImportBadge[];
  onBadgeClick?: (badge: ImportBadge) => void;
}

const HANDLE_CURSORS: Record<Handle, string> = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};

export function Canvas({ api, onImageDropped, notify, importBadges = [], onBadgeClick }: CanvasProps) {
  const { doc, page, zoom, view, selection, selectedObjects, editingId } = api;
  const shellRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const editBeforeRef = useRef<Doc | null>(null);
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [marqueeRect, setMarqueeRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const pagePoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = shellRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
    },
    [zoom],
  );

  const finishEditing = useCallback(() => {
    if (!api.editingId) return;
    api.setEditingId(null);
    if (editBeforeRef.current) {
      api.commitFrom(editBeforeRef.current);
      editBeforeRef.current = null;
    }
  }, [api]);

  // If editing ends by any other route (Escape, page change), keep the text
  // changes but still record one undo step for the whole editing session.
  useEffect(() => {
    if (!editingId && editBeforeRef.current) {
      api.commitFrom(editBeforeRef.current);
      editBeforeRef.current = null;
    }
  }, [api, editingId]);

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode !== "marquee" && drag.moved) {
      api.commitFrom(drag.before);
    }
    dragRef.current = null;
    setGuides({ v: [], h: [] });
    setMarqueeRect(null);
    setDragActive(false);
  }, [api]);

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      const drag = dragRef.current;
      const currentDoc = api.doc;
      if (!drag || !currentDoc) return;
      const point = pagePoint(event.clientX, event.clientY);
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      if (Math.abs(dx) > 0.6 || Math.abs(dy) > 0.6) drag.moved = true;

      if (drag.mode === "move") {
        let moveX = dx;
        let moveY = dy;
        if (event.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) moveY = 0;
          else moveX = 0;
        }
        const activeGuides = { v: [] as number[], h: [] as number[] };
        if (view.snap) {
          const bbox = boundsOf(drag.initial.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h })));
          const snapped = snapMove(
            currentDoc,
            bbox,
            moveX,
            moveY,
            drag.ids,
            6 / zoom,
            activeGuides,
          );
          moveX = snapped.x;
          moveY = snapped.y;
        }
        const next = new Map(drag.initial.map((i) => [i.id, i]));
        api.preview((draft) => {
          for (const p of draft.pages) {
            for (const obj of p.objects) {
              const start = next.get(obj.id);
              if (!start) continue;
              obj.x = start.x + moveX;
              obj.y = start.y + moveY;
            }
          }
        });
        setGuides(activeGuides);
        return;
      }

      if (drag.mode === "resize") {
        const initial = drag.initial;
        let { x, y, w, h } = initial;
        const right = initial.x + initial.w;
        const bottom = initial.y + initial.h;
        if (drag.handle.includes("e")) w = Math.max(8, initial.w + dx);
        if (drag.handle.includes("s")) h = Math.max(8, initial.h + dy);
        if (drag.handle.includes("w")) {
          w = Math.max(8, initial.w - dx);
          x = right - w;
        }
        if (drag.handle.includes("n")) {
          h = Math.max(8, initial.h - dy);
          y = bottom - h;
        }
        if (event.shiftKey && drag.handle.length === 2) {
          const ratio = initial.w / initial.h || 1;
          if (w / h > ratio) w = h * ratio;
          else h = w / ratio;
          if (drag.handle.includes("w")) x = right - w;
          if (drag.handle.includes("n")) y = bottom - h;
        }
        api.preview((draft) => {
          for (const p of draft.pages) {
            const obj = p.objects.find((o) => o.id === initial.id);
            if (obj) {
              obj.x = x;
              obj.y = y;
              obj.w = w;
              obj.h = h;
            }
          }
        });
        return;
      }

      if (drag.mode === "rotate") {
        const cx = drag.initial.x + drag.initial.w / 2;
        const cy = drag.initial.y + drag.initial.h / 2;
        let angle = (Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI + 90;
        angle = ((angle % 360) + 360) % 360;
        if (event.shiftKey) angle = Math.round(angle / 15) * 15;
        api.preview((draft) => {
          for (const p of draft.pages) {
            const obj = p.objects.find((o) => o.id === drag.initial.id);
            if (obj) obj.rotation = Math.round(angle);
          }
        });
        return;
      }

      if (drag.mode === "marquee") {
        const rect = normalizeRect(drag.start.x, drag.start.y, point.x, point.y);
        setMarqueeRect(rect);
        const hits = marqueeHits(currentDoc.pages[api.pageIndex]?.objects ?? [], rect);
        api.setSelection(hits);
      }
    },
    [api, pagePoint, view.snap, zoom],
  );

  const beginDrag = useCallback((drag: DragState) => {
    dragRef.current = drag;
    setDragActive(true);
  }, []);

  useEffect(() => {
    if (!dragActive) return;
    const up = () => endDrag();
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", up);
    };
  }, [dragActive, endDrag, onPointerMove]);

  const handleObjectPointerDown = useCallback(
    (event: React.PointerEvent, id: string) => {
      if (!doc || !page) return;
      if (event.button !== 0) return;
      if ((event.target as HTMLElement).closest('[contenteditable="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (editingId && editingId !== id) finishEditing();

      let ids = selection;
      if (event.shiftKey) {
        ids = selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id];
        api.setSelection(ids);
        return;
      }
      if (!selection.includes(id)) {
        ids = [id];
        api.setSelection([id]);
      }
      const objects = page.objects.filter((o) => ids.includes(o.id) && !o.locked);
      if (!objects.length) return;
      beginDrag({
        mode: "move",
        start: pagePoint(event.clientX, event.clientY),
        before: cloneDoc(doc),
        ids,
        initial: objects.map((o) => ({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h })),
        moved: false,
      });
    },
    [api, beginDrag, doc, editingId, finishEditing, page, pagePoint, selection],
  );

  const handleShellPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (!doc || !page) return;
      if (event.button !== 0) return;
      if ((event.target as HTMLElement).closest("[data-obj]")) return;
      if ((event.target as HTMLElement).closest("[data-handle]")) return;
      if ((event.target as HTMLElement).closest('[contenteditable="true"]')) return;
      if (editingId) finishEditing();
      api.setSelection([]);
      beginDrag({
        mode: "marquee",
        start: pagePoint(event.clientX, event.clientY),
        before: cloneDoc(doc),
        moved: false,
      });
      setMarqueeRect({ x: 0, y: 0, w: 0, h: 0 });
    },
    [api, beginDrag, doc, editingId, finishEditing, page, pagePoint],
  );

  const startResize = useCallback(
    (event: React.PointerEvent, handle: Handle) => {
      event.preventDefault();
      event.stopPropagation();
      const obj = selectedObjects[0];
      if (!obj || obj.locked || !doc) return;
      beginDrag({
        mode: "resize",
        handle,
        start: pagePoint(event.clientX, event.clientY),
        before: cloneDoc(doc),
        initial: JSON.parse(JSON.stringify(obj)) as SceneObject,
        moved: false,
      });
    },
    [beginDrag, doc, pagePoint, selectedObjects],
  );

  const startRotate = useCallback(
    (event: React.PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const obj = selectedObjects[0];
      if (!obj || obj.locked || !doc) return;
      beginDrag({
        mode: "rotate",
        start: pagePoint(event.clientX, event.clientY),
        before: cloneDoc(doc),
        initial: JSON.parse(JSON.stringify(obj)) as SceneObject,
        moved: false,
      });
    },
    [beginDrag, doc, pagePoint, selectedObjects],
  );

  const handleTextChange = useCallback(
    (id: string, html: string, commit: boolean) => {
      api.updateObject(
        id,
        (obj) => {
          if (obj.kind === "text") obj.html = sanitizeRichHtml(html);
        },
        { history: false },
      );
      if (commit) finishEditing();
    },
    [api, finishEditing],
  );

  const handleTableCellChange = useCallback(
    (id: string, index: number, html: string) => {
      // The whole editing session is one undo step, recorded when it ends.
      api.updateObject(
        id,
        (obj) => {
          if (obj.kind === "table" && obj.cells[index]) obj.cells[index].html = sanitizeRichHtml(html);
        },
        { history: false },
      );
    },
    [api],
  );

  const handleTextFocus = useCallback(() => {
    if (!editBeforeRef.current && doc) editBeforeRef.current = cloneDoc(doc);
  }, [doc]);

  const handleObjectDoubleClick = useCallback(
    (id: string) => {
      const obj = page?.objects.find((o) => o.id === id);
      if (!obj) return;
      if (obj.kind === "text" || obj.kind === "table") {
        if (!editBeforeRef.current && doc) editBeforeRef.current = cloneDoc(doc);
        api.setSelection([id]);
        api.setEditingId(id);
      }
    },
    [api, doc, page],
  );

  const handleDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      const files = Array.from(event.dataTransfer.files ?? []);
      for (const file of files) {
        try {
          const { src, w, h } = await readImageFile(file);
          onImageDropped(src, { w, h });
          break;
        } catch (err) {
          notify(err instanceof Error ? err.message : "That picture could not be added.", "error");
        }
      }
    },
    [onImageDropped, notify],
  );

  const handleWheel = useCallback(
    (event: React.WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      api.setZoom(zoom * (event.deltaY > 0 ? 0.92 : 1.08));
    },
    [api, zoom],
  );

  if (!doc || !page) return null;

  const single = selectedObjects.length === 1 ? selectedObjects[0] : null;
  const multiBounds = selectedObjects.length > 1 ? boundsOf(selectedObjects) : null;
  const rotated = single ? Math.abs(single.rotation % 360) > 0.01 : false;
  const stageW = doc.pageW * zoom;
  const stageH = doc.pageH * zoom;

  return (
    <div className={`workspace ${dragActive ? "is-dragging" : ""}`} onWheel={handleWheel}>
      <div
        className="workspace-scroll"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest(".page-stage")) return;
          api.setSelection([]);
          if (editingId) finishEditing();
        }}
      >
        <div className="stage-wrap">
          <div className="page-stage">
            {view.rulers && (
              <>
                <div className="ruler-corner" />
                <Ruler orientation="horizontal" length={stageW} zoom={zoom} pageLength={doc.pageW} margins={doc.margins} pageIndex={api.pageIndex} />
                <Ruler orientation="vertical" length={stageH} zoom={zoom} pageLength={doc.pageH} margins={doc.margins} pageIndex={api.pageIndex} />
              </>
            )}
            <div className={`page-column ${view.rulers ? "with-rulers" : ""}`}>
              <div
                ref={shellRef}
                className="page-shell-outer"
                style={{ width: stageW, height: stageH }}
                onPointerDown={handleShellPointerDown}
              >
                {view.grid && <div className="grid-overlay" style={{ width: stageW, height: stageH, backgroundSize: `${24 * zoom}px ${24 * zoom}px` }} />}
                <PageView
                  doc={doc}
                  page={page}
                  scale={zoom}
                  editingId={editingId}
                  interactive
                  showMargins={view.guides}
                  onTextChange={handleTextChange}
                  onTableCellChange={handleTableCellChange}
                  onTextFocus={handleTextFocus}
                  onTextBlur={finishEditing}
                  onObjectDoubleClick={handleObjectDoubleClick}
                  onObjectPointerDown={handleObjectPointerDown}
                />
                <div className="selection-layer" style={{ width: stageW, height: stageH }}>
                  {guides.v.map((x, i) => (
                    <div key={`v${i}`} className="snap-guide vertical" style={{ left: x * zoom }} />
                  ))}
                  {guides.h.map((y, i) => (
                    <div key={`h${i}`} className="snap-guide horizontal" style={{ top: y * zoom }} />
                  ))}
                  {marqueeRect && (
                    <div
                      className="marquee"
                      style={{
                        left: marqueeRect.x * zoom,
                        top: marqueeRect.y * zoom,
                        width: marqueeRect.w * zoom,
                        height: marqueeRect.h * zoom,
                      }}
                    />
                  )}
                  {single && (
                    <div
                      className="selection-box"
                      style={{
                        left: single.x * zoom,
                        top: single.y * zoom,
                        width: single.w * zoom,
                        height: single.h * zoom,
                        transform: single.rotation ? `rotate(${single.rotation}deg)` : undefined,
                      }}
                    >
                      {!single.locked && (
                        <>
                          <div className="rotate-stem" />
                          <button
                            type="button"
                            className="handle rotate-handle"
                            data-handle="rotate"
                            title="Rotate"
                            onPointerDown={startRotate}
                          />
                          {!rotated &&
                            (["nw", "n", "ne", "e", "se", "s", "sw", "w"] as Handle[]).map((handle) => (
                              <span
                                key={handle}
                                className={`handle ${handle}`}
                                data-handle={handle}
                                style={{ cursor: HANDLE_CURSORS[handle] }}
                                onPointerDown={(e) => startResize(e, handle)}
                              />
                            ))}
                        </>
                      )}
                    </div>
                  )}
                  {multiBounds &&
                    selectedObjects.map((o) => (
                      <div
                        key={o.id}
                        className="selection-outline"
                        style={{
                          left: o.x * zoom,
                          top: o.y * zoom,
                          width: o.w * zoom,
                          height: o.h * zoom,
                          transform: o.rotation ? `rotate(${o.rotation}deg)` : undefined,
                        }}
                      />
                    ))}
                  {importBadges
                    .filter((badge) => badge.page === api.pageIndex + 1)
                    .map((badge, index) => {
                      const obj = badge.objectId ? page.objects.find((entry) => entry.id === badge.objectId) : undefined;
                      const left = obj ? Math.max(2, obj.x * zoom) : 8;
                      const top = obj ? Math.max(2, obj.y * zoom - 20) : 8 + index * 24;
                      return (
                        <button
                          key={badge.id}
                          type="button"
                          className={`import-badge ${badge.severity}`}
                          style={{ left, top }}
                          title={badge.detail}
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (obj) api.setSelection([obj.id]);
                            onBadgeClick?.(badge);
                          }}
                        >
                          {badge.label}
                        </button>
                      );
                    })}
                </div>
              </div>
              <div className="stage-caption">
                <span className="caption-dot" />
                Page {api.pageIndex + 1} of {doc.pages.length} · {fmt(doc.pageW)} × {fmt(doc.pageH)} pt
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function fmt(n: number): string {
  return Math.round(n * 10) / 10 + "";
}

function normalizeRect(x1: number, y1: number, x2: number, y2: number) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

function marqueeHits(objects: SceneObject[], rect: { x: number; y: number; w: number; h: number }): string[] {
  return objects
    .filter((o) => !o.locked)
    .filter(
      (o) =>
        o.x < rect.x + rect.w &&
        o.x + o.w > rect.x &&
        o.y < rect.y + rect.h &&
        o.y + o.h > rect.y,
    )
    .map((o) => o.id);
}

function boundsOf(objects: { x: number; y: number; w: number; h: number }[]) {
  const x1 = Math.min(...objects.map((o) => o.x));
  const y1 = Math.min(...objects.map((o) => o.y));
  const x2 = Math.max(...objects.map((o) => o.x + o.w));
  const y2 = Math.max(...objects.map((o) => o.y + o.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function snapMove(
  doc: Doc,
  bbox: { x: number; y: number; w: number; h: number },
  dx: number,
  dy: number,
  movingIds: string[],
  tolerance: number,
  guides: { v: number[]; h: number[] },
): { x: number; y: number } {
  const page = doc.pages.find((p) => p.objects.some((o) => movingIds.includes(o.id)));
  if (!page) return { x: dx, y: dy };
  const others = page.objects.filter((o) => !movingIds.includes(o.id));
  const vCandidates = [
    0,
    doc.pageW / 2,
    doc.pageW,
    doc.margins.left,
    doc.pageW - doc.margins.right,
    ...doc.guidesV,
    ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w]),
  ];
  const hCandidates = [
    0,
    doc.pageH / 2,
    doc.pageH,
    doc.margins.top,
    doc.pageH - doc.margins.bottom,
    ...doc.guidesH,
    ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h]),
  ];
  const movingX = [bbox.x + dx, bbox.x + bbox.w / 2 + dx, bbox.x + bbox.w + dx];
  const movingY = [bbox.y + dy, bbox.y + bbox.h / 2 + dy, bbox.y + bbox.h + dy];
  let chosenX: { delta: number; candidate: number } | null = null;
  let bestDistanceX = tolerance;
  for (const candidate of vCandidates) {
    for (const edge of movingX) {
      const distance = Math.abs(candidate - edge);
      if (distance <= bestDistanceX) {
        bestDistanceX = distance;
        chosenX = { delta: candidate - edge, candidate };
      }
    }
  }
  let chosenY: { delta: number; candidate: number } | null = null;
  let bestDistanceY = tolerance;
  for (const candidate of hCandidates) {
    for (const edge of movingY) {
      const distance = Math.abs(candidate - edge);
      if (distance <= bestDistanceY) {
        bestDistanceY = distance;
        chosenY = { delta: candidate - edge, candidate };
      }
    }
  }
  if (chosenX) guides.v.push(chosenX.candidate);
  if (chosenY) guides.h.push(chosenY.candidate);
  return { x: dx + (chosenX?.delta ?? 0), y: dy + (chosenY?.delta ?? 0) };
}

interface RulerProps {
  orientation: "horizontal" | "vertical";
  length: number;
  zoom: number;
  pageLength: number;
  margins: Doc["margins"];
  pageIndex: number;
}

function Ruler({ orientation, length, zoom, pageLength, margins }: RulerProps) {
  const majorStep = 72;
  const minorStep = 12;
  const marks: React.ReactNode[] = [];
  for (let pt = 0; pt <= pageLength; pt += minorStep) {
    const pos = pt * zoom;
    const major = pt % majorStep === 0;
    if (orientation === "horizontal") {
      marks.push(
        <span key={pt} className={`tick ${major ? "major" : "minor"}`} style={{ left: pos }}>
          {major && <em>{Math.round(pt / 72)}</em>}
        </span>,
      );
    } else {
      marks.push(
        <span key={pt} className={`tick ${major ? "major" : "minor"}`} style={{ top: pos }}>
          {major && <em>{Math.round(pt / 72)}</em>}
        </span>,
      );
    }
  }
  const start = orientation === "horizontal" ? margins.left : margins.top;
  const end =
    orientation === "horizontal" ? pageLength - margins.right : pageLength - margins.bottom;
  return (
    <div
      className={`ruler ${orientation}`}
      style={orientation === "horizontal" ? { width: length } : { height: length }}
    >
      <div
        className="ruler-margin"
        style={
          orientation === "horizontal"
            ? { left: start * zoom, width: Math.max(0, (end - start) * zoom) }
            : { top: start * zoom, height: Math.max(0, (end - start) * zoom) }
        }
      />
      {marks}
    </div>
  );
}
