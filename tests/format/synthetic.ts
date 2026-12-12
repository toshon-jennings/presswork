/**
 * Synthetic bytes for the importer tests: a tiny byte writer and the few
 * Publisher block shapes the readers expect. No fixture files are needed, so
 * the suite runs anywhere.
 */

export class Bytes {
  private out: number[] = [];

  get length(): number {
    return this.out.length;
  }

  u8(value: number): this {
    this.out.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    this.out.push(value & 0xff, (value >>> 8) & 0xff);
    return this;
  }

  u32(value: number): this {
    this.out.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
    return this;
  }

  ascii(text: string): this {
    for (const char of text) this.out.push(char.charCodeAt(0) & 0xff);
    return this;
  }

  utf16(text: string): this {
    for (let i = 0; i < text.length; i++) this.u16(text.charCodeAt(i));
    return this;
  }

  zeros(count: number): this {
    for (let i = 0; i < count; i++) this.out.push(0);
    return this;
  }

  push(part: Uint8Array | number[]): this {
    for (const byte of part) this.out.push(byte);
    return this;
  }

  setU8(at: number, value: number): this {
    this.out[at] = value & 0xff;
    return this;
  }

  setU16(at: number, value: number): this {
    this.out[at] = value & 0xff;
    this.out[at + 1] = (value >>> 8) & 0xff;
    return this;
  }

  setU32(at: number, value: number): this {
    this.out[at] = value & 0xff;
    this.out[at + 1] = (value >>> 8) & 0xff;
    this.out[at + 2] = (value >>> 16) & 0xff;
    this.out[at + 3] = (value >>> 24) & 0xff;
    return this;
  }

  bytes(): Uint8Array {
    return new Uint8Array(this.out);
  }
}

export function concat(parts: (Uint8Array | number[])[]): Uint8Array {
  const out = new Bytes();
  for (const part of parts) out.push(part);
  return out.bytes();
}

/** A block with a 4-byte little-endian value (block type 0x20). */
export function prop(id: number, value: number): Uint8Array {
  return new Bytes().u8(id).u8(0x20).u32(value).bytes();
}

/** A block with a 2-byte little-endian value (block type 0x10). */
export function prop16(id: number, value: number): Uint8Array {
  return new Bytes().u8(id).u8(0x10).u16(value).bytes();
}

/** A block with no data at all (block type 0x78). */
export function flag(id: number): Uint8Array {
  return new Bytes().u8(id).u8(0x78).bytes();
}

/** A shape sequence number block (block type 0x70). */
export function seqBlock(id: number, value: number): Uint8Array {
  return new Bytes().u8(id).u8(0x70).u32(value).bytes();
}

/** Any block whose length field counts itself plus the body. */
export function sizedBlock(id: number, type: number, body: Uint8Array): Uint8Array {
  return new Bytes().u8(id).u8(type).u32(4 + body.length).push(body).bytes();
}

/** A general container, the shape of most Publisher records. */
export function container(id: number, body: Uint8Array): Uint8Array {
  return sizedBlock(id, 0x88, body);
}

/** A stream record: the length prefix followed by the body. */
export function record(body: Uint8Array): Uint8Array {
  return new Bytes().u32(4 + body.length).push(body).bytes();
}

/** One Contents chunk: its type, the parent it hangs from, and its body. */
export type ContentsChunk = { type: number; parent: number; body: Uint8Array };

/** A Contents stream: header, chunk records, then the chunk directory trailer. */
export function contentsStream(chunks: ContentsChunk[]): Uint8Array {
  const HEADER = 0x40;
  const area = new Bytes();
  const offsets: number[] = [];
  for (const chunk of chunks) {
    offsets.push(HEADER + area.length);
    area.push(record(chunk.body));
  }
  const directory = new Bytes();
  chunks.forEach((chunk, i) => {
    directory.push(
      container(0x00, concat([prop16(0x02, chunk.type), prop(0x04, offsets[i]), prop(0x05, chunk.parent)])),
    );
  });

  // The trailer starts with its own length, then the directory block.
  const trailerOffset = HEADER + area.length;
  const trailerLength = 6 + directory.length;
  const body = new Bytes().push(new Uint8Array(HEADER)).push(area.bytes());
  body.setU32(0x1a, trailerOffset);
  body.u32(trailerLength).push(sizedBlock(0x00, 0x90, directory.bytes()));
  return body.bytes();
}

const SECTOR = 512;
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function cfbHeader(firstDirSector: number): Uint8Array {
  const h = new Bytes().push(SIGNATURE);
  h.zeros(0x18 - 8);
  h.u16(0x3e).u16(3); // minor then major version
  h.u16(0xfffe); // little-endian
  h.u16(9).u16(6); // 512-byte sectors, 64-byte mini sectors
  h.zeros(0x28 - 0x22);
  h.u32(0); // no directory sector count in version 3
  h.u32(1); // one FAT sector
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

function cfbDirEntry(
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

/**
 * A version-3 compound file with one FAT sector, one directory sector and one
 * stream, either at the root or under Quill/QuillSub. Cut the result to make
 * the stream short of the sectors it claims.
 */
export function compoundFile(payload: Uint8Array, name = "CONTENTS", nested = true): Uint8Array {
  const dataSectors = Math.ceil(payload.length / SECTOR);
  const file = new Bytes().push(cfbHeader(1));

  const fat = new Bytes().u32(FATSECT).u32(END_OF_CHAIN);
  for (let sector = 2; sector < 2 + dataSectors; sector++) {
    fat.u32(sector === 1 + dataSectors ? END_OF_CHAIN : sector + 1);
  }
  while (fat.length < SECTOR) fat.u32(FREE_SECT);
  file.push(fat.bytes());

  const dir = new Bytes().zeros(4 * 128);
  if (nested) {
    cfbDirEntry(dir, 0, "Root Entry", 5, { child: 1, start: END_OF_CHAIN, size: 0 });
    cfbDirEntry(dir, 1, "Quill", 1, { child: 2 });
    cfbDirEntry(dir, 2, "QuillSub", 1, { child: 3 });
    cfbDirEntry(dir, 3, name, 2, { start: 2, size: payload.length });
  } else {
    cfbDirEntry(dir, 0, "Root Entry", 5, { child: 1, start: END_OF_CHAIN, size: 0 });
    cfbDirEntry(dir, 1, name, 2, { start: 2, size: payload.length });
  }
  while (dir.length < SECTOR) dir.zeros(SECTOR - dir.length);
  file.push(dir.bytes());

  file.push(payload);
  // The header is not a sector: FAT, directory and data follow it.
  while (file.length < SECTOR * 3 + dataSectors * SECTOR) file.zeros(1);
  return file.bytes();
}
