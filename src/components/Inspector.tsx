import { useRef } from "react";
import type { EditorApi } from "../state/useEditor";
import type { Align, SceneObject, ShapeKind, TextObject } from "../model/types";
import { FONT_CHOICES, PAGE_PRESETS } from "../model/types";
import { Icon } from "./Icon";
import { ColorField, NumberInput, Section, SelectField, Toggle } from "./Controls";
import { readImageFile } from "../lib/files";

export function Inspector({
  api,
  onPageSetup,
  notify,
}: {
  api: EditorApi;
  onPageSetup: () => void;
  notify: (message: string, kind?: "info" | "error") => void;
}) {
  const { doc, page, pageIndex, selectedObjects } = api;
  const imageInput = useRef<HTMLInputElement>(null);
  if (!doc || !page) return null;
  const first = selectedObjects[0];
  const count = selectedObjects.length;
  const allText = count > 0 && selectedObjects.every((o) => o.kind === "text");
  const allShapes = count > 0 && selectedObjects.every((o) => o.kind === "shape");
  const firstText = first?.kind === "text" ? (first as TextObject) : null;
  const paintObj = first && first.kind !== "image" ? first : null;

  const update = (mutator: (obj: SceneObject) => void) => api.updateSelected(mutator);

  return (
    <aside
      className="inspector"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) e.preventDefault();
      }}
    >
      <div className="pane-head inspector-head">
        <span>{count ? (count > 1 ? `${count} objects` : objectLabel(first)) : "Page setup"}</span>
        <button type="button" className="icon-btn" title="Hide inspector" onClick={() => api.setView({ inspector: false })}>
          <Icon name="close" size={15} />
        </button>
      </div>

      {!first && (
        <>
          <Section title="Page">
            <div className="page-size-card">
              <div>
                <strong>
                  {Math.round((doc.pageW / 72) * 100) / 100} × {Math.round((doc.pageH / 72) * 100) / 100} in
                </strong>
                <span>
                  {PAGE_PRESETS.find((p) => Math.abs(p.w - doc.pageW) < 1 && Math.abs(p.h - doc.pageH) < 1)?.label ?? "Custom size"} ·{" "}
                  {doc.pageW > doc.pageH ? "Landscape" : "Portrait"}
                </span>
              </div>
              <button type="button" className="accent-button small" onClick={onPageSetup}>
                Change
              </button>
            </div>
            <div className="margin-readout">
              <span>Margins</span>
              <code>
                T {inInches(doc.margins.top)} · R {inInches(doc.margins.right)} · B {inInches(doc.margins.bottom)} · L {inInches(doc.margins.left)}
              </code>
            </div>
          </Section>
          <Section title="Background">
            <ColorField
              label="Page colour"
              value={page.background || doc.pageBackground}
              onChange={(color) =>
                api.apply((d) => {
                  const p = d.pages[pageIndex];
                  if (p) p.background = color;
                })
              }
            />
            <button
              type="button"
              className="ghost-button"
              onClick={() =>
                api.apply((d) => {
                  d.pageBackground = page.background || d.pageBackground;
                  d.pages.forEach((p) => (p.background = ""));
                })
              }
            >
              Apply this colour to all pages
            </button>
          </Section>
          <Section title="Tips">
            <ul className="tips">
              <li>Double-click any text box to edit it.</li>
              <li>Drop a picture anywhere on the page.</li>
              <li>Drag the round handle above a selection to rotate.</li>
              <li>Imported Publisher files stay fully editable.</li>
            </ul>
          </Section>
        </>
      )}

      {first && (
        <>
          <div className="selection-summary">
            <span className="object-badge">
              <Icon name={first.kind === "text" ? "text" : first.kind === "image" ? "image" : "shapes"} size={15} />
            </span>
            <div>
              <strong>{count > 1 ? `${count} selected objects` : first.name}</strong>
              <span>{objectType(first)}</span>
            </div>
            <div className="summary-actions">
              <button type="button" title="Duplicate" onClick={api.duplicateSelection}>
                <Icon name="duplicate" size={14} />
              </button>
              <button type="button" title="Delete" onClick={api.deleteSelection}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          </div>

          <Section title="Position & size">
            <div className="grid-2">
              <NumberInput label="X" value={first.x} suffix="pt" onCommit={(v) => update((o) => (o.x = v))} />
              <NumberInput label="Y" value={first.y} suffix="pt" onCommit={(v) => update((o) => (o.y = v))} />
              <NumberInput label="W" value={first.w} min={1} suffix="pt" onCommit={(v) => update((o) => (o.w = Math.max(1, v)))} />
              <NumberInput label="H" value={first.h} min={1} suffix="pt" onCommit={(v) => update((o) => (o.h = Math.max(1, v)))} />
            </div>
            <div className="grid-2">
              <NumberInput label="Rotate" value={first.rotation} min={-360} max={360} suffix="°" onCommit={(v) => update((o) => (o.rotation = v))} />
              <NumberInput label="Opacity" value={Math.round(first.opacity * 100)} min={0} max={100} suffix="%" onCommit={(v) => update((o) => (o.opacity = v / 100))} />
            </div>
            {count === 1 && (
              <Toggle label="Lock position" checked={first.locked} onChange={(v) => update((o) => (o.locked = v))} />
            )}
          </Section>

          <Section title="Arrange">
            <div className="arrange-grid">
              <button type="button" onClick={() => api.bringForward(true)}>
                <Icon name="front" size={16} /> Bring to front
              </button>
              <button type="button" onClick={() => api.bringForward()}>
                <Icon name="chevronRight" size={16} /> Bring forward
              </button>
              <button type="button" onClick={() => api.sendBackward()}>
                <Icon name="chevronRight" size={16} style={{ transform: "rotate(180deg)" }} /> Send backward
              </button>
              <button type="button" onClick={() => api.sendBackward(true)}>
                <Icon name="back" size={16} /> Send to back
              </button>
            </div>
          </Section>

          {allText && firstText && (
            <Section title="Typography">
              <SelectField
                label="Font"
                value={firstText.style.fontFamily}
                options={FONT_CHOICES.map((f) => ({ value: f.name, label: f.name }))}
                onChange={(v) => update((o) => { if (o.kind === "text") o.style.fontFamily = v; })}
              />
              <div className="grid-2">
                <NumberInput
                  label="Size"
                  value={firstText.style.fontSize}
                  min={4}
                  max={500}
                  step={0.5}
                  suffix="pt"
                  onCommit={(v) => update((o) => { if (o.kind === "text") o.style.fontSize = v; })}
                />
                <NumberInput
                  label="Leading"
                  value={firstText.style.lineHeight}
                  min={0.6}
                  max={4}
                  step={0.05}
                  onCommit={(v) => update((o) => { if (o.kind === "text") o.style.lineHeight = v; })}
                />
              </div>
              <div className="format-strip">
                <button
                  type="button"
                  className={firstText.style.bold ? "active" : ""}
                  onClick={() => update((o) => { if (o.kind === "text") o.style.bold = !o.style.bold; })}
                  title="Bold"
                >
                  <Icon name="bold" size={16} />
                </button>
                <button
                  type="button"
                  className={firstText.style.italic ? "active" : ""}
                  onClick={() => update((o) => { if (o.kind === "text") o.style.italic = !o.style.italic; })}
                  title="Italic"
                >
                  <Icon name="italic" size={16} />
                </button>
                <button
                  type="button"
                  className={firstText.style.underline ? "active" : ""}
                  onClick={() => update((o) => { if (o.kind === "text") o.style.underline = !o.style.underline; })}
                  title="Underline"
                >
                  <Icon name="underline" size={16} />
                </button>
                <span className="mini-sep" />
                {(["left", "center", "right", "justify"] as Align[]).map((align) => (
                  <button
                    key={align}
                    type="button"
                    className={firstText.style.align === align ? "active" : ""}
                    onClick={() => update((o) => { if (o.kind === "text") o.style.align = align; })}
                    title={`Align ${align}`}
                  >
                    <Icon name={align === "left" ? "alignLeft" : align === "center" ? "alignCenter" : align === "right" ? "alignRight" : "alignJustify"} size={16} />
                  </button>
                ))}
              </div>
              <ColorField
                label="Text colour"
                value={firstText.style.color}
                onChange={(v) => update((o) => { if (o.kind === "text") o.style.color = v; })}
              />
              <div className="grid-2">
                <SelectField
                  label="Vertical"
                  value={firstText.style.valign}
                  options={[
                    { value: "top", label: "Top" },
                    { value: "middle", label: "Middle" },
                    { value: "bottom", label: "Bottom" },
                  ]}
                  onChange={(v) => update((o) => { if (o.kind === "text") o.style.valign = v as TextObject["style"]["valign"]; })}
                />
                <NumberInput
                  label="Padding"
                  value={firstText.style.padding}
                  min={0}
                  max={72}
                  suffix="pt"
                  onCommit={(v) => update((o) => { if (o.kind === "text") o.style.padding = v; })}
                />
              </div>
              <div className="grid-2">
                <NumberInput
                  label="Columns"
                  value={firstText.style.columns}
                  min={1}
                  max={6}
                  onCommit={(v) => update((o) => { if (o.kind === "text") o.style.columns = Math.round(v); })}
                />
                <NumberInput
                  label="Gap"
                  value={firstText.style.columnGap}
                  min={0}
                  max={200}
                  suffix="pt"
                  onCommit={(v) => update((o) => { if (o.kind === "text") o.style.columnGap = v; })}
                />
              </div>
            </Section>
          )}

          <Section title="Text wrap" defaultOpen={first.wrap.mode !== "none"}>
            <SelectField
              label="Flow around"
              value={first.wrap.mode}
              options={[
                { value: "none", label: "None" },
                { value: "square", label: "Square" },
                { value: "topBottom", label: "Top and bottom" },
              ]}
              onChange={(v) =>
                update((o) => {
                  o.wrap.mode = v as SceneObject["wrap"]["mode"];
                })
              }
            />
            {first.wrap.mode === "square" && (
              <SelectField
                label="Sides"
                value={first.wrap.sides}
                options={[
                  { value: "both", label: "Both sides" },
                  { value: "left", label: "Left side" },
                  { value: "right", label: "Right side" },
                  { value: "largest", label: "Larger side" },
                ]}
                onChange={(v) =>
                  update((o) => {
                    o.wrap.sides = v as SceneObject["wrap"]["sides"];
                  })
                }
              />
            )}
            {first.wrap.mode !== "none" && (
              <div className="grid-2">
                <NumberInput label="Top" value={first.wrap.top} min={0} max={500} suffix="pt" onCommit={(v) => update((o) => (o.wrap.top = Math.max(0, v)))} />
                <NumberInput label="Bottom" value={first.wrap.bottom} min={0} max={500} suffix="pt" onCommit={(v) => update((o) => (o.wrap.bottom = Math.max(0, v)))} />
                <NumberInput label="Left" value={first.wrap.left} min={0} max={500} suffix="pt" onCommit={(v) => update((o) => (o.wrap.left = Math.max(0, v)))} />
                <NumberInput label="Right" value={first.wrap.right} min={0} max={500} suffix="pt" onCommit={(v) => update((o) => (o.wrap.right = Math.max(0, v)))} />
              </div>
            )}
            {firstText && allText && (
              <Toggle
                label="Wrap text around objects"
                checked={firstText.wrapAround !== false}
                onChange={(v) =>
                  update((o) => {
                    if (o.kind === "text") o.wrapAround = v;
                  })
                }
              />
            )}
          </Section>

          {paintObj && (
            <Section title="Fill" defaultOpen={Boolean(allShapes)}>
              <SelectField
                label="Type"
                value={paintObj.fill.type}
                options={[
                  { value: "none", label: "None" },
                  { value: "solid", label: "Solid" },
                  { value: "gradient", label: "Gradient" },
                ]}
                onChange={(v) =>
                  update((o) => {
                    if (o.kind === "shape" || o.kind === "text") {
                      o.fill.type = v as "none" | "solid" | "gradient";
                      if (!o.fill.color) o.fill.color = "#e9dfc9";
                      if (!o.fill.color2) o.fill.color2 = "#c2571f";
                    }
                  })
                }
              />
              {paintObj.fill.type !== "none" && (
                <>
                  <ColorField
                    label={paintObj.fill.type === "gradient" ? "From" : "Colour"}
                    value={paintObj.fill.color}
                    onChange={(v) => update((o) => { if (o.kind === "shape" || o.kind === "text") o.fill.color = v; })}
                  />
                  {paintObj.fill.type === "gradient" && (
                    <>
                      <ColorField
                        label="To"
                        value={paintObj.fill.color2}
                        onChange={(v) => update((o) => { if (o.kind === "shape" || o.kind === "text") o.fill.color2 = v; })}
                      />
                      <NumberInput
                        label="Angle"
                        value={paintObj.fill.angle}
                        min={0}
                        max={360}
                        suffix="°"
                        onCommit={(v) => update((o) => { if (o.kind === "shape" || o.kind === "text") o.fill.angle = v; })}
                      />
                    </>
                  )}
                </>
              )}
            </Section>
          )}

          <Section title="Border & corners" defaultOpen={false}>
            <Toggle
              label="Outline"
              checked={first.stroke.enabled}
              onChange={(v) =>
                update((o) => {
                  if (o.kind === "image") return;
                  o.stroke.enabled = v;
                  if (v && o.stroke.width <= 0) o.stroke.width = 1;
                })
              }
            />
            {first.stroke.enabled && (
              <>
                <ColorField
                  label="Outline colour"
                  value={first.stroke.color}
                  onChange={(v) => update((o) => { if (o.kind !== "image") o.stroke.color = v; })}
                />
                <div className="grid-2">
                  <NumberInput
                    label="Width"
                    value={first.stroke.width}
                    min={0.1}
                    max={40}
                    step={0.25}
                    suffix="pt"
                    onCommit={(v) => update((o) => { if (o.kind !== "image") o.stroke.width = v; })}
                  />
                  <SelectField
                    label="Style"
                    value={first.stroke.dash}
                    options={[
                      { value: "solid", label: "Solid" },
                      { value: "dash", label: "Dashed" },
                      { value: "dot", label: "Dotted" },
                      { value: "dashdot", label: "Dash-dot" },
                    ]}
                    onChange={(v) => update((o) => { if (o.kind !== "image") o.stroke.dash = v as "solid" | "dash" | "dot" | "dashdot"; })}
                  />
                </div>
              </>
            )}
            {first.kind !== "image" && (
              <NumberInput
                label="Corner radius"
                value={first.radius}
                min={0}
                max={400}
                suffix="pt"
                onCommit={(v) => update((o) => { if (o.kind !== "image") o.radius = v; })}
              />
            )}
          </Section>

          {count === 1 && first.kind === "image" && (
            <Section title="Picture">
              <SelectField
                label="Fit"
                value={first.fit}
                options={[
                  { value: "cover", label: "Fill frame (crop)" },
                  { value: "contain", label: "Fit inside" },
                  { value: "fill", label: "Stretch" },
                ]}
                onChange={(v) =>
                  update((o) => {
                    if (o.kind === "image") o.fit = v as "fill" | "cover" | "contain";
                  })
                }
              />
              <NumberInput
                label="Corner radius"
                value={first.radius}
                min={0}
                max={400}
                suffix="pt"
                onCommit={(v) => update((o) => { if (o.kind === "image") o.radius = v; })}
              />
              <button type="button" className="ghost-button" onClick={() => imageInput.current?.click()}>
                <Icon name="image" size={14} /> Replace picture…
              </button>
            </Section>
          )}

          <Section title="Shadow" defaultOpen={false}>
            <Toggle label="Drop shadow" checked={first.shadow.enabled} onChange={(v) => update((o) => (o.shadow.enabled = v))} />
            {first.shadow.enabled && (
              <>
                <ColorField label="Colour" value={first.shadow.color} onChange={(v) => update((o) => (o.shadow.color = v))} />
                <div className="grid-2">
                  <NumberInput label="X" value={first.shadow.dx} min={-100} max={100} onCommit={(v) => update((o) => (o.shadow.dx = v))} />
                  <NumberInput label="Y" value={first.shadow.dy} min={-100} max={100} onCommit={(v) => update((o) => (o.shadow.dy = v))} />
                  <NumberInput label="Blur" value={first.shadow.blur} min={0} max={100} onCommit={(v) => update((o) => (o.shadow.blur = v))} />
                  <NumberInput
                    label="Opacity"
                    value={Math.round(first.shadow.opacity * 100)}
                    min={0}
                    max={100}
                    suffix="%"
                    onCommit={(v) => update((o) => (o.shadow.opacity = v / 100))}
                  />
                </div>
              </>
            )}
          </Section>
        </>
      )}

      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || !first) return;
          try {
            const { src, w, h } = await readImageFile(file);
            api.updateObject(first.id, (o) => {
              if (o.kind === "image") {
                o.src = src;
                o.name = file.name.replace(/\.[^.]+$/, "");
                const ratio = w / h;
                const currentRatio = o.w / o.h;
                if (Math.abs(currentRatio - ratio) > 0.05) o.h = o.w / ratio;
              }
            });
          } catch (err) {
            notify(err instanceof Error ? err.message : "That picture could not be added.", "error");
          }
        }}
      />
    </aside>
  );
}

function objectLabel(obj: SceneObject | undefined): string {
  if (!obj) return "Format";
  if (obj.kind === "text") return "Text";
  if (obj.kind === "image") return "Picture";
  if (obj.kind === "table") return "Table";
  return shapeLabel(obj.shape);
}

function objectType(obj: SceneObject): string {
  if (obj.kind === "text") return "Text frame";
  if (obj.kind === "image") return "Picture";
  if (obj.kind === "table") return `${obj.rows.length} × ${obj.columns.length} table`;
  return shapeLabel(obj.shape);
}

function shapeLabel(shape: ShapeKind): string {
  const map: Record<ShapeKind, string> = {
    rect: "Rectangle",
    roundRect: "Rounded rectangle",
    ellipse: "Oval",
    triangle: "Triangle",
    diamond: "Diamond",
    star: "Star",
    hexagon: "Hexagon",
    arrow: "Arrow",
    line: "Line",
  };
  return map[shape] ?? "Shape";
}

function inInches(pt: number): string {
  return `${Math.round((pt / 72) * 100) / 100}″`;
}
