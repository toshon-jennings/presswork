/**
 * Parser for Escher/EscherStm (OfficeArt shape records) and
 * Escher/EscherDelayStm (embedded picture bytes).
 *
 * Portions adapted from PubBridge (MIT, © Korbin Carter), itself a port of
 * libmspub (MPL-2.0) by the Document Liberation Project.
 */

import { inflateZlib, isZlibAt } from "../pictures/zlib";
import { BinReader, StreamFormatError, toFixedPoint } from "./binary";

const T = {
  DGG_CONTAINER: 0xf000,
  B_STORE_CONTAINER: 0xf001,
  DG_CONTAINER: 0xf002,
  SPGR_CONTAINER: 0xf003,
  SP_CONTAINER: 0xf004,
  FSPGR: 0xf009,
  FSP: 0xf00a,
  FOPT: 0xf00b,
  CHILD_ANCHOR: 0xf00f,
  CLIENT_ANCHOR: 0xf010,
  CLIENT_DATA: 0xf011,
  TERTIARY_FOPT: 0xf122,
  BLIP_EMF: 0xf01a,
  BLIP_WMF: 0xf01b,
  BLIP_PICT: 0xf01c,
  BLIP_JPEG: 0xf01d,
  BLIP_PNG: 0xf01e,
  BLIP_DIB: 0xf01f,
  BLIP_TIFF: 0xf029,
  BLIP_JPEG_CMYK: 0xf02a,
} as const;

const F = {
  ROTATION: 0x0004,
  CROP_TOP: 0x0100,
  CROP_BOTTOM: 0x0101,
  CROP_LEFT: 0x0102,
  CROP_RIGHT: 0x0103,
  TEXT_LEFT: 0x0081,
  TEXT_TOP: 0x0082,
  TEXT_RIGHT: 0x0083,
  TEXT_BOTTOM: 0x0084,
  NUM_COLUMNS: 0x008c,
  COLUMN_SPACING: 0x008d,
  PXID: 0x4104,
  BG_PXID: 0x4186,
  GEO_RIGHT: 0x0142,
  GEO_BOTTOM: 0x0143,
  ADJUST_1: 0x0147,
  ADJUST_2: 0x0148,
  ADJUST_3: 0x0149,
  GEOM_BOOL_PROPS: 0x017f,
  FILL_BOOL_PROPS: 0x01bf,
  FILL_TYPE: 0x0180,
  FILL_COLOR: 0x0181,
  FILL_OPACITY: 0x0182,
  FILL_BACK_COLOR: 0x0183,
  FILL_ANGLE: 0x018b,
  LINE_COLOR: 0x01c0,
  LINE_WIDTH: 0x01cb,
  LINE_BOOL_PROPS: 0x01ff,
  SHADOW_TYPE: 0x0200,
  SHADOW_COLOR: 0x0201,
  SHADOW_OPACITY: 0x0204,
  SHADOW_OFFSET_X: 0x0205,
  SHADOW_OFFSET_Y: 0x0206,
  SHADOW_BOOL_PROPS: 0x023f,
  WRAP_TIGHT: 0x0383,
  WRAP_LEFT: 0x0384,
  WRAP_TOP: 0x0385,
  WRAP_RIGHT: 0x0386,
  WRAP_BOTTOM: 0x0387,
  XS: 0x2001,
  YS: 0x2002,
  XE: 0x2003,
  YE: 0x2004,
  SHAPE_ID: 0x6801,
} as const;

const FLAG_USE_FILL = 1 << 20;
const FLAG_FILLED = 1 << 4;
const FLAG_USE_LINE = 1 << 19;
const FLAG_LINE = 1 << 3;
const FLAG_USE_SHADOW = 1 << 1;
const FLAG_USE_FSHADOW = 1 << 17;
const SF_GROUP = 1 << 0;
const SF_FLIP_H = 1 << 6;
const SF_FLIP_V = 1 << 7;
const MAX_GROUP_DEPTH = 80;

interface Record {
  initial: number;
  type: number;
  contentsLength: number;
  contentsOffset: number;
}

export interface EscherFill {
  kind: "solid" | "gradient" | "image" | "pattern";
  colorRef?: number;
  opacity?: number;
  gradientType?: number;
  angle?: number;
  stops?: { colorRef: number; position: number }[];
  imgIndex?: number;
  color2Ref?: number;
}

export interface EscherShadow {
  colorRef: number;
  opacity: number;
  offsetXEmu: number;
  offsetYEmu: number;
}

export interface EscherShape {
  seqNum: number;
  shapeType: number;
  isGroupLeader: boolean;
  flipH: boolean;
  flipV: boolean;
  coordsEmu: { xs: number; ys: number; xe: number; ye: number } | null;
  imgIndex: number | null;
  fill: EscherFill | null;
  line: { colorRef: number; widthEmu: number } | null;
  rotation: number;
  marginsEmu: { left: number; top: number; right: number; bottom: number } | null;
  numColumns: number | null;
  columnSpacingEmu: number | null;
  shadow: EscherShadow | null;
  crop: { top: number; bottom: number; left: number; right: number } | null;
  /** Wrap distances in EMU; null when the file stores none. */
  wrapDistancesEmu: { left: number; top: number; right: number; bottom: number } | null;
  /** True when the tight/through outline flag (0x383) is present. */
  wrapTight: boolean;
}

export interface EscherElement {
  isGroup: boolean;
  seqNum: number | null;
  children: EscherElement[];
  order: number;
}

export interface EscherImage {
  type: "png" | "jpeg" | "bmp" | "wmf" | "emf" | "tiff" | "pict" | "unknown";
  data: Uint8Array | null;
}

export interface EscherTableArtwork {
  /** Sequence number of the table this fill or edge belongs to. */
  tableId: number;
  /** 0 = cell fill, 1 = horizontal rule, 2 = vertical rule. */
  kind: number;
  cellIndex: number | null;
  row: number | null;
  col: number | null;
  endRow: number | null;
  endCol: number | null;
  fill: EscherFill | null;
  fillEnabled: boolean;
  lineWidthEmu: number | null;
}

export interface EscherResult {
  shapes: Map<number, EscherShape>;
  topLevel: EscherElement[];
  delayIndices: number[];
  tableArtwork?: EscherTableArtwork[];
}

/** A record that claims more bytes than the stream holds means the file is cut. */
function assertRecordFits(length: number, record: Record, what: string): void {
  if (record.contentsOffset + record.contentsLength > length) {
    throw new StreamFormatError(
      "Escher/EscherStm",
      `the ${what} record at 0x${record.contentsOffset.toString(16)} claims ${record.contentsLength} bytes, but the stream ends at 0x${length.toString(16)}.`,
    );
  }
}

function parseRecord(r: BinReader): Record {
  const initial = r.u16();
  const type = r.u16();
  const contentsLength = r.u32();
  const contentsOffset = r.tell();
  return { initial, type, contentsLength, contentsOffset };
}

function tailLength(type: number): number {
  return type === T.DGG_CONTAINER || type === T.DG_CONTAINER ? 4 : 0;
}

function extraHeaderLength(type: number): number {
  return type === T.CLIENT_ANCHOR || type === T.CLIENT_DATA ? 4 : 0;
}

function findContainer(r: BinReader, parent: { contentsOffset: number; contentsLength: number }, types: number[]): Record | null {
  const limit = Math.min(r.length, parent.contentsOffset + parent.contentsLength);
  let guard = 0;
  while (r.stillReading(limit) && r.tell() + 8 <= r.length && guard++ < 50000) {
    const next = parseRecord(r);
    if (types.includes(next.type)) return next;
    const nextOffset = next.contentsOffset + next.contentsLength + tailLength(next.type);
    if (nextOffset <= next.contentsOffset) break;
    r.seek(nextOffset);
  }
  return null;
}

function extractEscherValues(r: BinReader, record: Record): Map<number, number> {
  const values = new Map<number, number>();
  r.seek(record.contentsOffset + extraHeaderLength(record.type));
  const end = Math.min(r.length, record.contentsOffset + record.contentsLength);
  while (r.stillReading(end)) {
    const id = r.u16();
    const value = r.u32();
    values.set(id, value);
  }
  return values;
}

function extractFOPTValues(r: BinReader, record: Record): { scalar: Map<number, number>; complex: Map<number, Uint8Array> } {
  const scalar = new Map<number, number>();
  const complex = new Map<number, Uint8Array>();
  r.seek(record.contentsOffset);
  const numValues = record.initial >> 4;
  const complexIds: number[] = [];
  const end = Math.min(r.length, record.contentsOffset + record.contentsLength);
  for (let i = 0; i < numValues && r.stillReading(end); i++) {
    const id = r.u16();
    const value = r.u32();
    scalar.set(id, value);
    if (id & 0x8000) complexIds.push(id);
  }
  for (const id of complexIds) {
    if (!r.stillReading(end)) break;
    const length = scalar.get(id) ?? 0;
    if (!length) continue;
    const numEntries = r.u16();
    r.skip(2);
    let entryLength = r.u16();
    if (entryLength === 0xfff0) entryLength = 4;
    r.skip(-6);
    const total = Math.min(entryLength * numEntries + 6, end - r.tell());
    complex.set(id, r.bytes(total));
  }
  return { scalar, complex };
}

export function parseEscherStm(bytes: Uint8Array): EscherResult {
  const r = new BinReader(bytes);
  const fakeRoot = { contentsOffset: 0, contentsLength: bytes.length };
  const delayIndices: number[] = [];
  const shapes = new Map<number, EscherShape>();
  const topLevel: EscherElement[] = [];
  const tableArtwork: EscherTableArtwork[] = [];
  let order = 0;

  const dgg = findContainer(r, fakeRoot, [T.DGG_CONTAINER]);
  if (dgg) {
    assertRecordFits(bytes.length, dgg, "drawing group");
    // The BStore container lives inside the DGG container, so continue the
    // forward scan from the position findContainer left us at.
    const bsc = findContainer(r, fakeRoot, [T.B_STORE_CONTAINER]);
    if (bsc) {
      assertRecordFits(bytes.length, bsc, "picture store");
      let currentDelayIndex = 1;
      r.seek(bsc.contentsOffset);
      const bscEnd = Math.min(bytes.length, bsc.contentsOffset + bsc.contentsLength);
      let guard = 0;
      while (r.stillReading(bscEnd) && guard++ < 10000) {
        const begin = r.tell();
        if (begin + 44 > bytes.length) break;
        r.seek(begin + 10);
        const hasImage = !(r.u32() === 0 && r.u32() === 0 && r.u32() === 0 && r.u32() === 0);
        delayIndices.push(hasImage ? currentDelayIndex++ : -1);
        r.seek(begin + 44);
      }
    }
    r.seek(dgg.contentsOffset + dgg.contentsLength + tailLength(T.DGG_CONTAINER));
  }

  const parseEscherShape = (
    sp: Record,
    parentCoordSystem: { xs: number; ys: number; xe: number; ye: number },
    parentGroupAbsolute: { xs: number; ys: number; xe: number; ye: number },
  ): EscherShape | null => {
    let coordSystemDefined = false;
    let shapeType = 1;
    let shapeFlags = 0;
    let isGroupLeader = false;
    const preFspgrCoordSystem = { ...parentCoordSystem };

    r.seek(sp.contentsOffset);
    const fspgr = findContainer(r, sp, [T.FSPGR]);
    if (fspgr) {
      r.seek(fspgr.contentsOffset);
      parentCoordSystem.xs = r.i32();
      parentCoordSystem.ys = r.i32();
      parentCoordSystem.xe = r.i32();
      parentCoordSystem.ye = r.i32();
      coordSystemDefined = true;
    }

    r.seek(sp.contentsOffset);
    const fsp = findContainer(r, sp, [T.FSP]);
    if (fsp) {
      shapeType = fsp.initial >> 4;
      r.seek(fsp.contentsOffset + 4);
      shapeFlags = r.u32();
      isGroupLeader = !!(shapeFlags & SF_GROUP);
    }

    r.seek(sp.contentsOffset);
    const cData = findContainer(r, sp, [T.CLIENT_DATA]);
    const dataValues = cData ? extractEscherValues(r, cData) : new Map<number, number>();
    const seqNum = dataValues.get(F.SHAPE_ID);
    r.seek(sp.contentsOffset);
    const anchorRecord = findContainer(r, sp, [T.CLIENT_ANCHOR]);
    const anchorValues = anchorRecord ? extractEscherValues(r, anchorRecord) : null;
    if ((seqNum === undefined || seqNum === 0) && anchorValues) {
      const tableId = anchorValues.get(0x6802);
      if (tableId !== undefined) {
        // Table cell fills and rules are stored as utility shapes with id 0.
        // Their client anchor carries the table id and grid coordinates, and
        // their local FOPT properties carry the colour and line width.
        let fill: EscherFill | null = null;
        let fillEnabled = true;
        let lineWidthEmu: number | null = null;
        r.seek(sp.contentsOffset);
        const utilityFopt = findContainer(r, sp, [T.FOPT]);
        if (utilityFopt) {
          const fopt = extractFOPTValues(r, utilityFopt);
          const s = fopt.scalar;
          const flags = s.get(F.FILL_BOOL_PROPS);
          const disabled =
            flags !== undefined && (flags & FLAG_USE_FILL) !== 0 && (flags & FLAG_FILLED) === 0;
          fillEnabled = !disabled;
          fill = disabled ? null : getFill(s, fopt.complex, delayIndices);
          lineWidthEmu = s.get(F.LINE_WIDTH) ?? null;
        }
        const rawKind = anchorValues.get(0x2001);
        const kind = rawKind === 1 || rawKind === 2 ? rawKind : 0;
        tableArtwork.push({
          tableId: tableId >>> 0,
          kind,
          cellIndex: anchorValues.has(0x2003) ? anchorValues.get(0x2003)! >>> 0 : null,
          row: anchorValues.has(0x2004) ? anchorValues.get(0x2004)! >>> 0 : null,
          col: anchorValues.has(0x2005) ? anchorValues.get(0x2005)! >>> 0 : null,
          endRow: anchorValues.has(0x2006) ? anchorValues.get(0x2006)! >>> 0 : null,
          endCol: anchorValues.has(0x2007) ? anchorValues.get(0x2007)! >>> 0 : null,
          fill,
          fillEnabled,
          lineWidthEmu,
        });
      }
      return null;
    }
    if (seqNum === undefined) return null;

    const info: EscherShape = {
      seqNum,
      shapeType,
      isGroupLeader,
      flipH: !!(shapeFlags & SF_FLIP_H),
      flipV: !!(shapeFlags & SF_FLIP_V),
      coordsEmu: null,
      imgIndex: null,
      fill: null,
      line: null,
      rotation: 0,
      marginsEmu: null,
      numColumns: null,
      columnSpacingEmu: null,
      shadow: null,
      crop: null,
      wrapDistancesEmu: null,
      wrapTight: false,
    };

    r.seek(sp.contentsOffset);
    const cAnchor = findContainer(r, sp, [T.CLIENT_ANCHOR, T.CHILD_ANCHOR]);
    const foundAnchor = !!cAnchor;
    if (!foundAnchor && !isGroupLeader) return info;

    r.seek(sp.contentsOffset);
    const cTertiary = findContainer(r, sp, [T.TERTIARY_FOPT]);
    const tertiary = cTertiary ? extractEscherValues(r, cTertiary) : null;

    let rotated90 = false;
    r.seek(sp.contentsOffset);
    const cFopt = findContainer(r, sp, [T.FOPT]);
    if (cFopt) {
      const fopt = extractFOPTValues(r, cFopt);
      const s = fopt.scalar;

      const pxId = s.get(F.PXID);
      if (pxId !== undefined && pxId > 0 && pxId <= delayIndices.length && delayIndices[pxId - 1] >= 0) {
        info.imgIndex = delayIndices[pxId - 1];
        const crop = {
          top: toFixedPoint((s.get(F.CROP_TOP) ?? 0) | 0),
          bottom: toFixedPoint((s.get(F.CROP_BOTTOM) ?? 0) | 0),
          left: toFixedPoint((s.get(F.CROP_LEFT) ?? 0) | 0),
          right: toFixedPoint((s.get(F.CROP_RIGHT) ?? 0) | 0),
        };
        if (crop.top || crop.bottom || crop.left || crop.right) info.crop = crop;
      }

      const lineFlags = s.get(F.LINE_BOOL_PROPS);
      const geomFlags = s.get(F.GEOM_BOOL_PROPS);
      if (lineExists(lineFlags, geomFlags)) {
        const lineColor = s.get(F.LINE_COLOR);
        if (lineColor !== undefined) {
          info.line = {
            colorRef: lineColor >>> 0,
            widthEmu: s.get(F.LINE_WIDTH) ?? 9525,
          };
        }
      }

      const fillFlags = s.get(F.FILL_BOOL_PROPS);
      // A text frame can carry a fill colour but switch filling off with
      // useFilled=1, filled=0. Without this check it paints a blue box.
      const fillDisabled = fillFlags !== undefined && (fillFlags & FLAG_USE_FILL) !== 0 && (fillFlags & FLAG_FILLED) === 0;
      info.fill = fillDisabled ? null : getFill(s, fopt.complex, delayIndices);

      const rotation = s.get(F.ROTATION);
      if (rotation !== undefined) {
        const deg = ((toFixedPoint(rotation | 0) % 360) + 360) % 360;
        info.rotation = deg;
        rotated90 = (deg >= 45 && deg < 135) || (deg >= 225 && deg < 315);
      }

      const DEFAULT_MARGIN = 36576;
      info.marginsEmu = {
        left: s.get(F.TEXT_LEFT) ?? DEFAULT_MARGIN,
        top: s.get(F.TEXT_TOP) ?? DEFAULT_MARGIN,
        right: s.get(F.TEXT_RIGHT) ?? DEFAULT_MARGIN,
        bottom: s.get(F.TEXT_BOTTOM) ?? DEFAULT_MARGIN,
      };

      if (
        s.has(F.WRAP_LEFT) ||
        s.has(F.WRAP_TOP) ||
        s.has(F.WRAP_RIGHT) ||
        s.has(F.WRAP_BOTTOM)
      ) {
        info.wrapDistancesEmu = {
          left: (s.get(F.WRAP_LEFT) ?? 0) | 0,
          top: (s.get(F.WRAP_TOP) ?? 0) | 0,
          right: (s.get(F.WRAP_RIGHT) ?? 0) | 0,
          bottom: (s.get(F.WRAP_BOTTOM) ?? 0) | 0,
        };
      }
      info.wrapTight = s.has(F.WRAP_TIGHT) || fopt.complex.has(F.WRAP_TIGHT);

      if (tertiary) {
        const numColumns = tertiary.get(F.NUM_COLUMNS);
        if (numColumns !== undefined) info.numColumns = numColumns;
        const spacing = tertiary.get(F.COLUMN_SPACING);
        if (spacing !== undefined) info.columnSpacingEmu = spacing;
      }

      const shadowBool = s.get(F.SHADOW_BOOL_PROPS);
      if (shadowBool !== undefined && shadowBool & FLAG_USE_FSHADOW && shadowBool & FLAG_USE_SHADOW) {
        info.shadow = {
          colorRef: (s.get(F.SHADOW_COLOR) ?? 0x00808080) >>> 0,
          opacity: toFixedPoint(s.get(F.SHADOW_OPACITY) !== undefined ? s.get(F.SHADOW_OPACITY)! | 0 : 0x10000),
          offsetXEmu: s.get(F.SHADOW_OFFSET_X) !== undefined ? s.get(F.SHADOW_OFFSET_X)! | 0 : 0x6338,
          offsetYEmu: s.get(F.SHADOW_OFFSET_Y) !== undefined ? s.get(F.SHADOW_OFFSET_Y)! | 0 : 0x6338,
        };
      }
    }

    if (foundAnchor) {
      let abs: { xs: number; ys: number; xe: number; ye: number } | null = null;
      if (cAnchor!.type === T.CLIENT_ANCHOR) {
        const anchorData = extractEscherValues(r, cAnchor!);
        abs = {
          xs: (anchorData.get(F.XS) ?? 0) | 0,
          ys: (anchorData.get(F.YS) ?? 0) | 0,
          xe: (anchorData.get(F.XE) ?? 0) | 0,
          ye: (anchorData.get(F.YE) ?? 0) | 0,
        };
      } else {
        r.seek(cAnchor!.contentsOffset);
        const cs = preFspgrCoordSystem;
        const ga = parentGroupAbsolute;
        const csw = cs.xe - cs.xs || 1;
        const csh = cs.ye - cs.ys || 1;
        const gw = ga.xe - ga.xs;
        const gh = ga.ye - ga.ys;
        const wScale = gw / csw;
        const hScale = gh / csh;
        const xs = (r.i32() - cs.xs) * wScale + ga.xs;
        const ys = (r.i32() - cs.ys) * hScale + ga.ys;
        const xe = (r.i32() - cs.xs) * wScale + ga.xs;
        const ye = (r.i32() - cs.ys) * hScale + ga.ys;
        abs = { xs, ys, xe, ye };
      }
      if (abs) {
        if (rotated90) {
          const w = abs.xe - abs.xs;
          const h = abs.ye - abs.ys;
          const cx = abs.xs + w / 2;
          const cy = abs.ys + h / 2;
          abs = { xs: cx - h / 2, ys: cy - w / 2, xe: cx + h / 2, ye: cy + w / 2 };
        }
        info.coordsEmu = abs;
        if (coordSystemDefined) {
          parentGroupAbsolute.xs = abs.xs;
          parentGroupAbsolute.ys = abs.ys;
          parentGroupAbsolute.xe = abs.xe;
          parentGroupAbsolute.ye = abs.ye;
        }
      }
    }
    return info;
  };

  const parseShapeGroup = (
    spgr: Record,
    parentCoordSystem: { xs: number; ys: number; xe: number; ye: number },
    parentGroupAbsolute: { xs: number; ys: number; xe: number; ye: number },
    depth: number,
    out: EscherElement[],
  ): void => {
    if (depth > MAX_GROUP_DEPTH) return;
    r.seek(spgr.contentsOffset);
    let guard = 0;
    for (;;) {
      if (guard++ > 20000) break;
      const child = findContainer(r, spgr, [T.SPGR_CONTAINER, T.SP_CONTAINER]);
      if (!child) break;
      if (child.type === T.SPGR_CONTAINER) {
        const group: EscherElement = { isGroup: true, seqNum: null, children: [], order: order++ };
        const coordSystem = { ...parentCoordSystem };
        const groupAbsolute = { ...parentGroupAbsolute };
        const savedPos = r.tell();
        r.seek(child.contentsOffset);
        const leader = findContainer(r, child, [T.SP_CONTAINER]);
        if (leader) {
          const leaderInfo = parseEscherShape(leader, coordSystem, groupAbsolute);
          if (leaderInfo) {
            group.seqNum = leaderInfo.seqNum;
            shapes.set(leaderInfo.seqNum, leaderInfo);
          }
        }
        r.seek(savedPos);
        parseShapeGroup(child, coordSystem, groupAbsolute, depth + 1, group.children);
        out.push(group);
      } else {
        const info = parseEscherShape(child, parentCoordSystem, parentGroupAbsolute);
        if (info && !info.isGroupLeader) {
          shapes.set(info.seqNum, info);
          out.push({ isGroup: false, seqNum: info.seqNum, children: [], order: order++ });
        }
      }
      const next = child.contentsOffset + child.contentsLength + tailLength(child.type);
      if (next <= child.contentsOffset) break;
      r.seek(next);
    }
  };

  let outerGuard = 0;
  for (;;) {
    if (outerGuard++ > 500) break;
    // Each drawing group is scanned forward from the last consumed offset.
    const dg = findContainer(r, fakeRoot, [T.DG_CONTAINER]);
    if (!dg) break;
    assertRecordFits(bytes.length, dg, "drawing");
    r.seek(dg.contentsOffset);
    let guard = 0;
    for (;;) {
      if (guard++ > 500) break;
      const spgr = findContainer(r, dg, [T.SPGR_CONTAINER]);
      if (!spgr) break;
      assertRecordFits(bytes.length, spgr, "shape group");
      const roots: EscherElement[] = [];
      parseShapeGroup(
        spgr,
        { xs: 0, ys: 0, xe: 0, ye: 0 },
        { xs: 0, ys: 0, xe: 0, ye: 0 },
        0,
        roots,
      );
      topLevel.push(...roots);
      const next = spgr.contentsOffset + spgr.contentsLength + tailLength(spgr.type);
      if (next <= r.tell()) break;
      r.seek(next);
    }
    r.seek(dg.contentsOffset + dg.contentsLength + tailLength(dg.type));
  }

  return { shapes, topLevel, delayIndices, tableArtwork };
}

function lineExists(flags: number | undefined, geomFlags: number | undefined): boolean {
  if (flags === undefined) return false;
  if (flags & FLAG_USE_LINE && !(flags & FLAG_LINE)) return false;
  if (geomFlags !== undefined && geomFlags & (1 << 12) && !(geomFlags & (1 << 28))) return false;
  return true;
}

function getFill(
  scalar: Map<number, number>,
  complex: Map<number, Uint8Array>,
  delayIndices: number[],
): EscherFill | null {
  const fillType = scalar.get(F.FILL_TYPE) ?? 0;
  switch (fillType) {
    case 0: {
      const fillColor = scalar.get(F.FILL_COLOR);
      if (fillColor !== undefined) {
        const opacity = scalar.get(F.FILL_OPACITY);
        return {
          kind: "solid",
          colorRef: fillColor >>> 0,
          opacity: opacity !== undefined ? opacity / 0xffff : 1,
        };
      }
      return null;
    }
    case 4:
    case 5:
    case 6:
    case 7: {
      const fillColor = scalar.get(F.FILL_COLOR) ?? 0x00ffffff;
      const backColor = scalar.get(F.FILL_BACK_COLOR) ?? 0x00ffffff;
      let angle = scalar.get(F.FILL_ANGLE) !== undefined ? (scalar.get(F.FILL_ANGLE)! | 0) >> 16 : 0;
      if (angle === -135) angle = -45;
      else if (angle === -45) angle = 225;
      const stops: { colorRef: number; position: number }[] = [];
      const data = complex.get(0xc197);
      if (data && data.length > 6) {
        const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
        let count = dv.getUint16(0, true);
        let off = 6;
        const max = Math.floor((data.length - off) / 8);
        if (count > max) count = max;
        for (let i = 0; i < count; i++) {
          const color = dv.getUint32(off, true);
          off += 4;
          const pos = Math.round(toFixedPoint(dv.getInt32(off, true)) * 100);
          off += 4;
          stops.push({ colorRef: color >>> 0, position: pos });
        }
      }
      if (!stops.length) {
        stops.push({ colorRef: fillColor >>> 0, position: 0 });
        stops.push({ colorRef: backColor >>> 0, position: 100 });
      }
      return { kind: "gradient", gradientType: fillType, angle, stops };
    }
    case 2:
    case 3: {
      const bgPxId = scalar.get(F.BG_PXID);
      if (bgPxId !== undefined && bgPxId > 0 && bgPxId <= delayIndices.length && delayIndices[bgPxId - 1] >= 0) {
        return { kind: "image", imgIndex: delayIndices[bgPxId - 1] };
      }
      return null;
    }
    case 1: {
      const bgPxId = scalar.get(F.BG_PXID);
      if (bgPxId !== undefined && bgPxId > 0 && bgPxId <= delayIndices.length && delayIndices[bgPxId - 1] >= 0) {
        return { kind: "pattern", imgIndex: delayIndices[bgPxId - 1] };
      }
      return null;
    }
    default:
      return null;
  }
}

function blipTypeToImageType(type: number): EscherImage["type"] | null {
  switch (type) {
    case T.BLIP_PNG:
      return "png";
    case T.BLIP_JPEG:
    case T.BLIP_JPEG_CMYK:
      return "jpeg";
    case T.BLIP_WMF:
      return "wmf";
    case T.BLIP_EMF:
      return "emf";
    case T.BLIP_DIB:
      return "bmp";
    case T.BLIP_TIFF:
      return "tiff";
    case T.BLIP_PICT:
      return "pict";
    default:
      return null;
  }
}

function blipStartOffset(type: EscherImage["type"], recInstance: number): number {
  let oneUid = true;
  let offset = 0x11;
  switch (type) {
    case "wmf":
    case "emf":
      // A metafile BLIP carries its identifier, then a 34-byte metafile header,
      // and only then the metafile itself.
      oneUid = recInstance === (type === "wmf" ? 0x216 : 0x3d4);
      offset = 0x32;
      break;
    case "png":
      oneUid = recInstance === 0x6e0;
      break;
    case "jpeg":
      oneUid = [0x46a, 0x6e2, 0x46b, 0x6e3].includes(recInstance);
      offset = recInstance === 0x46b || recInstance === 0x6e3 ? 33 : 0x11;
      break;
    case "bmp":
      oneUid = recInstance === 0x7a8;
      break;
    case "tiff":
      oneUid = recInstance === 0x6e4;
      break;
    default:
      break;
  }
  return offset + (oneUid ? 0 : 0x10);
}

export function parseEscherDelayStm(bytes: Uint8Array): EscherImage[] {
  const r = new BinReader(bytes);
  const images: EscherImage[] = [];
  let guard = 0;
  while (!r.atEnd() && r.tell() + 8 <= bytes.length && guard++ < 20000) {
    const record = parseRecord(r);
    if (record.contentsOffset + record.contentsLength > bytes.length) {
      throw new StreamFormatError(
        "Escher/EscherDelayStm",
        `the picture record at 0x${(record.contentsOffset - 8).toString(16)} claims ${record.contentsLength} bytes, but the stream ends at 0x${bytes.length.toString(16)}.`,
      );
    }
    const type = blipTypeToImageType(record.type);
    if (type) {
      const start = blipStartOffset(type, record.initial >> 4);
      const dataStart = record.contentsOffset + start;
      const dataLength = Math.max(0, record.contentsLength - start);
      let data = bytes.subarray(dataStart, Math.min(bytes.length, dataStart + dataLength));
      if (type === "bmp") data = dibToBmp(data);
      if (type === "wmf" || type === "emf") data = metafilePayload(data);
      images.push({ type, data });
    } else {
      images.push({ type: "unknown", data: null });
    }
    const next = record.contentsOffset + record.contentsLength;
    if (next <= record.contentsOffset) break;
    r.seek(next);
  }
  return images;
}

/**
 * A metafile inside a BLIP is usually compressed. Nobody can draw the deflate
 * stream itself, so it is unpacked here, where the record's layout is known.
 */
function metafilePayload(data: Uint8Array): Uint8Array {
  for (let skip = 0; skip <= 4; skip++) {
    if (!isZlibAt(data, skip)) continue;
    try {
      return inflateZlib(data.subarray(skip), 1 << 18);
    } catch {
      // Not a stream after all; the metafile may be stored as it is.
    }
  }
  return data;
}

function dibToBmp(dib: Uint8Array): Uint8Array {
  if (dib.length < 0x2e + 4) return dib;
  const dv = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const bitsPerPixel = dv.getUint16(0x0e, true);
  let paletteColors = dv.getUint32(0x20, true);
  if (paletteColors === 0 && bitsPerPixel <= 8) paletteColors = 1 << bitsPerPixel;
  const header = new Uint8Array(14);
  const hdv = new DataView(header.buffer);
  header[0] = 0x42;
  header[1] = 0x4d;
  hdv.setUint32(2, dib.length + 14, true);
  hdv.setUint32(10, 0x36 + 4 * paletteColors, true);
  const out = new Uint8Array(14 + dib.length);
  out.set(header, 0);
  out.set(dib, 14);
  return out;
}

/** Resolves a Publisher ColorReference against the document palette. */
export function resolveColor(
  colorRef: number,
  palette: { r: number; g: number; b: number }[],
  baseColorRef?: number,
): { r: number; g: number; b: number } {
  const getReal = (c: number) => {
    const type = (c >>> 24) & 0xff;
    if (type === 0x08) {
      const idx = c & 0xffffff;
      if (palette && idx < palette.length) return palette[idx];
      return { r: 0, g: 0, b: 0 };
    }
    return { r: c & 0xff, g: (c >> 8) & 0xff, b: (c >> 16) & 0xff };
  };
  const modified = colorRef >>> 0;
  const base = baseColorRef !== undefined ? baseColorRef >>> 0 : modified;
  const modType = (modified >>> 24) & 0xff;
  if (modType === 0x10) {
    const c = getReal(base);
    const changeBase = (modified >> 8) & 0xff;
    const intensity = ((modified >> 16) & 0xff) / 0xff;
    if (changeBase === 0x1) {
      return { r: Math.round(c.r * intensity), g: Math.round(c.g * intensity), b: Math.round(c.b * intensity) };
    }
    if (changeBase === 0x2) {
      return {
        r: Math.round(c.r + (255 - c.r) * (1 - intensity)),
        g: Math.round(c.g + (255 - c.g) * (1 - intensity)),
        b: Math.round(c.b + (255 - c.b) * (1 - intensity)),
      };
    }
    return { r: 0, g: 0, b: 0 };
  }
  return getReal(modified);
}

export function rgbToHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}
