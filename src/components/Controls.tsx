import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export function NumberInput({
  label,
  value,
  onCommit,
  min = -100000,
  max = 100000,
  step = 1,
  suffix,
  compact = false,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState(fmt(value));
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (document.activeElement !== ref.current) setDraft(fmt(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseFloat(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(fmt(value));
      return;
    }
    const next = Math.max(min, Math.min(max, parsed));
    setDraft(fmt(next));
    if (next !== value) onCommit(next);
  };

  return (
    <label className={`num-field ${compact ? "compact" : ""}`}>
      <span className="num-label">{label}</span>
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        value={draft}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
            (e.currentTarget as HTMLInputElement).blur();
          }
          if (e.key === "Escape") {
            setDraft(fmt(value));
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
      />
      {suffix && <em>{suffix}</em>}
    </label>
  );
}

function fmt(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 100) / 100);
}

export function ColorField({
  label,
  value,
  onChange,
  allowClear = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  allowClear?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="color-field">
      <span className="num-label">{label}</span>
      <button type="button" className="color-chip" style={{ background: value || "transparent" }} onClick={() => inputRef.current?.click()} title={value || "No colour"}>
        <input
          ref={inputRef}
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
          tabIndex={-1}
        />
      </button>
      <code>{value || "none"}</code>
      {allowClear && (
        <button type="button" className="mini-btn" onClick={() => onChange("")} title="Clear">
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span className={`switch ${checked ? "on" : ""}`}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="knob" />
      </span>
      <span>{label}</span>
    </label>
  );
}

export function Section({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`inspector-section ${open ? "open" : ""}`}>
      <button type="button" className="section-head" onClick={() => setOpen((v) => !v)}>
        <span>{title}</span>
        <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
      </button>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function FieldRow({ children }: { children: React.ReactNode }) {
  return <div className="field-row">{children}</div>;
}

export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="select-field">
      <span className="num-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
