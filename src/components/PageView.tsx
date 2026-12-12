import { useEffect, useMemo, useRef } from "react";
import type { Doc, Page, SceneObject, TextObject } from "../model/types";
import { fontStack } from "../model/types";
import { htmlForDisplay, parseRichText, scaleHtmlLengths } from "../model/html";
import { fitText, objectTextMetrics } from "../format/textRender";
import { boxShadowCss, clipPathForShape, fillCss, shadowCss, shapeRadius, strokeCss } from "../model/render";
import { clearSavedSelection, rememberSelection } from "../lib/textSelection";

interface PageViewProps {
  doc: Doc;
  page: Page;
  scale: number;
  editingId?: string | null;
  interactive?: boolean;
  showMargins?: boolean;
  onTextChange?: (id: string, html: string, commit: boolean) => void;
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
          background: page.background || doc.pageBackground,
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
  onTextFocus?: (id: string) => void;
  onTextBlur?: (id: string) => void;
  onDoubleClick?: (id: string) => void;
  onPointerDown?: (event: React.PointerEvent, id: string) => void;
}

function ObjectView({ doc, obj, editing, interactive, onTextChange, onTextFocus, onTextBlur, onDoubleClick, onPointerDown }: ObjectProps) {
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
  if (obj.kind === "image") {
    return (
      <div
        className="obj image-obj"
        data-obj={obj.id}
        style={{ ...baseStyle, borderRadius: obj.radius, filter: shadowCss(obj.shadow), border: strokeCss(obj.stroke) }}
        onDoubleClick={() => onDoubleClick?.(obj.id)}
        onPointerDown={(e) => onPointerDown?.(e, obj.id)}
        title={obj.name}
      >
        <img
          src={obj.src}
          alt={obj.name}
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: obj.fit, borderRadius: obj.radius, display: "block" }}
        />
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
  // The exports shrink text until it fits the frame. Measure the same way here
  // so the screen shows the size that prints instead of a clipped overflow.
  const fitScale = useMemo(() => {
    const { colW, columns, boxH } = objectTextMetrics(obj);
    return fitText(parseRichText(obj.html, s.align), obj, colW, columns, boxH).scale;
  }, [obj, s.align, s.columns, s.columnGap, s.fontSize, s.lineHeight, s.padding]);
  // Inline pt sizes come from Publisher and older templates; the canvas is
  // painted 1 unit = 1 CSS px, so normalise pt to px for display only.
  const displayHtml = fitScale === 1 ? htmlForDisplay(obj.html) : scaleHtmlLengths(htmlForDisplay(obj.html), fitScale);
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
        {editing ? (
          <EditableText
            html={displayHtml}
            style={textStyle}
            onChange={(html) => onTextChange?.(obj.id, html, false)}
            onCommit={(html) => onTextChange?.(obj.id, html, true)}
            onFocus={() => onTextFocus?.(obj.id)}
            onBlur={() => onTextBlur?.(obj.id)}
          />
        ) : (
          <div className="text-body" style={textStyle} dangerouslySetInnerHTML={{ __html: displayHtml }} />
        )}
      </div>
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
    if (el.innerHTML !== initial.current) el.innerHTML = initial.current;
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

  return (
    <div
      ref={ref}
      className="text-body editable"
      contentEditable
      suppressContentEditableWarning
      spellCheck
      style={{ ...style, outline: "none", minHeight: 10 }}
      onInput={(e) => {
        last.current = (e.currentTarget as HTMLDivElement).innerHTML;
        onChange(last.current);
      }}
      onFocus={onFocus}
      onBlur={(event) => {
        const value = ref.current?.innerHTML ?? last.current;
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
