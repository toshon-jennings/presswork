import { describe, expect, test } from "bun:test";
import {
  MAX_DOCUMENT_BYTES,
  MAX_IMAGE_BYTES,
  checkDocumentSize,
  checkImageSize,
  formatFileSize,
  readImageFile,
} from "../../src/lib/files";

describe("file size limits", () => {
  test("accepts documents up to 50 MB and rejects larger ones with the limit", () => {
    expect(() => checkDocumentSize(MAX_DOCUMENT_BYTES, "book.pub")).not.toThrow();
    expect(() => checkDocumentSize(MAX_DOCUMENT_BYTES + 1, "book.pub")).toThrow(/book\.pub is too large/);
    expect(() => checkDocumentSize(MAX_DOCUMENT_BYTES + 1, "book.pub")).toThrow(/50 MB/);
    expect(() => checkDocumentSize(MAX_DOCUMENT_BYTES + 1, "book.pub")).toThrow(/50\.0 MB/);
  });

  test("accepts pictures up to 10 MB and rejects larger ones with the limit", () => {
    expect(() => checkImageSize(MAX_IMAGE_BYTES)).not.toThrow();
    expect(() => checkImageSize(MAX_IMAGE_BYTES + 1)).toThrow(/too large/);
    expect(() => checkImageSize(MAX_IMAGE_BYTES + 1)).toThrow(/10 MB/);
  });

  test("readImageFile asks before compressing an oversized picture and stops if declined", async () => {
    const fake = { name: "big.png", type: "image/png", size: MAX_IMAGE_BYTES + 1 } as File;
    const asked: string[] = [];
    await expect(
      readImageFile(fake, {
        confirmCompress: (message) => {
          asked.push(message);
          return false;
        },
      }),
    ).rejects.toThrow(/It was not added/);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("too large");
    expect(asked[0]).toContain("compress");
  });

  test("readImageFile tries to compress when the user agrees", async () => {
    const big = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], "big.png", { type: "image/png" });
    await expect(
      readImageFile(big, { confirmCompress: () => true }),
    ).rejects.toThrow(/cannot compress/);
  });

  test("formats sizes for people", () => {
    expect(formatFileSize(MAX_DOCUMENT_BYTES)).toBe("50 MB");
    expect(formatFileSize(MAX_IMAGE_BYTES)).toBe("10 MB");
    expect(formatFileSize(512 * 1024)).toBe("512 KB");
    expect(formatFileSize(512)).toBe("512 bytes");
  });
});
