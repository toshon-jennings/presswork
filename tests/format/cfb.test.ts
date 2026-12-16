import { describe, expect, test } from "bun:test";
import { CfbError, looksLikeCfb, readCfb } from "../../src/format/cfb";
import { Bytes, compoundFile } from "./synthetic";

const SECTOR = 512;

function payloadOf(size: number): Uint8Array {
  return new Bytes().ascii("PW").zeros(size - 2).bytes();
}

describe("compound file reader", () => {
  test("finds a stream by path and by bare name, in any case", () => {
    const payload = payloadOf(4200);
    const cfb = readCfb(compoundFile(payload));
    expect(cfb.warnings).toEqual([]);
    expect(cfb.get("Quill/QuillSub/CONTENTS")).toEqual(payload);
    expect(cfb.get("contents")).toEqual(payload);
    expect(cfb.has("CONTENTS")).toBe(true);
    expect(cfb.get("Missing")).toBeNull();
    expect(cfb.streams.map((s) => s.path)).toContain("Quill/QuillSub/CONTENTS");
  });

  test("recognises the signature", () => {
    const bytes = compoundFile(payloadOf(4200));
    expect(looksLikeCfb(bytes)).toBe(true);
    expect(looksLikeCfb(new Uint8Array([0xd0, 0xcf, 0x11]))).toBe(false);
  });

  test("a wrong signature is named", () => {
    const bytes = compoundFile(payloadOf(4200));
    bytes[0] = 0;
    expect(() => readCfb(bytes)).toThrow(CfbError);
    expect(() => readCfb(bytes)).toThrow(/OLE2/);
  });

  test("a file cut before its directory is named", () => {
    const bytes = compoundFile(payloadOf(4200)).subarray(0, SECTOR * 2);
    expect(() => readCfb(bytes)).toThrow(/root storage/);
  });

  test("a stream cut short is emptied and named, without hanging", () => {
    const bytes = compoundFile(payloadOf(4200)).subarray(0, SECTOR * 3);
    const cfb = readCfb(bytes);
    expect(cfb.warnings).toHaveLength(1);
    expect(cfb.warnings[0]).toContain("Quill/QuillSub/CONTENTS");
    expect(cfb.warnings[0]).toContain("truncated");
    expect(cfb.get("CONTENTS")).toHaveLength(0);
  });

  test("rejects unsafe mini sector sizes and cutoffs", () => {
    const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    for (const shift of [0, 10, 31]) {
      const bytes = compoundFile(payloadOf(4200));
      viewOf(bytes).setUint16(0x20, shift, true);
      expect(() => readCfb(bytes)).toThrow(/mini sector size/i);
    }

    const bytes = compoundFile(payloadOf(4200));
    viewOf(bytes).setUint32(0x38, 2 << 20, true);
    expect(() => readCfb(bytes)).toThrow(/mini stream cutoff/i);
  });

  test("a huge declared stream size is refused before allocation", () => {
    const bytes = compoundFile(payloadOf(4200), "CONTENTS", false);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Root entry (128 bytes), then the CONTENTS entry's size field at +120.
    view.setUint32(SECTOR * 2 + 128 + 120, 0xffffffff, true);

    const cfb = readCfb(bytes);
    expect(cfb.warnings).toHaveLength(1);
    expect(cfb.warnings[0]).toContain("truncated");
    expect(cfb.get("CONTENTS")).toHaveLength(0);
  });

  test("a cyclic sector chain stops at the sectors it has and is refused", () => {
    const bytes = compoundFile(payloadOf(4200), "CONTENTS", false);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // The FAT starts at offset 512; FAT entry 2 points back to sector 2.
    view.setUint32(SECTOR + 2 * 4, 2, true);

    const cfb = readCfb(bytes);
    expect(cfb.warnings).toHaveLength(1);
    expect(cfb.warnings[0]).toContain("truncated");
    expect(cfb.warnings[0]).toContain("chain holds 1");
    expect(cfb.get("CONTENTS")).toHaveLength(0);
  });

  test("a mini stream cutoff larger than the stream is checked before allocation", () => {
    const bytes = compoundFile(payloadOf(4200), "CONTENTS", false);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(0x38, 65536, true);

    const cfb = readCfb(bytes);
    expect(cfb.warnings).toHaveLength(1);
    expect(cfb.warnings[0]).toContain("truncated");
    expect(cfb.warnings[0]).toContain("mini stream holds 0 of 4200 bytes");
    expect(cfb.get("CONTENTS")).toHaveLength(0);
  });
});
