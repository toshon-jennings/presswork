import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorApi } from "../state/useEditor";
import type { Align, ShapeKind, TextObject, TextStyle } from "../model/types";
import { FONT_CHOICES } from "../model/types";
import { Icon, type IconName } from "./Icon";
import { Toggle } from "./Controls";
import { ThemeToggle } from "./ThemeToggle";
import { readImageFile } from "../lib/files";
import { sanitizeRichHtml } from "../model/html";
import { loadLocalFontFile, localFontFamilies } from "../format/localFonts";
import { applyInlineStyle, editorElement, focusEditor, readSelectionFormat } from "../lib/textSelection";
import { LIVE_FIELDS } from "../format/fields";
import { documentPalette, lowContrastPairs } from "../format/palette";
import { csvTable, fillTemplate } from "../format/csv";

export type RibbonTab = "home" | "insert" | "design" | "view" | "file";

const SHAPES: { shape: ShapeKind; label: string; icon: IconName }[] = [
  { shape: "rect", label: "Rectangle", icon: "border" },
  { shape: "roundRect", label: "Rounded", icon: "border" },
  { shape: "ellipse", label: "Oval", icon: "shapes" },
  { shape: "line", label: "Line", icon: "lineHeight" },
  { shape: "triangle", label: "Triangle", icon: "corner" },
  { shape: "diamond", label: "Diamond", icon: "sparkles" },
  { shape: "star", label: "Star", icon: "sparkles" },
  { shape: "hexagon", label: "Hexagon", icon: "layers" },
  { shape: "arrow", label: "Arrow", icon: "arrowRight" },
];

const SWATCHES = ["#ffffff", "#f6f1e7", "#e9dfc9", "#11201d", "#2c2a23", "#c2571f", "#f2a43a", "#7a8b6f", "#4d6a7a", "#b6412f", "#d9c7a7", "#1e3a5f"];

interface RibbonProps {
  api: EditorApi;
  tab: RibbonTab;
  onTab: (tab: RibbonTab) => void;
  onNew: () => void;
  onOpen: () => void;
  onImportPub: () => void;
  onSave: () => void;
  onExportPdf: () => void;
  onExportPng: () => void;
  onPageSetup: () => void;
  onClose: () => void;
  notify: (message: string, kind?: "info" | "error") => void;
  busy: boolean;
}

export function Ribbon(props: RibbonProps) {
  const { api, tab, onTab, busy } = props;
  const { doc, selection, selectedObjects, editingId } = api;
  const [titleDraft, setTitleDraft] = useState(doc?.title ?? "");
  const [formatTick, bump] = useState(0);
  const [sizeDraft, setSizeDraft] = useState("12");
  const sizeFocused = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const fontInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const palette = useMemo(() => (doc ? documentPalette(doc) : []), [doc]);
  const contrast = useMemo(() => (doc ? lowContrastPairs(doc) : []), [doc]);
  const [localNames, setLocalNames] = useState<string[]>(() => localFontFamilies());
  const [bgAll, setBgAll] = useState(false);

  useEffect(() => setTitleDraft(doc?.title ?? ""), [doc?.title]);

  // The ribbon must follow the caret, not just the text frame, while editing.
  useEffect(() => {
    if (!editingId) return;
    const update = () => bump((n) => n + 1);
    document.addEventListener("selectionchange", update);
    document.addEventListener("keyup", update);
    document.addEventListener("mouseup", update);
    return () => {
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("keyup", update);
      document.removeEventListener("mouseup", update);
    };
  }, [editingId]);

  if (!doc) return null;

  const editingObj = editingId ? doc.pages.flatMap((p) => p.objects).find((o) => o.id === editingId) : undefined;
  const targetText = (editingObj?.kind === "text" ? editingObj : selectedObjects.find((o): o is TextObject => o.kind === "text")) as TextObject | undefined;
  const s = targetText?.style;
  const format = editingId ? readSelectionFormat() : null;
  const shownFamily = format?.fontFamily ?? s?.fontFamily ?? "Inter";
  const shownSize = format?.fontSize ?? s?.fontSize ?? 12;
  const shownColor = format?.color ?? s?.color ?? "#1e1b16";
  const shownAlign = format?.align ?? s?.align ?? "left";
  const shownBold = format ? format.bold : Boolean(s?.bold);
  const shownItalic = format ? format.italic : Boolean(s?.italic);
  const shownUnderline = format ? format.underline : Boolean(s?.underline);
  // A font file the user loaded this session is a choice like any other.
  const fontNames = [
    ...FONT_CHOICES.map((font) => font.name),
    ...localNames.filter((name) => !FONT_CHOICES.some((font) => font.name.toLowerCase() === name.toLowerCase())),
  ];

  useEffect(() => {
    if (!sizeFocused.current) setSizeDraft(formatNumber(shownSize));
  }, [shownSize]);

  const commitTitle = () => {
    const next = titleDraft.trim() || "Untitled publication";
    setTitleDraft(next);
    if (next !== doc.title) api.apply((d) => { d.title = next; });
  };

  const syncEditable = () => {
    if (!editingId) return;
    const el = editorElement();
    if (!el) return;
    const cellWrap = el.closest<HTMLElement>("[data-cell-index]");
    const cellIndex = cellWrap ? Number(cellWrap.dataset.cellIndex) : NaN;
    api.updateObject(editingId, (obj) => {
      if (obj.kind === "text") obj.html = sanitizeRichHtml(el.innerHTML);
      else if (obj.kind === "table" && Number.isInteger(cellIndex) && obj.cells[cellIndex]) {
        obj.cells[cellIndex].html = sanitizeRichHtml(el.innerHTML);
      }
    });
  };

  const insertField = (token: string) => {
    const el = editingId ? editorElement() : null;
    if (el) {
      el.focus();
      let inserted = false;
      try {
        inserted = document.execCommand("insertText", false, token);
      } catch {
        inserted = false;
      }
      if (!inserted || !el.textContent?.includes(token)) {
        el.appendChild(document.createTextNode(token));
      }
      syncEditable();
      return;
    }
    const target = selectedObjects.find((obj): obj is TextObject => obj.kind === "text");
    if (target) {
      api.updateObject(target.id, (obj) => {
        if (obj.kind === "text") obj.html = sanitizeRichHtml(`${obj.html}<p>${token}</p>`);
      });
      return;
    }
    api.addText({ html: `<p>${token}</p>` });
  };

  const mergeCsvFile = async (file: File) => {
    try {
      const text = await file.text();
      const table = csvTable(text);
      if (!table.rows.length) {
        props.notify("That CSV has headers but no rows to merge.", "error");
        return;
      }
      api.apply((d) => {
        const filled = fillTemplate(d, table.rows);
        d.pages = filled.pages;
      });
      api.setPageIndex(0);
      props.notify(`Filled the template page with ${table.rows.length} row${table.rows.length === 1 ? "" : "s"} from ${file.name}.`);
    } catch (err) {
      props.notify(err instanceof Error ? err.message : "That CSV could not be read.", "error");
    }
  };

  const exec = (command: string, value?: string) => {
    if (!editorElement()) return false;
    if (editingId) focusEditor();
    try {
      document.execCommand("styleWithCSS", false, "true");
      document.execCommand(command, false, value);
    } catch {
      return false;
    }
    syncEditable();
    bump((n) => n + 1);
    return true;
  };

  const setTextStyle = (patch: Partial<TextStyle>) => {
    if (editingId) {
      if (patch.align) {
        const command = patch.align === "center" ? "justifyCenter" : patch.align === "right" ? "justifyRight" : patch.align === "justify" ? "justifyFull" : "justifyLeft";
        if (exec(command)) return;
      } else if (patch.fontFamily) {
        if (exec("fontName", patch.fontFamily)) return;
      } else if (patch.fontSize != null) {
        if (applyInlineStyle("font-size", `${patch.fontSize}px`)) {
          syncEditable();
          bump((n) => n + 1);
          return;
        }
      } else if (patch.color) {
        if (applyInlineStyle("color", patch.color)) {
          syncEditable();
          bump((n) => n + 1);
          return;
        }
      }
      // A collapsed caret cannot be wrapped in a span; change the frame's
      // base style, which is what new text will inherit.
      api.updateObject(editingId, (obj) => {
        if (obj.kind === "text") Object.assign(obj.style, patch);
      });
      bump((n) => n + 1);
      return;
    }
    api.updateSelected((obj) => {
      if (obj.kind === "text") Object.assign(obj.style, patch);
    });
  };

  const commitFontSize = () => {
    const parsed = Number.parseFloat(sizeDraft);
    if (!Number.isFinite(parsed)) {
      setSizeDraft(formatNumber(shownSize));
      return;
    }
    const next = Math.max(4, Math.min(400, parsed));
    setSizeDraft(formatNumber(next));
    if (Math.abs(next - shownSize) > 0.05) setTextStyle({ fontSize: next });
  };
  void formatTick;

  const applyBg = (color: string) => {
    api.apply((d) => {
      if (bgAll) {
        d.pageBackground = color;
        d.pages.forEach((p) => (p.background = ""));
      } else {
        const page = d.pages[api.pageIndex];
        if (page) page.background = color;
      }
    });
  };

  const currentBg = doc.pages[api.pageIndex]?.background || doc.pageBackground;
  const hasSelection = selection.length > 0;

  return (
    <header className="ribbon">
      <div className="titlebar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="logo" size={30} />
          </span>
          <span className="brand-name">Presswork</span>
        </div>
        <div className="titlebar-doc">
          <input
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
            }}
            aria-label="Publication title"
          />
          <span className="titlebar-size">
            {Math.round(doc.pageW)} × {Math.round(doc.pageH)} pt · {doc.pages.length} {doc.pages.length === 1 ? "page" : "pages"}
          </span>
        </div>
        <div className="titlebar-actions">
          <button type="button" className="tb-icon" title="Undo (⌘Z)" disabled={!api.canUndo} onClick={api.undo}>
            <Icon name="undo" size={17} />
          </button>
          <button type="button" className="tb-icon" title="Redo (⇧⌘Z)" disabled={!api.canRedo} onClick={api.redo}>
            <Icon name="redo" size={17} />
          </button>
          <span className="tb-sep" />
          <ThemeToggle className="tb-icon" />
          <button type="button" className="save-button" onClick={props.onSave} title="Save publication (⌘S)">
            <Icon name="save" size={15} />
            Save
          </button>
        </div>
      </div>

      <nav className="ribbon-tabs" aria-label="Ribbon tabs">
        {(
          [
            ["home", "Home"],
            ["insert", "Insert"],
            ["design", "Page Design"],
            ["view", "View"],
            ["file", "File"],
          ] as [RibbonTab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" className={`ribbon-tab ${tab === id ? "active" : ""} ${id === "file" ? "file" : ""}`} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
        <span className="ribbon-tabs-fill" />
        <span className="ribbon-tip">
          <Icon name="sparkles" size={13} /> Opens real .pub files
        </span>
      </nav>

      <div
        className="ribbon-body"
        onMouseDown={(e) => {
          // Keep the caret and selection in the on-canvas text editor when a
          // toolbar button is pressed; otherwise formatting would apply to a
          // blurred editor and silently do nothing.
          if ((e.target as HTMLElement).closest("button")) e.preventDefault();
        }}
      >
        {tab === "home" && (
          <>
            <Group label="History">
              <BigButton icon="undo" label="Undo" disabled={!api.canUndo} onClick={api.undo} />
              <BigButton icon="redo" label="Redo" disabled={!api.canRedo} onClick={api.redo} />
            </Group>
            <Group label="Clipboard">
              <BigButton icon="duplicate" label="Duplicate" disabled={!hasSelection} onClick={api.duplicateSelection} />
              <div className="stack">
                <SmallButton icon="file" label="Paste" onClick={api.pasteClipboard} />
                <SmallButton icon="back" label="Copy" onClick={api.copySelection} disabled={!hasSelection} />
              </div>
            </Group>
            <Group label="Objects">
              <BigButton icon="text" label="Text box" onClick={() => api.addText()} />
              <div className="stack">
                <SmallButton icon="front" label="Forward" onClick={() => api.bringForward()} disabled={!hasSelection} />
                <SmallButton icon="back" label="Backward" onClick={() => api.sendBackward()} disabled={!hasSelection} />
              </div>
              <button type="button" className="danger-icon" title="Delete selection" disabled={!hasSelection} onClick={api.deleteSelection}>
                <Icon name="trash" size={17} />
              </button>
            </Group>
            <Group label="Text">
              <div className="font-controls">
                <select
                  value={shownFamily}
                  onChange={(e) => setTextStyle({ fontFamily: e.target.value })}
                  disabled={!s && !editingId}
                  aria-label="Font"
                >
                  {shownFamily && !fontNames.includes(shownFamily) && (
                    <option value={shownFamily}>{shownFamily}</option>
                  )}
                  {fontNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="decimal"
                  className="size-input"
                  value={sizeDraft}
                  disabled={!s && !editingId}
                  title="Font size in points"
                  onFocus={() => {
                    sizeFocused.current = true;
                    setSizeDraft(formatNumber(shownSize));
                  }}
                  onChange={(e) => setSizeDraft(e.target.value)}
                  onBlur={() => {
                    if (!sizeFocused.current) return;
                    sizeFocused.current = false;
                    commitFontSize();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      // Commit once: blurring below must not apply the size a
                      // second time and nest another span.
                      sizeFocused.current = false;
                      commitFontSize();
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                    if (e.key === "Escape") {
                      sizeFocused.current = false;
                      setSizeDraft(formatNumber(shownSize));
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="Font size"
                />
                <span className="size-unit">pt</span>
              </div>
              <div className="format-row">
                <SmallButton icon="bold" label="Bold" active={shownBold} onClick={() => (editingId ? exec("bold") : setTextStyle({ bold: !s?.bold }))} disabled={!s && !editingId} />
                <SmallButton icon="italic" label="Italic" active={shownItalic} onClick={() => (editingId ? exec("italic") : setTextStyle({ italic: !s?.italic }))} disabled={!s && !editingId} />
                <SmallButton icon="underline" label="Underline" active={shownUnderline} onClick={() => (editingId ? exec("underline") : setTextStyle({ underline: !s?.underline }))} disabled={!s && !editingId} />
                <span className="mini-sep" />
                <label className={`swatch-button ${!s && !editingId ? "disabled" : ""}`} title="Text colour">
                  <span style={{ background: hexColor(shownColor) }} />
                  <input type="color" value={hexColor(shownColor)} disabled={!s && !editingId} onChange={(e) => setTextStyle({ color: e.target.value })} />
                </label>
                <span className="mini-sep" />
                <button
                  type="button"
                  className="small-btn"
                  title="Load a licensed font file from this computer"
                  onClick={() => fontInput.current?.click()}
                >
                  <Icon name="upload" size={15} />
                </button>
              </div>
            </Group>
            <Group label="Paragraph">
              <div className="format-row">
                {(
                  [
                    ["left", "alignLeft", "Align left"],
                    ["center", "alignCenter", "Center"],
                    ["right", "alignRight", "Align right"],
                    ["justify", "alignJustify", "Justify"],
                  ] as [Align, IconName, string][]
                ).map(([align, icon, label]) => (
                  <SmallButton
                    key={align}
                    icon={icon}
                    label={label}
                    active={shownAlign === align}
                    disabled={!s && !editingId}
                    onClick={() => setTextStyle({ align })}
                  />
                ))}
              </div>
              <div className="line-controls">
                <label>
                  Line
                  <input
                    type="number"
                    min={0.7}
                    max={4}
                    step={0.05}
                    value={Math.round((s?.lineHeight ?? 1.35) * 100) / 100}
                    disabled={!s}
                    onChange={(e) => setTextStyle({ lineHeight: Math.max(0.7, Math.min(4, Number(e.target.value) || 1.35)) })}
                  />
                </label>
                <label>
                  Columns
                  <select value={s?.columns ?? 1} disabled={!s} onChange={(e) => setTextStyle({ columns: Number(e.target.value) })}>
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                    <option value={4}>4</option>
                  </select>
                </label>
              </div>
            </Group>
            <Group label="Page">
              <BigButton icon="pages" label="Add page" onClick={api.addPage} />
              <BigButton icon="letter" label="Page setup" onClick={props.onPageSetup} />
            </Group>
          </>
        )}

        {tab === "insert" && (
          <>
            <Group label="Insert">
              <BigButton icon="text" label="Text box" onClick={() => api.addText()} />
              <BigButton icon="image" label="Picture" onClick={() => imageInput.current?.click()} />
              <BigButton icon="pages" label="Blank page" onClick={api.addPage} />
              <BigButton icon="pub" label="Publisher file" onClick={props.onImportPub} accent />
            </Group>
            <Group label="Fields">
              <div className="field-grid">
                {LIVE_FIELDS.map((field) => (
                  <SmallButton key={field.name} icon="pages" label={field.label} onClick={() => insertField(field.token)} />
                ))}
              </div>
            </Group>
            <Group label="CSV merge">
              <SmallButton icon="file" label="Merge CSV" onClick={() => csvInput.current?.click()} />
            </Group>
            <Group label="Shapes">
              <div className="shape-grid">
                {SHAPES.map((item) => (
                  <button key={item.shape} type="button" className="shape-btn" onClick={() => api.addShape(item.shape)} title={item.label}>
                    <ShapeGlyph shape={item.shape} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </Group>
            <Group label="Publisher">
              <div className="insert-note">
                <Icon name="pub" size={18} />
                <div>
                  <strong>Open a .pub file</strong>
                  <span>Publisher 2002–2019 documents are read directly, in the browser.</span>
                </div>
                <button type="button" className="accent-button" onClick={props.onImportPub}>
                  Choose file
                </button>
              </div>
            </Group>
          </>
        )}

        {tab === "design" && (
          <>
            <Group label="Page">
              <BigButton icon="letter" label="Size & margins" onClick={props.onPageSetup} />
              <BigButton icon="grid" label={api.view.guides ? "Hide margins" : "Show margins"} onClick={() => api.setView({ guides: !api.view.guides })} />
            </Group>
            <Group label="Background">
              <div className="swatch-row">
                {SWATCHES.map((color) => (
                  <button key={color} type="button" className={`swatch ${currentBg.toLowerCase() === color ? "selected" : ""}`} style={{ background: color }} title={color} onClick={() => applyBg(color)}>
                    {currentBg.toLowerCase() === color && <Icon name="check" size={12} />}
                  </button>
                ))}
                <label className="swatch custom" title="Custom background">
                  <Icon name="palette" size={14} />
                  <input type="color" value={/^#[0-9a-f]{6}$/i.test(currentBg) ? currentBg : "#ffffff"} onChange={(e) => applyBg(e.target.value)} />
                </label>
              </div>
              <Toggle label="Apply to every page" checked={bgAll} onChange={setBgAll} />
            </Group>
            <Group label="Guides">
              <Toggle label="Margin guides" checked={api.view.guides} onChange={(v) => api.setView({ guides: v })} />
              <Toggle label="Grid" checked={api.view.grid} onChange={(v) => api.setView({ grid: v })} />
              <Toggle label="Snap to guides" checked={api.view.snap} onChange={(v) => api.setView({ snap: v })} />
            </Group>
            <Group label="Palette">
              <div className="palette-group">
                <div className="swatch-row">
                  {palette.map((entry) => (
                    <span key={entry.color} className="swatch read-only" style={{ background: entry.color }} title={`${entry.color} · ${entry.count} use${entry.count === 1 ? "" : "s"}`} />
                  ))}
                </div>
                {contrast.length > 0 ? (
                  <div className="contrast-warning" title={contrast.map((pair) => `${pair.foreground} on ${pair.background} (page ${pair.page}): ${pair.ratio.toFixed(2)}:1`).join("\n")}>
                    <strong>Low contrast</strong>
                    <span>{contrast.length} text/background pair{contrast.length === 1 ? "" : "s"} below 4.5:1</span>
                  </div>
                ) : (
                  <span className="contrast-ok">Text contrast is at least 4.5:1</span>
                )}
              </div>
            </Group>
            <Group label="Document">
              <div className="doc-summary">
                <div>
                  <strong>{doc.pages.length}</strong>
                  <span>pages</span>
                </div>
                <div>
                  <strong>{Math.round(doc.pageW / 72 * 100) / 100} × {Math.round(doc.pageH / 72 * 100) / 100}</strong>
                  <span>inches</span>
                </div>
                <div>
                  <strong>{doc.pages.reduce((n, p) => n + p.objects.length, 0)}</strong>
                  <span>objects</span>
                </div>
              </div>
            </Group>
          </>
        )}

        {tab === "view" && (
          <>
            <Group label="Show">
              <Toggle label="Rulers" checked={api.view.rulers} onChange={(v) => api.setView({ rulers: v })} />
              <Toggle label="Grid" checked={api.view.grid} onChange={(v) => api.setView({ grid: v })} />
              <Toggle label="Margin guides" checked={api.view.guides} onChange={(v) => api.setView({ guides: v })} />
              <Toggle label="Snap" checked={api.view.snap} onChange={(v) => api.setView({ snap: v })} />
            </Group>
            <Group label="Panels">
              <Toggle label="Pages pane" checked={api.view.pagePane} onChange={(v) => api.setView({ pagePane: v })} />
              <Toggle label="Format inspector" checked={api.view.inspector} onChange={(v) => api.setView({ inspector: v })} />
            </Group>
            <Group label="Zoom">
              <div className="zoom-buttons">
                {[0.5, 0.75, 1, 1.5].map((z) => (
                  <button key={z} type="button" className={Math.abs(api.zoom - z) < 0.01 ? "active" : ""} onClick={() => api.setZoom(z)}>
                    {z * 100}%
                  </button>
                ))}
                <button type="button" onClick={() => api.fitZoom()}>Fit page</button>
              </div>
            </Group>
          </>
        )}

        {tab === "file" && (
          <div className="backstage">
            <div className="file-actions">
              <FileAction icon="plus" title="New publication" blurb="Start from a template or a blank page" onClick={props.onNew} />
              <FileAction icon="folder" title="Open…" blurb="Open a Presswork .presswork file" onClick={props.onOpen} />
              <FileAction icon="pub" title="Import Microsoft Publisher…" blurb="Open a .pub file from Publisher 2002–2019" onClick={props.onImportPub} accent />
              <FileAction icon="save" title="Save" blurb="Download the editable .presswork file" onClick={props.onSave} />
              <FileAction icon="pdf" title="Export as PDF" blurb="Press-ready pages with selectable text" onClick={props.onExportPdf} disabled={busy} />
              <FileAction icon="png" title="Export page as PNG" blurb="The current page as a high-resolution image" onClick={props.onExportPng} disabled={busy} />
              <FileAction icon="letter" title="Page setup" blurb="Page size, orientation, and margins" onClick={props.onPageSetup} />
            </div>
            <div className="file-side">
              <div className="file-side-card">
                <Icon name="pub" size={26} />
                <h3>Your .pub files, opened</h3>
                <p>
                  Publisher's file format is undocumented. Presswork reads the compound document directly: pages, text boxes, pictures, and
                  shape geometry. Master pages and WordArt come through simplified, and the import report says what changed.
                </p>
              </div>
              <button type="button" className="close-doc" onClick={props.onClose}>
                Close publication
              </button>
            </div>
          </div>
        )}
      </div>

      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const { src, w, h } = await readImageFile(file);
            api.addImage(src, { w, h }, { name: file.name.replace(/\.[^.]+$/, "") });
          } catch (err) {
            props.notify(err instanceof Error ? err.message : "That picture could not be added.", "error");
          }
        }}
      />
      <input
        ref={csvInput}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) await mergeCsvFile(file);
        }}
      />
      <input
        ref={fontInput}
        type="file"
        accept=".ttf,.otf,font/ttf,font/otf"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const loaded = await loadLocalFontFile(file);
            setLocalNames(localFontFamilies());
            // Lay the document out again: its frames are painted with the file
            // now, and their fit sizes were measured with the stand-in. Nothing
            // in the document changed, so this is no undo step and the document
            // stays saved.
            api.apply(() => {}, { history: false, dirty: false });
            props.notify(`Loaded ${loaded.family}. It stays in this tab and travels inside the PDF.`);
          } catch (err) {
            props.notify(err instanceof Error ? err.message : "That font file could not be loaded.", "error");
          }
        }}
      />
    </header>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ribbon-group">
      <div className="group-content">{children}</div>
      <div className="group-label">{label}</div>
    </div>
  );
}

function BigButton({
  icon,
  label,
  onClick,
  disabled,
  accent,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  accent?: boolean;
}) {
  return (
    <button type="button" className={`big-btn ${accent ? "accent" : ""}`} onClick={onClick} disabled={disabled}>
      <Icon name={icon} size={22} />
      <span>{label}</span>
    </button>
  );
}

function SmallButton({
  icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button type="button" className={`small-btn ${active ? "active" : ""}`} onClick={onClick} disabled={disabled} title={label}>
      <Icon name={icon} size={15} />
      <span>{label}</span>
    </button>
  );
}

function formatNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function hexColor(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#1e1b16";
}

function ShapeGlyph({ shape }: { shape: ShapeKind }) {
  return <span className={`shape-glyph ${shape}`} aria-hidden="true" />;
}

function FileAction({
  icon,
  title,
  blurb,
  onClick,
  disabled,
  accent,
}: {
  icon: IconName;
  title: string;
  blurb: string;
  onClick: () => void;
  disabled?: boolean;
  accent?: boolean;
}) {
  return (
    <button type="button" className={`file-action ${accent ? "accent" : ""}`} onClick={onClick} disabled={disabled}>
      <span className="file-action-icon">
        <Icon name={icon} size={19} />
      </span>
      <span className="file-action-copy">
        <strong>{title}</strong>
        <span>{blurb}</span>
      </span>
    </button>
  );
}
