import { describe, expect, test } from "bun:test";
import { CfbError, looksLikeCfb, readCfb } from "../../src/format/cfb";
import { Bytes } from "./synthetic";

const SECTOR = 512;
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function header(fatSectors: number, firstDirSector: number): Uint8Array {
  const h = new Bytes().push(SIGNATURE);
  h.zeros(0x18 - 8);
  h.u16(0x3e).u16(3); // minor then major version
  h.u16(0xfffe); // little-endian
  h.u16(9).u16(6); // 512-byte sectors, 64-byte mini sectors
  h.zeros(0x28 - 0x22);
  h.u32(0); // no directory sector count in version 3
  h.u32(fatSectors);
  h.u32(firstDirSector);
  h.u32(0); // transaction signature
  h.u32(4096); // mini stream cutoff
  h.u32(END_OF_CHAIN); // no mini FAT
  h.u32(0);
  h.u32(END_OF_CHAIN); // no DIFAT chain
  h.u32(0);
  h.u32(0); // first FAT sector listed in the header
  while (h.length < SECTOR) h.u32(FREE_SECT);
  return h.bytes();
}

function dirEntry(
  dir: Bytes,
  index: number,
  name: string,
  type: number,
  fields: { left?: number; right?: number; child?: number; start?: number; size?: number },
): void {
  const at = index * 128;
  const codes = new Bytes().utf16(name).bytes();
  for (let i = 0; i < codes.length; i++) dir.setU8(at + i, codes[i]);
  dir.setU16(at + 64, (name.length + 1) * 2);
  dir.setU8(at + 66, type);
  dir.setU8(at + 67, 1);
  dir.setU32(at + 68, fields.left ?? FREE_SECT);
  dir.setU32(at + 72, fields.right ?? FREE_SECT);
  dir.setU32(at + 76, fields.child ?? FREE_SECT);
  dir.setU32(at + 116, fields.start ?? END_OF_CHAIN);
  dir.setU32(at + 120, fields.size ?? 0);
}

/** One FAT sector, one directory sector, then the stream in 512-byte sectors. */
function buildCfb(payload: Uint8Array): Uint8Array {
  const dataSectors = Math.ceil(payload.length / SECTOR);
  const file = new Bytes().push(header(1, 1));

  const fat = new Bytes().u32(FATSECT).u32(END_OF_CHAIN);
  for (let sector = 2; sector < 2 + dataSectors; sector++) {
    fat.u32(sector === 1 + dataSectors ? END_OF_CHAIN : sector + 1);
  }
  while (fat.length < SECTOR) fat.u32(FREE_SECT);
  file.push(fat.bytes());

  const dir = new Bytes().zeros(4 * 128);
  dirEntry(dir, 0, "Root Entry", 5, { child: 1, start: END_OF_CHAIN, size: 0 });
  dirEntry(dir, 1, "Quill", 1, { child: 2 });
  dirEntry(dir, 2, "QuillSub", 1, { child: 3 });
  dirEntry(dir, 3, "CONTENTS", 2, { start: 2, size: payload.length });
  while (dir.length < SECTOR) dir.zeros(SECTOR - dir.length);
  file.push(dir.bytes());

  file.push(payload);
  // The header is not a sector: FAT, directory and data follow it.
  while (file.length < SECTOR * 3 + dataSectors * SECTOR) file.zeros(1);
  return file.bytes();
}

function payloadOf(size: number): Uint8Array {
  return new Bytes().ascii("PW").zeros(size - 2).bytes();
}

describe("compound file reader", () => {
  test("finds a stream by path and by bare name, in any case", () => {
    const payload = payloadOf(4200);
    const cfb = readCfb(buildCfb(payload));
    expect(cfb.warnings).toEqual([]);
    expect(cfb.get("Quill/QuillSub/CONTENTS")).toEqual(payload);
    expect(cfb.get("contents")).toEqual(payload);
    expect(cfb.has("CONTENTS")).toBe(true);
    expect(cfb.get("Missing")).toBeNull();
    expect(cfb.streams.map((s) => s.path)).toContain("Quill/QuillSub/CONTENTS");
  });

  test("recognises the signature", () => {
    const bytes = buildCfb(payloadOf(4200));
    expect(looksLikeCfb(bytes)).toBe(true);
    expect(looksLikeCfb(new Uint8Array([0xd0, 0xcf, 0x11]))).toBe(false);
  });

  test("a wrong signature is named", () => {
    const bytes = buildCfb(payloadOf(4200));
    bytes[0] = 0;
    expect(() => readCfb(bytes)).toThrow(CfbError);
    expect(() => readCfb(bytes)).toThrow(/OLE2/);
  });

  test("a file cut before its directory is named", () => {
    const bytes = buildCfb(payloadOf(4200)).subarray(0, SECTOR * 2);
    expect(() => readCfb(bytes)).toThrow(/root storage/);
  });

  test("a stream cut short is emptied and named, without hanging", () => {
    const bytes = buildCfb(payloadOf(4200)).subarray(0, SECTOR * 3);
    const cfb = readCfb(bytes);
    expect(cfb.warnings).toHaveLength(1);
    expect(cfb.warnings[0]).toContain("Quill/QuillSub/CONTENTS");
    expect(cfb.warnings[0]).toContain("truncated");
    expect(cfb.get("CONTENTS")).toHaveLength(0);
  });
});
