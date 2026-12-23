import { useEffect, useMemo, useRef, useState } from "react";
import type { Doc, Page, SceneObject, ShapeObject, TableObject, TextObject } from "../model/types";
import { fontStack } from "../model/types";
import { cleanWordHtml, escapeHtml, htmlForDisplay, parseRichText, sanitizeRichHtml, scaleHtmlLengths } from "../model/html";
import { fieldContext, resolveFields, type FieldContext } from "../format/fields";
import { fitText, objectTextMetrics } from "../format/textRender";
import { exclusionsForText, type WrapExclusion } from "../format/textWrap";
import { cellObjects as buildCellObjects, placedCells } from "../format/tableLayout";
import { boxShadowCss, clipPathForShape, fillCss, safeColor, shadowCss, SHAPE_POINTS, shapeRadius, STROKE_DASH, strokeCss } from "../model/render";
import { safeImageSrc } from "../lib/files";
import { clearSavedSelection, rememberSelection } from "../lib/textSelection";

interface PageViewProps {
  doc: Doc;
  page: Page;
  scale: number;
  editingId?: string | null;
  interactive?: boolean;
  showMargins?: boolean;
  onTextChange?: (id: string, html: string, commit: boolean) => void;
  onTableCellChange?: (id: string, index: number, html: string) => void;
  onTextFocus?: (id: string) => void;
  onTextBlur?: (id: string) => void;
  onObjectDoubleClick?: (id: string) => void;
  onObjectPointerDown?: (event: React.PointerEvent, id: string) => void;
  className?: string;
}

export function PageView({
  doc,
  page,
  scale,
  editingId,
  interactive = false,
  showMargins = false,
  onTextChange,
  onTableCellChange,
  onTextFocus,
  onTextBlur,
  onObjectDoubleClick,
  onObjectPointerDown,
  className = "",
}: PageViewProps) {
  const fieldCtx = useMemo(
    () => fieldContext(doc, Math.max(0, doc.pages.findIndex((entry) => entry.id === page.id))),
    [doc.title, doc.pages.length, page.id],
  );
  return (
    <div className={`page-shell ${className}`} style={{ width: doc.pageW * scale, height: doc.pageH * scale }}>
      <div
        className="page"
        data-page-id={page.id}
        style={{
          width: doc.pageW,
          height: doc.pageH,
          background: safeColor(page.background, "") || safeColor(doc.pageBackground, "#ffffff"),
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {showMargins && (
          <div
            className="margin-guide"
            style={{
              left: doc.margins.left,
              top: doc.margins.top,
              width: Math.max(1, doc.pageW - doc.margins.left - doc.margins.right),
              height: Math.max(1, doc.pageH - doc.margins.top - doc.margins.bottom),
            }}
          />
        )}
        {page.objects.map((obj) => (
          <ObjectView
            key={obj.id}
            doc={doc}
            obj={obj}
            fieldCtx={fieldCtx}
            exclusions={obj.kind === "text" ? exclusionsForText(page, obj) : []}
            editing={editingId === obj.id}
            interactive={interactive}
            onTextChange={onTextChange}
            onTableCellChange={onTableCellChange}
            onTextFocus={onTextFocus}
            onTextBlur={onTextBlur}
            onDoubleClick={onObjectDoubleClick}
            onPointerDown={onObjectPointerDown}
          />
        ))}
        {!page.objects.length && !interactive && (
          <div className="empty-page-note">Empty page</div>
        )}
      </div>
    </div>
  );
}

interface ObjectProps {
  doc: Doc;
  obj: SceneObject;
  fieldCtx: FieldContext;
  exclusions?: WrapExclusion[];
  editing: boolean;
  interactive: boolean;
  onTextChange?: (id: string, html: string, commit: boolean) => void;
  onTableCellChange?: (id: string, index: number, html: string) => void;
  onTextFocus?: (id: string) => void;
  onTextBlur?: (id: string) => void;
  onDoubleClick?: (id: string) => void;
  onPointerDown?: (event: React.PointerEvent, id: string) => void;
}

function ObjectView({ doc, obj, fieldCtx, exclusions = [], editing, interactive, onTextChange, onTableCellChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }: ObjectProps) {
  const baseStyle: React.CSSProperties = {
    left: obj.x,
    top: obj.y,
    width: Math.max(1, obj.w),
    height: Math.max(1, obj.h),
    transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
    opacity: obj.opacity,
    pointerEvents: interactive ? "auto" : "none",
  };

  if (obj.kind === "text") return <TextView obj={obj} fieldCtx={fieldCtx} style={baseStyle} exclusions={exclusions} editing={editing} interactive={interactive} {...{ onTextChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }} />;
  if (obj.kind === "table") {
    return (
      <TableView
        obj={obj}
        fieldCtx={fieldCtx}
        style={baseStyle}
        editing={editing}
        interactive={interactive}
        onCellChange={(id, index, html) => onTableCellChange?.(id, index, html)}
        {...{ onTextFocus, onDoubleClick, onPointerDown }}
      />
    );
  }
  if (obj.kind === "image") {
    const src = safeImageSrc(obj.src);
    return (
      <div
        className="obj image-obj"
        data-obj={obj.id}
        style={{ ...baseStyle, borderRadius: obj.radius, filter: shadowCss(obj.shadow), border: strokeCss(obj.stroke) }}
        onDoubleClick={() => onDoubleClick?.(obj.id)}
        onPointerDown={(e) => onPointerDown?.(e, obj.id)}
        title={obj.name}
      >
        {src && (
          <img
            src={src}
            alt={obj.name}
            draggable={false}
            style={{ width: "100%", height: "100%", objectFit: obj.fit, borderRadius: obj.radius, display: "block" }}
          />
        )}
      </div>
    );
  }

  const isLine = obj.shape === "line";

  return (
    <div
      className="obj shape-obj"
      data-obj={obj.id}
      style={{
        ...baseStyle,
        filter: shadowCss(obj.shadow),
        cursor: interactive && !obj.locked ? "move" : "default",
      }}
      onDoubleClick={() => onDoubleClick?.(obj.id)}
      onPointerDown={(e) => onPointerDown?.(e, obj.id)}
      title={obj.name}
    >
      {isLine ? (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: "50%",
            height: Math.max(0.75, obj.stroke.width || obj.h || 1),
            marginTop: -(Math.max(0.75, obj.stroke.width || obj.h || 1) / 2),
            background: obj.stroke.color,
            borderRadius: 2,
          }}
        />
      ) : (
        <>
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: fillCss(obj.fill),
              clipPath: clipPathForShape(obj.shape),
              borderRadius: obj.shape === "ellipse" ? "50%" : shapeRadius(obj.shape, obj.w, obj.h, obj.radius),
            }}
          />
          {obj.stroke.enabled && obj.stroke.width > 0 && <ShapeOutline obj={obj} />}
        </>
      )}
    </div>
  );
}

/** The outline alone, centred on the shape's edge the way the exports stroke it. */
function ShapeOutline({ obj }: { obj: ShapeObject }) {
  const { w, h, shape, stroke } = obj;
  const points = SHAPE_POINTS[shape];
  return (
    <svg
      width="100%"
      height="100%"
      style={{ position: "absolute", inset: 0, overflow: "visible" }}
      fill="none"
      stroke={safeColor(stroke.color)}
      strokeWidth={stroke.width}
      strokeDasharray={STROKE_DASH[stroke.dash].join(" ") || undefined}
      strokeMiterlimit={10}
    >
      {points ? (
        <polygon points={points.map(([x, y]) => `${(x / 100) * w},${(y / 100) * h}`).join(" ")} />
      ) : shape === "ellipse" ? (
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} />
      ) : (
        <rect width={w} height={h} rx={shapeRadius(shape, w, h, obj.radius)} />
      )}
    </svg>
  );
}

interface TextViewProps {
  obj: TextObject;
  fieldCtx: FieldContext;
  style: React.CSSProperties;
  exclusions?: WrapExclusion[];
  editing: boolean;
  interactive: boolean;
  onTextChange?: (id: string, html: string, commit: boolean) => void;
  onTextFocus?: (id: string) => void;
  onTextBlur?: (id: string) => void;
  onDoubleClick?: (id: string) => void;
  onPointerDown?: (event: React.PointerEvent, id: string) => void;
}

function TextView({ obj, fieldCtx, style, exclusions = [], editing, interactive, onTextChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }: TextViewProps) {
  const s = obj.style;
  const alignItems = s.valign === "middle" ? "center" : s.valign === "bottom" ? "flex-end" : "flex-start";
  return (
    <div
      className={`obj text-obj ${editing ? "is-editing" : ""}`}
      data-obj={obj.id}
      style={{
        ...style,
        borderRadius: obj.radius,
        background: fillCss(obj.fill),
        border: strokeCss(obj.stroke),
        boxShadow: boxShadowCss(obj.shadow),
        cursor: interactive ? (editing ? "text" : obj.locked ? "default" : "move") : "default",
      }}
      onDoubleClick={() => onDoubleClick?.(obj.id)}
      onPointerDown={(e) => onPointerDown?.(e, obj.id)}
      title={obj.name}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          padding: s.padding,
          display: "flex",
          alignItems,
          overflow: "hidden",
        }}
      >
        <TextBody
          obj={obj}
          fieldCtx={fieldCtx}
          exclusions={exclusions}
          editing={editing}
          onChange={(html) => onTextChange?.(obj.id, html, false)}
          onCommit={(html) => onTextChange?.(obj.id, html, true)}
          onFocus={() => onTextFocus?.(obj.id)}
          onBlur={() => onTextBlur?.(obj.id)}
        />
      </div>
    </div>
  );
}

interface TableViewProps {
  obj: TableObject;
  fieldCtx: FieldContext;
  style: React.CSSProperties;
  editing: boolean;
  interactive: boolean;
  onCellChange: (id: string, index: number, html: string) => void;
  onTextFocus?: (id: string) => void;
  onDoubleClick?: (id: string) => void;
  onPointerDown?: (event: React.PointerEvent, id: string) => void;
}

/**
 * A table draws its cells where the file put them and lets each one keep its
 * own text. Double-clicking the table starts editing; clicking a cell edits
 * that cell, and its text is saved when the cell loses focus.
 */
function TableView({ obj, fieldCtx, style, editing, interactive, onCellChange, onTextFocus, onDoubleClick, onPointerDown }: TableViewProps) {
  const [activeCell, setActiveCell] = useState<number | null>(null);
  const placed = useMemo(() => placedCells(obj), [obj]);
  const cells = useMemo(() => buildCellObjects(obj), [obj]);

  useEffect(() => {
    if (!editing) setActiveCell(null);
  }, [editing]);

  return (
    <div
      className={`obj table-obj ${editing ? "is-editing" : ""}`}
      data-obj={obj.id}
      style={{
        ...style,
        borderRadius: obj.radius,
        background: fillCss(obj.fill),
        border: strokeCss(obj.stroke),
        boxShadow: boxShadowCss(obj.shadow),
        overflow: "hidden",
        cursor: interactive ? (editing ? "text" : obj.locked ? "default" : "move") : "default",
      }}
      onDoubleClick={() => onDoubleClick?.(obj.id)}
      onPointerDown={(e) => onPointerDown?.(e, obj.id)}
      title={obj.name}
    >
      {placed.map((spot) => {
        const cell = cells[spot.index];
        const rawCell = obj.cells[spot.index];
        const cellStyle = cell.style;
        const alignItems =
          cellStyle.valign === "middle" ? "center" : cellStyle.valign === "bottom" ? "flex-end" : "flex-start";
        return (
          <div
            key={spot.index}
            className="table-cell"
            data-cell-index={spot.index}
            data-table-id={obj.id}
            style={{
              position: "absolute",
              left: spot.x - obj.x,
              top: spot.y - obj.y,
              width: spot.w,
              height: spot.h,
              padding: cellStyle.padding,
              display: "flex",
              alignItems,
              overflow: "hidden",
              background: rawCell?.fill,
            }}
            onPointerDown={(event) => {
              if (!editing) return;
              // Keep the click from starting a move drag of the whole table.
              event.stopPropagation();
              setActiveCell(spot.index);
            }}
          >
            <TextBody
              obj={cell}
              fieldCtx={fieldCtx}
              editing={editing && activeCell === spot.index}
              onChange={(html) => onCellChange(obj.id, spot.index, html)}
              onCommit={(html) => onCellChange(obj.id, spot.index, html)}
              onFocus={() => onTextFocus?.(obj.id)}
              onBlur={() => undefined}
            />
          </div>
        );
      })}
      {placed.map((spot) => {
        const borders = obj.cells[spot.index]?.borders;
        if (!borders) return null;
        const x = spot.x - obj.x;
        const y = spot.y - obj.y;
        const edges: Array<{ edge: string; rule: { color: string; width: number }; style: React.CSSProperties }> = [];
        if (borders.top) {
          edges.push({
            edge: "top",
            rule: borders.top,
            style: { left: x, top: y - borders.top.width / 2, width: spot.w, height: borders.top.width },
          });
        }
        if (borders.right) {
          edges.push({
            edge: "right",
            rule: borders.right,
            style: { left: x + spot.w - borders.right.width / 2, top: y, width: borders.right.width, height: spot.h },
          });
        }
        if (borders.bottom) {
          edges.push({
            edge: "bottom",
            rule: borders.bottom,
            style: { left: x, top: y + spot.h - borders.bottom.width / 2, width: spot.w, height: borders.bottom.width },
          });
        }
        if (borders.left) {
          edges.push({
            edge: "left",
            rule: borders.left,
            style: { left: x - borders.left.width / 2, top: y, width: borders.left.width, height: spot.h },
          });
        }
        return edges.map(({ edge, rule, style }) => (
          <div
            key={`${spot.index}-${edge}`}
            className="table-cell-rule"
            style={{ position: "absolute", background: rule.color, pointerEvents: "none", ...style }}
          />
        ));
      })}
    </div>
  );
}

interface TextBodyProps {
  obj: TextObject;
  fieldCtx: FieldContext;
  exclusions?: WrapExclusion[];
  editing: boolean;
  onChange: (html: string) => void;
  onCommit: (html: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** The text of a frame or a table cell, sized the way the exports paint it. */
function TextBody({ obj, fieldCtx, exclusions = [], editing, onChange, onCommit, onFocus, onBlur }: TextBodyProps) {
  const s = obj.style;
  const safeHtml = useMemo(
    () => sanitizeRichHtml(editing ? obj.html : resolveFields(obj.html, fieldCtx)),
    [obj.html, editing, fieldCtx.page, fieldCtx.pages, fieldCtx.title, fieldCtx.date],
  );
  // The exports shrink text until it fits the frame. Measure the same way here
  // so the screen shows the size that prints instead of a clipped overflow.
  const fitted = useMemo(() => {
    const { colW, columns, boxH } = objectTextMetrics(obj);
    return fitText(parseRichText(safeHtml, s.align), obj, colW, columns, boxH, undefined, exclusions);
  }, [safeHtml, obj, s.align, s.columns, s.columnGap, s.fontSize, s.lineHeight, s.padding, exclusions]);
  const fitScale = fitted.scale;
  // Inline pt sizes come from Publisher and older templates; the canvas is
  // painted 1 unit = 1 CSS px, so normalise pt to px for display only.
  const displayHtml = fitScale === 1 ? htmlForDisplay(safeHtml) : scaleHtmlLengths(htmlForDisplay(safeHtml), fitScale);
  const textStyle: React.CSSProperties = {
    width: "100%",
    fontFamily: fontStack(s.fontFamily),
    fontSize: s.fontSize * fitScale,
    fontWeight: s.bold ? 700 : undefined,
    fontStyle: s.italic ? "italic" : undefined,
    textDecoration: s.underline ? "underline" : undefined,
    lineHeight: s.lineHeight,
    color: s.color,
    textAlign: s.align,
    letterSpacing: s.letterSpacing ? `${s.letterSpacing * fitScale}px` : undefined,
    columnCount: s.columns > 1 ? s.columns : undefined,
    columnGap: s.columns > 1 ? s.columnGap : undefined,
  };

  if (editing) {
    return (
      <EditableText html={displayHtml} style={textStyle} onChange={onChange} onCommit={onCommit} onFocus={onFocus} onBlur={onBlur} />
    );
  }

  if (!exclusions.length) {
    return <div className="text-body" style={textStyle} dangerouslySetInnerHTML={{ __html: displayHtml }} />;
  }

  // Wrapped frames paint the shared layout's line intervals, so the editor
  // agrees with both exporters even where CSS columns cannot follow the flow.
  const { colW, columns, gap, boxH } = objectTextMetrics(obj);
  const layout = fitted.layout;
  let startOffset = 0;
  if (s.valign === "middle") startOffset = Math.max(0, (boxH - layout.maxColumnHeight) / 2);
  else if (s.valign === "bottom") startOffset = Math.max(0, boxH - layout.maxColumnHeight);
  const columnY = new Array<number>(columns).fill(0);
  return (
    <div
      className="text-body wrapped-text"
      style={{ position: "relative", width: "100%", height: "100%", fontFamily: fontStack(s.fontFamily), color: s.color }}
    >
      {layout.lines.map((entry, index) => {
        const column = layout.colForLine[index];
        const colX = column * (colW + gap);
        const yTop = startOffset + columnY[column];
        columnY[column] += entry.spaceBefore + entry.lineHeight + entry.spaceAfter;
        const extra = entry.justify && entry.spaces > 0 ? Math.max(0, (entry.width - entry.line.width) / entry.spaces) : 0;
        return (
          <div
            key={index}
            style={{
              position: "absolute",
              left: colX + entry.xOffset,
              top: yTop + entry.spaceBefore,
              width: entry.width,
              height: entry.lineHeight,
              lineHeight: `${entry.lineHeight}px`,
              whiteSpace: "pre",
              textAlign: entry.align,
              wordSpacing: extra || undefined,
            }}
          >
            {entry.line.runs.map((placed, runIndex) => {
              if (placed.gap) {
                return <span key={runIndex} style={{ display: "inline-block", width: placed.width }} />;
              }
              const run = placed.run;
              const isLast = runIndex === entry.line.runs.length - 1;
              return (
                <span
                  key={runIndex}
                  style={{
                    fontFamily: fontStack(run.family ?? s.fontFamily),
                    fontSize: run.size ?? s.fontSize * fitScale,
                    fontWeight: run.bold ?? s.bold ? 700 : undefined,
                    fontStyle: run.italic ?? s.italic ? "italic" : undefined,
                    textDecoration: run.underline || s.underline ? "underline" : undefined,
                    color: run.color ?? s.color,
                    letterSpacing: `${run.letterSpacing ?? (s.letterSpacing ?? 0) * fitScale}px`,
                  }}
                >
                  {isLast ? placed.text.replace(/\s+$/, "") : placed.text}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

interface EditableProps {
  html: string;
  style: React.CSSProperties;
  onChange: (html: string) => void;
  onCommit: (html: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

function EditableText({ html, style, onChange, onCommit, onFocus, onBlur }: EditableProps) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(html);
  const initial = useRef(html);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const clean = sanitizeRichHtml(initial.current);
    if (el.innerHTML !== clean) el.innerHTML = clean;
    el.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
      rememberSelection();
    }
    const trackSelection = () => rememberSelection();
    document.addEventListener("selectionchange", trackSelection);
    return () => {
      document.removeEventListener("selectionchange", trackSelection);
      clearSavedSelection();
    };
  }, []);

  const readClean = (): string => {
    const el = ref.current;
    const clean = sanitizeRichHtml(el?.innerHTML ?? last.current);
    if (el && el.innerHTML !== clean) el.innerHTML = clean;
    last.current = clean;
    return clean;
  };

  const insertHtml = (rawHtml: string) => {
    const html = sanitizeRichHtml(rawHtml);
    if (!html) return;
    const el = ref.current;
    if (!el) return;
    let inserted = false;
    try {
      inserted = document.execCommand("insertHTML", false, html);
    } catch {
      inserted = false;
    }
    if (!inserted) {
      const selection = window.getSelection();
      if (selection && selection.rangeCount) {
        const range = selection.getRangeAt(0);
        if (el.contains(range.commonAncestorContainer)) {
          range.deleteContents();
          const fragment = range.createContextualFragment(html);
          range.insertNode(fragment);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
    }
    onChange(readClean());
  };

  return (
    <div
      ref={ref}
      className="text-body editable"
      contentEditable
      suppressContentEditableWarning
      spellCheck
      style={{ ...style, outline: "none", minHeight: 10 }}
      onInput={() => onChange(readClean())}
      onPaste={(event) => {
        const data = event.clipboardData;
        if (!data) return;
        event.preventDefault();
        const rich = data.getData("text/html");
        const plain = data.getData("text/plain");
        const html = rich ? cleanWordHtml(rich) : plain ? escapeHtml(plain).replace(/\r\n?|\n/g, "<br>") : "";
        if (html) insertHtml(html);
      }}
      onDrop={(event) => {
        if (event.dataTransfer.files?.length) return;
        const data = event.dataTransfer;
        const rich = data.getData("text/html");
        const plain = data.getData("text/plain");
        if (!rich && !plain) return;
        event.preventDefault();
        event.stopPropagation();
        const html = rich ? cleanWordHtml(rich) : escapeHtml(plain).replace(/\r\n?|\n/g, "<br>");
        if (html) insertHtml(html);
      }}
      onFocus={onFocus}
      onBlur={(event) => {
        const value = readClean();
        rememberSelection();
        // The font, size and colour controls live in the ribbon. Focus moving
        // there must not end the text-editing session or the selected text's
        // formatting would be applied to the whole frame instead.
        if ((event.relatedTarget as HTMLElement | null)?.closest(".ribbon")) {
          onChange(value);
          return;
        }
        onCommit(value);
        onBlur();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  );
}
