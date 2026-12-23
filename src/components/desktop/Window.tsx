import { useRef, useState, type ReactNode } from "react";
import { Icon } from "../Icon";

interface WindowProps {
  title: string;
  className: string;
  z: number;
  active: boolean;
  minimized: boolean;
  resizable?: boolean;
  onFocus: () => void;
  onMinimize: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function Window({ title, className, z, active, minimized, resizable = false, onFocus, onMinimize, onClose, children }: WindowProps) {
  const [maximized, setMaximized] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<HTMLElement>(null);

  const moveTo = (x: number, y: number) => {
    const el = frame.current;
    const desk = el?.offsetParent;
    if (!el || !desk) return;
    // Keep enough of the title bar on the desktop to grab it again.
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
    setOffset({
      x: clamp(x, 90 - el.offsetLeft - el.offsetWidth, desk.clientWidth - 90 - el.offsetLeft),
      y: clamp(y, -el.offsetTop, desk.clientHeight - 30 - el.offsetTop),
    });
  };

  return (
    <section
      ref={frame}
      className={`os-window ${className} ${active ? "is-active" : ""} ${maximized ? "is-maximized" : ""}`}
      style={{ zIndex: z, display: minimized ? "none" : undefined, translate: maximized ? undefined : `${offset.x}px ${offset.y}px` }}
      aria-label={title}
      onPointerDownCapture={onFocus}
      onFocusCapture={onFocus}
    >
      <header
        className="os-titlebar"
        onDoubleClick={() => resizable && setMaximized((m) => !m)}
        onPointerDown={(e) => {
          if (maximized || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
          drag.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => drag.current && moveTo(e.clientX - drag.current.x, e.clientY - drag.current.y)}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <span className="os-title">{title}</span>
        <button type="button" className="os-bevel" title="Minimize" aria-label={`Minimize ${title}`} onClick={onMinimize}>
          <Icon name="minimize" size={13} strokeWidth={2.4} />
        </button>
        {resizable && (
          <button type="button" className="os-bevel" title={maximized ? "Restore" : "Maximize"} aria-label={`${maximized ? "Restore" : "Maximize"} ${title}`} onClick={() => setMaximized((m) => !m)}>
            <Icon name={maximized ? "duplicate" : "maximize"} size={13} strokeWidth={2.4} />
          </button>
        )}
        <button type="button" className="os-bevel" title="Close" aria-label={`Close ${title}`} onClick={onClose}>
          <Icon name="close" size={13} strokeWidth={2.4} />
        </button>
      </header>
      <div className="os-window-body">{children}</div>
    </section>
  );
}
