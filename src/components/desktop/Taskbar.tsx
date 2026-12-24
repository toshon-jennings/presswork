import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../Icon";
import type { AppId } from "./Desktop";

interface TaskbarProps {
  open: AppId[];
  titles: Record<AppId, string>;
  active: AppId | null;
  menuOpen: boolean;
  onMenu: (open: boolean) => void;
  onTask: (id: AppId) => void;
  onLaunch: (id: AppId) => void;
  onShutDown: () => void;
}

const ICONS: Record<AppId, IconName> = { presswork: "logo", printshop: "folder", typesetter: "text" };

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <time className="taskbar-clock" title={now.toLocaleDateString([], { dateStyle: "full" })}>
      {now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

export function Taskbar({ open, titles, active, menuOpen, onMenu, onTask, onLaunch, onShutDown }: TaskbarProps) {
  const menu = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (menuOpen) menu.current?.querySelector("button")?.focus();
  }, [menuOpen]);

  const onMenuKey = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onMenu(false);
      start.current?.focus();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = Array.from(menu.current?.querySelectorAll("button") ?? []);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + step + items.length) % items.length]?.focus();
  };

  const item = (icon: IconName, label: string, onClick: () => void) => (
    <button type="button" role="menuitem" onClick={onClick}>
      <Icon name={icon} size={22} />
      {label}
    </button>
  );

  return (
    <footer className="taskbar">
      {menuOpen && (
        <div ref={menu} className="start-menu" role="menu" aria-label="Start" onKeyDown={onMenuKey}>
          <span className="start-menu-spine" aria-hidden="true">
            Presswork
          </span>
          <div className="start-menu-items">
            {item(ICONS.presswork, "Presswork", () => onLaunch("presswork"))}
            {item(ICONS.printshop, "Print Shop '97", () => onLaunch("printshop"))}
            {item(ICONS.typesetter, "Typesetter", () => onLaunch("typesetter"))}
            <hr />
            {item("power", "Shut Down…", onShutDown)}
          </div>
        </div>
      )}
      <button
        ref={start}
        type="button"
        className={`start-button os-bevel ${menuOpen ? "is-pressed" : ""}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => onMenu(!menuOpen)}
      >
        <Icon name="logo" size={18} strokeWidth={2} /> Start
      </button>
      <div className="taskbar-tasks">
        {open.map((id) => (
          <button
            key={id}
            type="button"
            className={`task-button os-bevel ${active === id ? "is-pressed" : ""}`}
            aria-pressed={active === id}
            aria-label={titles[id]}
            title={titles[id]}
            onClick={() => onTask(id)}
          >
            <Icon name={ICONS[id]} size={16} />
            <span>{titles[id]}</span>
          </button>
        ))}
      </div>
      <a className="taskbar-studio os-bevel" href="https://studioos.dev">
        ← StudioOS
      </a>
      <Clock />
    </footer>
  );
}
