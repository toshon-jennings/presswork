/**
 * Turns the bytes of a Publisher picture into an image source every part of the
 * app already understands. PNG, JPEG, GIF and BMP pass straight through; TIFF,
 * WMF and EMF are read and drawn here, because a browser opens none of them.
 */

import { bytesToBase64 } from "../cfb";
import type { EscherImage } from "../pub/escher";
import { encodePng } from "./png";
import type { Raster } from "./raster";
import { decodeTiff, looksLikeTiff } from "./tiff";
import { drawEmf, looksLikeEmf } from "./emf";
import { drawPict, looksLikePict } from "./pict";
import { drawWmf, looksLikeWmf } from "./wmf";

export interface DecodedPicture {
  /** A data URL the editor, the PNG export and the PDF can all draw. */
  url: string | null;
  /** A sentence for the import report when something was lost or guessed. */
  note: string | null;
}

function startsWith(data: Uint8Array, bytes: number[]): boolean {
  if (data.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) if (data[i] !== bytes[i]) return false;
  return true;
}

function toUrl(mime: string, data: Uint8Array): string {
  return `data:${mime};base64,${bytesToBase64(data)}`;
}

/** Keeps a large picture within a sane size for the frame it will be drawn in. */
function shrink(raster: Raster, longest: number): Raster {
  const span = Math.max(raster.width, raster.height);
  if (span <= longest) return raster;
  return raster.resample(Math.ceil(span / longest));
}

export function pictureSource(image: EscherImage, targetPixels = 512): DecodedPicture {
  const data = image.data;
  if (!data || !data.length) {
    return { url: null, note: "its bytes are missing from the file." };
  }

  // Trust the bytes, not the record type: Publisher often stores GIFs inside
  // records tagged as PNG.
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47])) return { url: toUrl("image/png", data), note: null };
  if (startsWith(data, [0xff, 0xd8, 0xff])) return { url: toUrl("image/jpeg", data), note: null };
  if (startsWith(data, [0x47, 0x49, 0x46, 0x38])) return { url: toUrl("image/gif", data), note: null };
  if (startsWith(data, [0x42, 0x4d])) return { url: toUrl("image/bmp", data), note: null };

  try {
    if (looksLikeTiff(data)) {
      const raster = shrink(decodeTiff(data), targetPixels);
      return { url: toUrl("image/png", encodePng(raster)), note: null };
    }
    if (looksLikeEmf(data)) {
      const drawn = drawEmf(data, targetPixels * 2);
      if (drawn) {
        return {
          url: toUrl("image/png", encodePng(drawn.raster)),
          note: drawn.notes.length ? `Drawn from its EMF records, but ${drawn.notes.join(" ")}` : null,
        };
      }
      return { url: null, note: "EMF picture not drawn: it has no drawing records this reader understands." };
    }
    if (looksLikeWmf(data)) {
      const drawn = drawWmf(data, targetPixels * 2);
      if (drawn) {
        return {
          url: toUrl("image/png", encodePng(drawn.raster)),
          note: drawn.notes.length ? `Drawn from its WMF records, but ${drawn.notes.join(" ")}` : null,
        };
      }
      return { url: null, note: "WMF picture not drawn: it has no window size this reader can use." };
    }
    if (looksLikePict(data)) {
      const drawn = drawPict(data, targetPixels * 2);
      if (drawn) {
        return {
          url: toUrl("image/png", encodePng(drawn.raster)),
          note: drawn.notes.length ? `Drawn from its PICT records, but ${drawn.notes.join(" ")}` : null,
        };
      }
      return { url: null, note: "PICT picture not drawn: it has no frame this reader can use." };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { url: null, note: `${image.type.toUpperCase()} picture not drawn: ${message}.` };
  }

  return {
    url: null,
    note: `${image.type.toUpperCase()} picture not drawn: this reader does not know the format of its bytes.`,
  };
}
