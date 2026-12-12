/**
 * Import worker: reads a Publisher file off the main thread, so a large or
 * damaged file cannot freeze the editor tab. It reports progress as it builds
 * each page and answers with either the document or one readable sentence.
 */
import { CfbError } from "../cfb";
import { importPub, PubImportError, type PubImportProgress } from "./index";
import { StreamFormatError } from "./binary";

interface StartMessage {
  bytes: ArrayBuffer;
  fileName: string;
}

type Reply =
  | { type: "progress"; progress: PubImportProgress }
  | { type: "done"; result: ReturnType<typeof importPub> }
  | { type: "error"; message: string };

/**
 * The readers name the stream they could not read. Keep that sentence and drop
 * the class name and stack a minified build would otherwise show the user.
 */
function errorSentence(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const text = raw.split("\n")[0].trim();
  if (error instanceof PubImportError) {
    return text || "This Publisher file cannot be opened.";
  }
  if (error instanceof StreamFormatError || error instanceof CfbError) {
    return `This Publisher file is damaged. ${text}`;
  }
  const plain = text.replace(/^[A-Za-z_$][\w$]{0,40}:\s+/, "").replace(/\.$/, "");
  return `The file could not be read: ${plain || "the importer stopped without a message"}.`;
}

self.onmessage = (event: MessageEvent<StartMessage>) => {
  const { bytes, fileName } = event.data;
  try {
    const result = importPub(new Uint8Array(bytes), fileName, {
      // No HTML parser in a worker: the page adds the fit notes and fonts.
      measureText: false,
      onProgress: (progress) => {
        const reply: Reply = { type: "progress", progress };
        self.postMessage(reply);
      },
    });
    const reply: Reply = { type: "done", result };
    self.postMessage(reply);
  } catch (error) {
    const reply: Reply = { type: "error", message: errorSentence(error) };
    self.postMessage(reply);
  }
};
