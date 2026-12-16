import { useEffect, useMemo, useRef, useState } from "react";
import type { Doc, Page, SceneObject, TableObject, TextObject } from "../model/types";
import { fontStack } from "../model/types";
import { escapeHtml, htmlForDisplay, parseRichText, sanitizeRichHtml, scaleHtmlLengths } from "../model/html";
import { fitText, objectTextMetrics } from "../format/textRender";
import { cellObjects as buildCellObjects, placedCells } from "../format/tableLayout";
import { boxShadowCss, clipPathForShape, fillCss, safeColor, shadowCss, shapeRadius, strokeCss } from "../model/render";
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
  editing: boolean;
  interactive: boolean;
  onTextChange?: (id: string, html: string, commit: boolean) => void;
  onTableCellChange?: (id: string, index: number, html: string) => void;
  onTextFocus?: (id: string) => void;
  onTextBlur?: (id: string) => void;
  onDoubleClick?: (id: string) => void;
  onPointerDown?: (event: React.PointerEvent, id: string) => void;
}

function ObjectView({ doc, obj, editing, interactive, onTextChange, onTableCellChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }: ObjectProps) {
  const baseStyle: React.CSSProperties = {
    left: obj.x,
    top: obj.y,
    width: Math.max(1, obj.w),
    height: Math.max(1, obj.h),
    transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
    opacity: obj.opacity,
    pointerEvents: interactive ? "auto" : "none",
  };

  if (obj.kind === "text") return <TextView obj={obj} style={baseStyle} editing={editing} interactive={interactive} {...{ onTextChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }} />;
  if (obj.kind === "table") {
    return (
      <TableView
        obj={obj}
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
  const clip = clipPathForShape(obj.shape);
  const outerFill = obj.stroke.enabled ? obj.stroke.color : fillCss(obj.fill);
  const inset = obj.stroke.enabled ? Math.max(0, obj.stroke.width) : 0;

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
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: outerFill,
            clipPath: clip,
            borderRadius: shapeRadius(obj.shape, obj.w, obj.h, obj.radius),
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: inset,
              background: fillCss(obj.fill),
              clipPath: clip,
              borderRadius: shapeRadius(obj.shape, obj.w, obj.h, obj.radius),
              opacity: obj.fill.type === "none" ? 0 : 1,
            }}
          />
        </div>
      )}
    </div>
  );
}

interface TextViewProps {
  obj: TextObject;
  style: React.CSSProperties;
  editing: boolean;
  interactive: boolean;
  onTextChange?: (id: string, html: string, commit: boolean) => void;
  onTextFocus?: (id: string) => void;
  onTextBlur?: (id: string) => void;
  onDoubleClick?: (id: string) => void;
  onPointerDown?: (event: React.PointerEvent, id: string) => void;
}

function TextView({ obj, style, editing, interactive, onTextChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }: TextViewProps) {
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
function TableView({ obj, style, editing, interactive, onCellChange, onTextFocus, onDoubleClick, onPointerDown }: TableViewProps) {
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
        const cellStyle = cell.style;
        const alignItems =
          cellStyle.valign === "middle" ? "center" : cellStyle.valign === "bottom" ? "flex-end" : "flex-start";
        return (
          <div
            key={spot.index}
            className="table-cell"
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
              editing={editing && activeCell === spot.index}
              onChange={(html) => onCellChange(obj.id, spot.index, html)}
              onCommit={(html) => onCellChange(obj.id, spot.index, html)}
              onFocus={() => onTextFocus?.(obj.id)}
              onBlur={() => undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

interface TextBodyProps {
  obj: TextObject;
  editing: boolean;
  onChange: (html: string) => void;
  onCommit: (html: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** The text of a frame or a table cell, sized the way the exports paint it. */
function TextBody({ obj, editing, onChange, onCommit, onFocus, onBlur }: TextBodyProps) {
  const s = obj.style;
  const safeHtml = useMemo(() => sanitizeRichHtml(obj.html), [obj.html]);
  // The exports shrink text until it fits the frame. Measure the same way here
  // so the screen shows the size that prints instead of a clipped overflow.
  const fitScale = useMemo(() => {
    const { colW, columns, boxH } = objectTextMetrics(obj);
    return fitText(parseRichText(safeHtml, s.align), obj, colW, columns, boxH).scale;
  }, [safeHtml, obj, s.align, s.columns, s.columnGap, s.fontSize, s.lineHeight, s.padding]);
  // Inline pt sizes come from Publisher and older templates; the canvas is
  // painted 1 unit = 1 CSS px, so normalise pt to px for display only.
  const displayHtml = fitScale === 1 ? htmlForDisplay(safeHtml) : scaleHtmlLengths(htmlForDisplay(safeHtml), fitScale);
  const textStyle: React.CSSProperties = {
    width: "100%",
    fontFamily: fontStack(s.fontFamily),
    fontSize: s.fontSize * fitScale,
    lineHeight: s.lineHeight,
    color: s.color,
    textAlign: s.align,
    letterSpacing: s.letterSpacing ? `${s.letterSpacing * fitScale}px` : undefined,
    columnCount: s.columns > 1 ? s.columns : undefined,
    columnGap: s.columns > 1 ? s.columnGap : undefined,
  };

  return editing ? (
    <EditableText html={displayHtml} style={textStyle} onChange={onChange} onCommit={onCommit} onFocus={onFocus} onBlur={onBlur} />
  ) : (
    <div className="text-body" style={textStyle} dangerouslySetInnerHTML={{ __html: displayHtml }} />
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
        const html = rich ? sanitizeRichHtml(rich) : plain ? escapeHtml(plain).replace(/\r\n?|\n/g, "<br>") : "";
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
        const html = rich ? sanitizeRichHtml(rich) : escapeHtml(plain).replace(/\r\n?|\n/g, "<br>");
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
