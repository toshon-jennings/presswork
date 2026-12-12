/**
 * Little-endian stream reader and the self-describing "block" format used
 * inside Publisher's Contents stream.
 *
 * Portions adapted from PubBridge (MIT, © Korbin Carter), itself a JavaScript
 * port of libmspub from the Document Liberation Project (MPL-2.0).
 */

export class BinReader {
  readonly data: Uint8Array;
  pos = 0;
  private readonly view: DataView;

  constructor(data: Uint8Array) {
    this.data = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get length(): number {
    return this.data.length;
  }
  seek(pos: number): void {
    this.pos = Math.max(0, Math.min(this.length, pos));
  }
  skip(n: number): void {
    this.seek(this.pos + n);
  }
  tell(): number {
    return this.pos;
  }
  atEnd(): boolean {
    return this.pos >= this.length;
  }
  stillReading(limit: number): boolean {
    return this.pos < this.length && this.pos < limit;
  }
  u8(): number {
    if (this.pos >= this.length) return 0;
    return this.data[this.pos++];
  }
  u16(): number {
    if (this.pos + 2 > this.length) {
      this.pos = this.length;
      return 0;
    }
    const value = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return value;
  }
  u32(): number {
    if (this.pos + 4 > this.length) {
      this.pos = this.length;
      return 0;
    }
    const value = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return value;
  }
  i32(): number {
    if (this.pos + 4 > this.length) {
      this.pos = this.length;
      return 0;
    }
    const value = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return value;
  }
  bytes(n: number): Uint8Array {
    const end = Math.min(this.pos + Math.max(0, n), this.length);
    const out = this.data.subarray(this.pos, end);
    this.pos = end;
    return out;
  }
  ascii(n: number): string {
    let out = "";
    for (let i = 0; i < n; i++) {
      out += String.fromCharCode(this.u8());
    }
    return out;
  }
}

/**
 * A record that runs past the end of its stream: the file is damaged, so the
 * reader names the stream instead of returning half-read data.
 */
export class StreamFormatError extends Error {
  constructor(stream: string, detail: string) {
    super(`${stream}: ${detail}`);
    this.name = "StreamFormatError";
  }
}

export function toFixedPoint(value: number): number {
  const fractional = (value & 0xffff) / 65536;
  const integral = value >> 16;
  return integral + fractional;
}

export const BlockType = {
  TRAILER_DIRECTORY: 0x90,
  GENERAL_CONTAINER: 0x88,
  STRING_CONTAINER: 0xc0,
  DUMMY: 0x78,
  SHAPE_SEQNUM: 0x70,
} as const;

export interface BlockInfo {
  start: number;
  id: number;
  type: number;
  dataOffset: number;
  dataLength: number;
  data: number;
  stringData: Uint8Array | null;
}

function dataLengthForType(type: number): number {
  switch (type) {
    case 0x78:
    case 0x05:
    case 0x08:
    case 0x0a:
      return 0;
    case 0x10:
    case 0x12:
    case 0x18:
    case 0x1a:
    case 0x07:
      return 2;
    case 0x20:
    case 0x22:
    case 0x58:
    case 0x68:
    case 0x70:
    case 0xb8:
      return 4;
    case 0x28:
      return 8;
    case 0x38:
      return 16;
    case 0x48:
      return 24;
    case 0xc0:
    case 0x80:
    case 0x82:
    case 0x88:
    case 0x8a:
    case 0x90:
    case 0x98:
    case 0xa0:
      return -1;
    default:
      return 0;
  }
}

export function parseBlock(r: BinReader, skipHierarchicalData = false): BlockInfo {
  const start = r.tell();
  const info: BlockInfo = {
    start,
    id: r.u8(),
    type: r.u8(),
    dataOffset: r.tell(),
    dataLength: 0,
    data: 0,
    stringData: null,
  };
  const len = dataLengthForType(info.type);
  if (len < 0) {
    info.dataLength = r.u32();
    if (info.type === BlockType.STRING_CONTAINER) {
      info.stringData = r.bytes(Math.max(0, info.dataLength - 4));
    } else if (skipHierarchicalData) {
      r.seek(info.dataOffset + info.dataLength);
    }
  } else {
    info.dataLength = len;
    if (len === 2) info.data = r.u16();
    else if (len === 4) info.data = r.u32();
    else if (len === 8 || len === 16 || len === 24) r.seek(info.dataOffset + len);
  }
  return info;
}

export function skipBlock(r: BinReader, info: BlockInfo): void {
  r.seek(info.dataOffset + info.dataLength);
}
