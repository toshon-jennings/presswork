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
