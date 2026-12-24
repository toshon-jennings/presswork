import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PRINT_SHOP } from "../../model/printShop";
import type { Doc } from "../../model/types";
import { Icon } from "../Icon";
import { PressCheck } from "./PressCheck";
import { PrintShop } from "./PrintShop";
import { ShutDown } from "./ShutDown";
import { Taskbar } from "./Taskbar";
import { Typesetter } from "./Typesetter";
import { Wallpaper } from "./Wallpaper";
import { Window } from "./Window";
import "./desktop.css";

export type AppId = "presswork" | "printshop" | "typesetter" | "presscheck";

interface DesktopProps {
  doc: Doc | null;
  pageIndex: number;
  /** Returns false when the person decides to keep what they have open. */
  onOpenDoc: (doc: Doc, pristine: boolean) => boolean;
  onOpenFiles: (files: FileList) => void;
  onClosePresswork: () => boolean;
  children: ReactNode;
}

export function Desktop({ doc, pageIndex, onOpenDoc, onOpenFiles, onClosePresswork, children }: DesktopProps) {
  const docTitle = doc?.title ?? null;
  // With nothing open, the press runs the garage sale flyer.
  const flyer = useMemo(() => PRINT_SHOP[0].build(), []);
  // `open` keeps taskbar order; `stack` runs back to front.
  const [open, setOpen] = useState<AppId[]>(["presswork"]);
  const [stack, setStack] = useState<AppId[]>(["presswork"]);
  const [minimized, setMinimized] = useState<AppId[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [off, setOff] = useState(false);

  const front = [...stack].reverse().find((id) => !minimized.includes(id)) ?? null;
  const active = menuOpen || off ? null : front;

  const titles: Record<AppId, string> = {
    presswork: docTitle ? `${docTitle} - Presswork` : "Presswork",
    printshop: "Print Shop '97",
    typesetter: "Typesetter",
    presscheck: `Press Check - ${doc ? `${docTitle}, page ${pageIndex + 1}` : flyer.title}`,
  };

  const show = (id: AppId) => {
    setOpen((ids) => (ids.includes(id) ? ids : [...ids, id]));
    setStack((ids) => (ids[ids.length - 1] === id ? ids : [...ids.filter((x) => x !== id), id]));
    setMinimized((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : ids));
    setMenuOpen(false);
  };
  const minimize = (id: AppId) => setMinimized((ids) => [...ids, id]);
  const close = (id: AppId) => {
    if (id === "presswork" && !onClosePresswork()) return;
    setOpen((ids) => ids.filter((x) => x !== id));
    setStack((ids) => ids.filter((x) => x !== id));
    setMinimized((ids) => ids.filter((x) => x !== id));
  };
  const openDoc = (doc: Doc, pristine: boolean) => {
    if (onOpenDoc(doc, pristine)) show("presswork");
  };

  // Opening a file by any route should leave Presswork on screen.
  useEffect(() => {
    if (docTitle !== null) show("presswork");
  }, [docTitle !== null]);

  const frame = (id: AppId) => ({
    title: titles[id],
    z: stack.indexOf(id) + 1,
    active: active === id,
    minimized: minimized.includes(id),
    onFocus: () => show(id),
    onMinimize: () => minimize(id),
    onClose: () => close(id),
  });

  return (
    <>
      <div className="desktop" inert={off}>
        <div
          className="desktop-area"
          onPointerDown={() => setMenuOpen(false)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if ((e.target as HTMLElement).closest(".os-window")) return;
            e.preventDefault();
            if (!e.dataTransfer.files.length) return;
            show("presswork");
            onOpenFiles(e.dataTransfer.files);
          }}
        >
          <Wallpaper />
          <button type="button" className="desktop-icon" onClick={() => show("presswork")}>
            <span className="desktop-icon-mark">
              <Icon name="logo" size={28} />
            </span>
            Presswork
          </button>

          {open.includes("presswork") && (
            <Window className="presswork-window" resizable {...frame("presswork")}>
              {children}
            </Window>
          )}
          {open.includes("printshop") && (
            <Window className="printshop-window" {...frame("printshop")}>
              <PrintShop onOpen={(doc) => openDoc(doc, true)} />
            </Window>
          )}
          {open.includes("typesetter") && (
            <Window className="typesetter-window" {...frame("typesetter")}>
              <Typesetter active={active === "typesetter"} onPrint={(doc) => openDoc(doc, false)} />
            </Window>
          )}
          {open.includes("presscheck") && (
            <Window className="presscheck-window" resizable {...frame("presscheck")}>
              <PressCheck doc={doc ?? flyer} pageIndex={doc ? pageIndex : 0} active={active === "presscheck"} />
            </Window>
          )}
        </div>

        <Taskbar
          open={open}
          titles={titles}
          active={active}
          menuOpen={menuOpen}
          onMenu={setMenuOpen}
          onTask={(id) => (active === id ? minimize(id) : show(id))}
          onLaunch={show}
          onShowDesktop={() => {
            setMenuOpen(false);
            setMinimized(front ? open : []);
          }}
          onShutDown={() => {
            setMenuOpen(false);
            setOff(true);
          }}
        />
      </div>
      {off && <ShutDown onBooted={() => setOff(false)} />}
    </>
  );
}
