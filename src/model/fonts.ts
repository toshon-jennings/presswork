/**
 * Which family stands in for one the app does not ship.
 *
 * A `.pub` names whatever fonts the designer used, and most of them are not on
 * this machine. CSS would fall through to a generic sans or serif, and the PDF
 * would fall through to Helvetica, Times or Courier. Both make the text wider or
 * narrower than it is in Publisher, which is what overflows the tight frames.
 *
 * So an unknown name is mapped to the closest family the app itself ships. The
 * mapping is a rule of thumb, read from the name: shape first (mono, heavy,
 * display, sans, serif), then a few well-known names. It is not a metric
 * comparison of the two fonts, and the import report always says which family
 * was used, so no substitution happens silently.
 */

/** Families the app ships as files, so the screen and the PDF can both use them. */
export const SHIPPED_FAMILIES: readonly string[] = [
  "Inter",
  "Playfair Display",
  "Source Serif 4",
  "Archivo Black",
  "Space Mono",
];

const byName = new Map(SHIPPED_FAMILIES.map((name) => [name.toLowerCase(), name]));

// Families whose own file the user loaded. They stay themselves on screen and
// in the PDF, because the file travels with the export.
const locals = new Set<string>();

function clean(name: string): string {
  return name.trim().replace(/^["']|["']$/g, "").trim();
}

/** The shipped name for `name` when it is one of the app's own families. */
export function shippedFamily(name: string): string | null {
  return byName.get(clean(name).toLowerCase()) ?? null;
}

/** Remembers a family the user loaded from their own font file. */
export function registerLocalFamily(name: string): void {
  const text = clean(name);
  if (text) locals.add(text);
}

/** Forgets every loaded family, so the closest-name rule applies again. */
export function forgetLocalFamilies(): void {
  locals.clear();
}

/** The loaded name of `name`, when the user supplied that family themselves. */
export function localFamily(name: string): string | null {
  const text = clean(name);
  if (!text) return null;
  const key = text.toLowerCase();
  for (const known of locals) {
    if (known.toLowerCase() === key) return known;
  }
  return null;
}

// Order matters: a name is tested against these in turn.
const MONO = /mono|courier|consol|menlo|typewriter|inconsolata|andale|coding|code /i;
const HEAVY = /black|impact|poster|heavy|ultra|fat|headline|extra ?bold|extrabold/i;
const DISPLAY =
  /display|didot|bodoni|playfair|decorative|script|brush|handwrit|comic|fantasy|engravers|copperplate|elephant|broadway|bernard/i;
const SANS = /sans|arial|helvetica|verdana|tahoma|calibri|segoe|gill|franklin|myriad|futura|gothic|trebuchet|lucida|geneva|roboto|futura|avenir|din\b/i;
const SERIF =
  /serif|times|georgia|garamond|palatino|baskerville|minion|caslon|rockwell|century|bookman|charter|cambria|constantia|antiqua|schoolbook|clarendon|slab|sylfaen|perpetua|hoefler|meridien|lucida fax/i;

/**
 * The family to draw `name` with. A shipped family stays itself; anything else
 * becomes the closest shipped one, and Inter when the name says nothing.
 */
export function closestFamily(name: string): string {
  const shipped = shippedFamily(name);
  if (shipped) return shipped;
  // A family the user loaded is carried in the PDF, so it needs no stand-in.
  const local = localFamily(name);
  if (local) return local;
  const text = clean(name);
  if (MONO.test(text)) return "Space Mono";
  if (HEAVY.test(text)) return "Archivo Black";
  if (DISPLAY.test(text)) return "Playfair Display";
  if (SANS.test(text)) return "Inter";
  if (SERIF.test(text)) return "Source Serif 4";
  return "Inter";
}

export interface FamilyUse {
  /** The family the file asks for. */
  family: string;
  /** The family the app draws with. */
  used: string;
  /** True when `used` is not the family the file asked for. */
  substituted: boolean;
}

export function familyUse(name: string): FamilyUse {
  const used = closestFamily(name);
  return { family: clean(name), used, substituted: used !== clean(name) };
}
