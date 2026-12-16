export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Compressed pictures stop here so their data URL fits the draft storage quota. */
export const MAX_DRAFT_IMAGE_BYTES = 2 * 1024 * 1024;

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

/** Refuse a document before it is read into memory or parsed. */
export function checkDocumentSize(size: number, name = "That file"): void {
  if (size > MAX_DOCUMENT_BYTES) {
    throw new Error(
      `${name} is too large to open (${formatFileSize(size)}). The limit is ${formatFileSize(MAX_DOCUMENT_BYTES)}.`,
    );
  }
}

/** Refuse a picture before it is read as a data URL and embedded. */
export function checkImageSize(size: number): void {
  if (size > MAX_IMAGE_BYTES) {
    throw new Error(
      `That picture is too large (${formatFileSize(size)}). The limit is ${formatFileSize(MAX_IMAGE_BYTES)}.`,
    );
  }
}

const COMPRESS_SCALES = [1, 0.75, 0.5, 0.35, 0.25, 0.15];
const COMPRESS_QUALITIES = [0.9, 0.8, 0.7, 0.55, 0.4];

function dataUrlBytes(src: string): number {
  const comma = src.indexOf(",");
  if (comma < 0) return src.length;
  const payload = src.length - comma - 1;
  const padding = src.endsWith("==") ? 2 : src.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((payload * 3) / 4) - padding);
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That picture could not be read."));
    img.src = url;
  });
}

/**
 * Shrink a picture in the browser until it fits the embedding limit. WebP is
 * tried first so transparency is kept; JPEG is the fallback with a white
 * background.
 */
export async function compressImageFile(file: File): Promise<{ src: string; w: number; h: number }> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("This browser cannot compress pictures. Choose a smaller picture.");
  }
  // Read as a data URL, not a blob: URL, so the CSP img-src allows the load.
  const img = await loadImageElement(await readFileAsDataUrl(file));
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot compress pictures. Choose a smaller picture.");
  const sourceW = img.naturalWidth || img.width;
  const sourceH = img.naturalHeight || img.height;
  if (!sourceW || !sourceH) throw new Error("That picture could not be read.");
  for (const scale of COMPRESS_SCALES) {
    const w = Math.max(1, Math.round(sourceW * scale));
    const h = Math.max(1, Math.round(sourceH * scale));
    canvas.width = w;
    canvas.height = h;
    for (const type of ["image/webp", "image/jpeg"]) {
      ctx.clearRect(0, 0, w, h);
      if (type === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);
      for (const quality of COMPRESS_QUALITIES) {
        const dataUrl = canvas.toDataURL(type, quality);
        if (!dataUrl.startsWith(`data:${type};`)) continue;
        const src = safeImageSrc(dataUrl);
        if (!src) continue;
        if (dataUrlBytes(src) <= MAX_DRAFT_IMAGE_BYTES) return { src, w, h };
      }
    }
  }
  throw new Error("That picture is still too large after compression. Choose a smaller picture.");
}

export interface ReadImageOptions {
  /** Ask the user before compressing a picture over the limit. */
  confirmCompress?: (message: string) => boolean;
}

function defaultConfirmCompress(message: string): boolean {
  if (typeof window === "undefined" || typeof window.confirm !== "function") return false;
  return window.confirm(message);
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

export function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 300, h: img.naturalHeight || 200 });
    img.onerror = () => resolve({ w: 300, h: 200 });
    img.src = src;
  });
}

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};

/**
 * Only inline, base64 image data is accepted as a picture source. External
 * URLs, blob URLs and other schemes are refused, so opening a document cannot
 * make the browser fetch remote content or load active content.
 */
export function safeImageSrc(src: unknown): string | null {
  if (typeof src !== "string") return null;
  const value = src.trim();
  if (!value) return null;
  return /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9.+-]+=[a-z0-9.+-]+)*;base64,[a-z0-9+/=]+$/i.test(value)
    ? value
    : null;
}

export async function readImageFile(
  file: File,
  options: ReadImageOptions = {},
): Promise<{ src: string; w: number; h: number }> {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() ?? "";
  const mime = file.type.startsWith("image/") ? file.type : IMAGE_MIME_BY_EXTENSION[extension];
  if (!mime) {
    throw new Error("That file isn't an image.");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const size = formatFileSize(file.size);
    const limit = formatFileSize(MAX_IMAGE_BYTES);
    const confirm = options.confirmCompress ?? defaultConfirmCompress;
    const message = `That picture is too large (${size}). The limit is ${limit}. Do you want Presswork to compress it?`;
    if (!confirm(message)) {
      throw new Error(`That picture is too large (${size}). The limit is ${limit}. It was not added.`);
    }
    return compressImageFile(file);
  }
  const typed = file.type === mime ? file : new Blob([await file.arrayBuffer()], { type: mime });
  const raw = await readFileAsDataUrl(typed);
  const src = safeImageSrc(raw);
  if (!src) throw new Error("That picture could not be added.");
  const size = await imageSize(src);
  return { src, ...size };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function safeFilename(title: string, extension: string): string {
  const base =
    title
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 80) || "publication";
  return `${base}.${extension}`;
}

/** The slice of the File System Access API this app writes through. */
interface WritableFile {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
}

export interface SaveHandle {
  name: string;
  createWritable(): Promise<WritableFile>;
}

type PickerWindow = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<SaveHandle>;
};

/**
 * Chrome and Edge can write back to the file the user chose, so a second save
 * replaces that file. Other browsers have no picker and keep downloading.
 */
export function canSaveInPlace(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as PickerWindow).showSaveFilePicker === "function";
}

/** Asks where to write. A cancelled picker is `null`, not an error. */
export async function chooseSaveFile(suggestedName: string): Promise<SaveHandle | null> {
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (!picker) return null;
  try {
    return await picker.call(window, {
      suggestedName,
      types: [
        { description: "Presswork publication", accept: { "application/json": [".presswork"] } },
      ],
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

export async function saveToHandle(handle: SaveHandle, blob: Blob): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

/** What a save did, so the caller can word the message or stay quiet. */
export type SaveOutcome =
  | { kind: "saved"; name: string }
  | { kind: "cancelled" }
  | { kind: "downloaded"; name: string };

export interface SaverOptions {
  /** Where a save goes when the browser has no file picker. */
  download?: (blob: Blob, name: string) => void;
}

export interface DocumentSaver {
  /** The file this document is bound to, once the user has chosen one. */
  readonly name: string | null;
  /** Forget the file, so the next save asks where to write. */
  reset(): void;
  save(blob: Blob, name: string): Promise<SaveOutcome>;
}

/**
 * Save in place: the first save asks where to write, and every save after it
 * writes that same file without asking. A cancelled picker writes nothing, and
 * a browser with no picker downloads instead. A failed write drops the file, so
 * the next save asks again rather than failing the same way every time.
 */
export function createSaver(options: SaverOptions = {}): DocumentSaver {
  const download = options.download ?? downloadBlob;
  let handle: SaveHandle | null = null;

  const save = async (blob: Blob, name: string): Promise<SaveOutcome> => {
    if (!canSaveInPlace()) {
      download(blob, name);
      return { kind: "downloaded", name };
    }
    try {
      if (!handle) handle = await chooseSaveFile(name);
      // The user closed the picker: nothing is written and nothing is said.
      if (!handle) return { kind: "cancelled" };
      const target = handle;
      await saveToHandle(target, blob);
      return { kind: "saved", name: target.name };
    } catch (error) {
      handle = null;
      throw error;
    }
  };

  return {
    get name() {
      return handle?.name ?? null;
    },
    reset() {
      handle = null;
    },
    save,
  };
}

export function readTextFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsText(file);
  });
}
