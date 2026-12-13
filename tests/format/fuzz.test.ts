/**
 * Mutation fuzz of the Publisher readers.
 *
 * The seed is a real `.pub` when one is on this machine (the bytes of
 * `SampleNewsletter.pub`), and a small compound file built here when it is not,
 * so the suite still runs on a clean checkout. Every case mutates a copy with a
 * fixed pseudo-random sequence, so a run is the same list of cases every time.
 *
 * The rule for each case: the import either succeeds as a usable document, or
 * it fails with one sentence a user can read. A runtime fault (a crash inside
 * the reader) or a hang is a bug, and this test names the case that caused it.
 * A hang cannot be interrupted in-process; it fails the suite through the test
 * timeout instead.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readCfb } from "../../src/format/cfb";
import { importPub } from "../../src/format/pub/index";
import { ChunkType } from "../../src/format/pub/contents";
import {
  Bytes,
  compoundFile,
  concat,
  container,
  contentsStream,
  prop,
  prop16,
  seqBlock,
  sizedBlock,
} from "./synthetic";

const CASES = 120;
/** Fixed, so the same seed always produces the same 60 files. */
const MUTATION_SEED = 20261212;
const SECTOR = 512;
/** Nothing in a damaged file may take this long; the whole file takes ~50 ms. */
const CASE_BUDGET_MS = 4000;

/** A fault of the reader itself: these words belong in no user-facing message. */
const CRASH =
  /Cannot read|is not a function|is not iterable|undefined \(reading|\[object |Offset is outside|out of bounds|Invalid typed array|Maximum call stack|NaN/i;

const SAMPLE_PATHS = [
  join(process.cwd(), "fixtures", "SampleNewsletter.pub"),
  join(homedir(), "Downloads", "SampleNewsletter.pub"),
];

function realSample(): Uint8Array | null {
  for (const path of SAMPLE_PATHS) {
    if (existsSync(path)) return new Uint8Array(readFileSync(path));
  }
  return null;
}

/** A compound file holding a Contents stream with a page, a shape and a palette. */
function syntheticSeed(): Uint8Array {
  const contents = contentsStream([
    {
      type: ChunkType.DOCUMENT,
      parent: 0,
      body: concat([
        container(0x12, concat([prop(0x01, 7772400), prop(0x02, 10058400)])),
        container(0x02, concat([prop16(0x01, 2), prop(0x00, 1), prop(0x00, 2)])),
      ]),
    },
    { type: ChunkType.PALETTE, parent: 0, body: sizedBlock(0x00, 0xa0, container(0x00, prop(0x01, 0x0000ff00))) },
    { type: ChunkType.PAGE, parent: 0, body: concat([prop(0x0a, 5), container(0x02, concat([seqBlock(0x00, 3)]))]) },
    { type: ChunkType.SHAPE, parent: 2, body: concat([prop(0xaa, 1270000), prop(0xab, 635000), prop(0x27, 7)]) },
  ]);
  // A stream under 4,096 bytes lives in the mini stream, which this writer does
  // not build, so pad it past the cutoff; the reader ignores the tail.
  const padded = concat([contents, new Uint8Array(Math.max(0, 4096 - contents.length))]);
  return compoundFile(padded, "Contents", false);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Case {
  note: string;
  bytes: Uint8Array;
}

/**
 * Where the damage is worth putting it. A byte anywhere in a 285 kB file mostly
 * lands in a picture or a text run and changes nothing the readers see, so the
 * cases aim at the container's own structures: the header, the allocation
 * table, the directory, and the Contents stream that describes the pages.
 */
interface Targets {
  offsets: number[];
  contents: number;
  length: number;
}

function findStreamOffset(bytes: Uint8Array, name: string): number {
  let needle: Uint8Array;
  try {
    const data = readCfb(bytes).get(name);
    if (!data || data.length < 32) return -1;
    needle = data.subarray(0, 24);
  } catch {
    return -1;
  }
  for (let offset = SECTOR; offset + needle.length <= bytes.length; offset++) {
    let hit = true;
    for (let i = 0; i < needle.length; i++) {
      if (bytes[offset + i] !== needle[i]) {
        hit = false;
        break;
      }
    }
    if (hit) return offset;
  }
  return -1;
}

function targetsOf(bytes: Uint8Array): Targets {
  const contents = findStreamOffset(bytes, "Contents");
  const offsets = [0, SECTOR, SECTOR * 2, Math.max(0, bytes.length - SECTOR)];
  return { offsets, contents, length: bytes.length };
}

/** One damaged copy of the seed, described by what was done to it. */
function mutateCase(base: Uint8Array, rng: () => number, index: number, targets: Targets): Case {
  const out = base.slice();
  const kind = index % 10;
  const streamLength = targets.contents >= 0 ? Math.min(4096, out.length - targets.contents) : 0;
  const pick = (start: number, span: number) => start + Math.floor(rng() * Math.max(1, span));
  const clamp = (value: number) => Math.max(0, Math.min(out.length - 4, value));
  // Eight cases in ten land on a structure the readers walk: the header, the
  // allocation table, the directory, or the Contents stream. The rest go
  // anywhere, as damage in a real file would.
  const at = clamp(
    kind === 9
      ? pick(0, out.length)
      : kind % 2 === 0
        ? pick(targets.offsets[Math.floor(rng() * targets.offsets.length)], SECTOR)
        : targets.contents >= 0
          ? pick(targets.contents, streamLength)
          : pick(SECTOR, out.length - SECTOR),
  );
  switch (kind) {
    case 0: {
      const bit = 1 << Math.floor(rng() * 8);
      out[at] = out[at] ^ bit;
      return { note: `flip bit ${bit} at 0x${at.toString(16)}`, bytes: out };
    }
    case 1: {
      out[at] = 0xff;
      return { note: `set 0xff at 0x${at.toString(16)}`, bytes: out };
    }
    case 2: {
      out[at] = 0x00;
      return { note: `set 0x00 at 0x${at.toString(16)}`, bytes: out };
    }
    case 3: {
      out.set([0xff, 0xff, 0xff, 0xff], at);
      return { note: `write 0xffffffff at 0x${at.toString(16)}`, bytes: out };
    }
    case 4: {
      const value = Math.floor(rng() * 0xffffffff) >>> 0;
      out.set([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff], at);
      return { note: `write 0x${value.toString(16)} at 0x${at.toString(16)}`, bytes: out };
    }
    case 5: {
      // A cut file: keep the front and lose the rest.
      const length =
        targets.contents >= 0 && rng() < 0.5
          ? targets.contents + Math.floor(rng() * Math.max(1, streamLength))
          : Math.floor(rng() * out.length);
      return { note: `truncate to ${length} bytes`, bytes: out.subarray(0, Math.min(length, out.length)) };
    }
    case 6: {
      // A whole sector of zeros, the way a lost sector arrives.
      const sector = Math.floor(at / SECTOR);
      const start = sector * SECTOR;
      out.fill(0, start, Math.min(out.length, start + SECTOR));
      return { note: `zero sector ${sector}`, bytes: out };
    }
    case 8: {
      // The Contents chunk directory pointer, the offset every page is found by.
      const where = targets.contents >= 0 ? targets.contents + 0x1a : at;
      const value = Math.floor(rng() * 0xffffffff) >>> 0;
      out.set([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff], Math.min(where, out.length - 4));
      return { note: `Contents directory pointer 0x${value.toString(16)} at 0x${where.toString(16)}`, bytes: out };
    }
    default: {
      // Copy a run of bytes over another, the way a mis-written record looks.
      const from = Math.floor(rng() * Math.max(1, out.length - 64));
      const to = Math.floor(rng() * Math.max(1, out.length - 64));
      out.set(out.subarray(from, from + 64), to);
      return { note: `copy 64 bytes from 0x${from.toString(16)} to 0x${to.toString(16)}`, bytes: out };
    }
  }
}

interface FuzzResult {
  ok: number;
  failed: number;
  failures: string[];
  slowest: { ms: number; note: string };
  messages: Set<string>;
}

/** Runs the cases and returns what happened, without asserting. */
function runFuzz(bytes: Uint8Array, cases: number): FuzzResult {
  const rng = mulberry32(MUTATION_SEED);
  const targets = targetsOf(bytes);
  const result: FuzzResult = { ok: 0, failed: 0, failures: [], slowest: { ms: 0, note: "" }, messages: new Set() };

  for (let index = 0; index < cases; index++) {
    const item = mutateCase(bytes, rng, index, targets);
    const started = performance.now();
    let doc: ReturnType<typeof importPub>["doc"] | null = null;
    let thrown: unknown = null;
    try {
      doc = importPub(item.bytes, `fuzz-${index}.pub`, { measureText: false }).doc;
    } catch (error) {
      thrown = error;
    }
    const ms = performance.now() - started;
    if (ms > result.slowest.ms) result.slowest = { ms, note: item.note };
    if (ms > CASE_BUDGET_MS) result.failures.push(`case ${index} (${item.note}) took ${Math.round(ms)} ms`);

    if (thrown) {
      result.failed += 1;
      const message = thrown instanceof Error ? thrown.message : String(thrown);
      result.messages.add(message.slice(0, 80));
      const readable =
        message.trim().length > 10 &&
        message.length < 400 &&
        /^[A-Z]/.test(message.trim()) &&
        !message.includes("\n") &&
        message.trim().endsWith(".") &&
        !CRASH.test(message);
      if (!readable) result.failures.push(`case ${index} (${item.note}) failed with: ${message}`);
    } else {
      result.ok += 1;
      const usable =
        doc !== null &&
        doc.pages.length > 0 &&
        Number.isFinite(doc.pageW) &&
        doc.pageW > 0 &&
        Number.isFinite(doc.pageH) &&
        doc.pageH > 0 &&
        doc.pages.every((page) => Array.isArray(page.objects));
      if (!usable) result.failures.push(`case ${index} (${item.note}) imported an unusable document`);
    }
  }
  return result;
}

function report(label: string, bytes: Uint8Array, result: FuzzResult): void {
  const shown = [...result.messages].slice(0, 5).join(" | ");
  console.log(
    `fuzz seed: ${label} (${bytes.length} bytes) · ${result.ok} imported, ${result.failed} failed with a sentence · ` +
      `slowest ${result.slowest.ms.toFixed(0)} ms (${result.slowest.note}) · ${result.messages.size} distinct messages`,
  );
  console.log(`messages: ${shown}${result.messages.size > 5 ? ` | +${result.messages.size - 5} more` : ""}`);
}

const seed = realSample();
const seedLabel = seed ? "SampleNewsletter.pub" : "a synthetic compound file";
const seedBytes = seed ?? syntheticSeed();

describe("import fuzz", () => {
  test(`${CASES} mutated copies of ${seedLabel}: each imports or fails with a sentence`, () => {
    expect(seedBytes.length).toBeGreaterThan(512);
    // The untouched seed must import, or the cases would prove nothing.
    const clean = importPub(seedBytes, "seed.pub", { measureText: false });
    expect(clean.doc.pages.length).toBeGreaterThan(0);

    const result = runFuzz(seedBytes, CASES);
    report(seedLabel, seedBytes, result);

    expect(result.failures).toEqual([]);
    // Both outcomes must appear: a fuzz that only errors proves only one path.
    expect(result.ok).toBeGreaterThan(0);
    expect(result.failed).toBeGreaterThan(0);
    // Since step 9 an import also draws the pictures a case still holds, so
    // 120 of them need longer than the default five seconds. Each case keeps
    // its own four-second budget.
  }, 120_000);

  // This is the seed a clean checkout gets, so the CI run is covered too.
  test(`40 mutated copies of the synthetic seed: same rules`, () => {
    const bytes = syntheticSeed();
    expect(importPub(bytes, "seed.pub", { measureText: false }).doc.pages.length).toBeGreaterThan(0);
    const result = runFuzz(bytes, 40);
    report("a synthetic compound file", bytes, result);
    expect(result.failures).toEqual([]);
    expect(result.ok + result.failed).toBe(40);
  }, 120_000);

  test("the same seed produces the same cases", () => {
    const targets = targetsOf(seedBytes);
    const rngA = mulberry32(MUTATION_SEED);
    const rngB = mulberry32(MUTATION_SEED);
    for (let index = 0; index < 12; index++) {
      const a = mutateCase(seedBytes, rngA, index, targets);
      const b = mutateCase(seedBytes, rngB, index, targets);
      expect(a.note).toBe(b.note);
      expect(a.bytes.length).toBe(b.bytes.length);
      expect(a.bytes).toEqual(b.bytes);
    }
  });

  test("an empty and a tiny file each fail with one sentence", () => {
    for (const bytes of [new Uint8Array(0), new Bytes().zeros(8).bytes(), new Bytes().zeros(600).bytes()]) {
      let message = "";
      try {
        importPub(bytes, "tiny.pub", { measureText: false });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message.length).toBeGreaterThan(10);
      expect(message.trim().endsWith(".")).toBe(true);
      expect(CRASH.test(message)).toBe(false);
    }
  });
});
