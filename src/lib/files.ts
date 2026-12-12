export function readFileAsDataUrl(file: File): Promise<string> {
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

export async function readImageFile(file: File): Promise<{ src: string; w: number; h: number }> {
  if (!file.type.startsWith("image/") && !/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name)) {
    throw new Error("That file isn't an image.");
  }
  const src = await readFileAsDataUrl(file);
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
