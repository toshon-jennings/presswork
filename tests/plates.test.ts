import { describe, expect, test } from "bun:test";
import { drawLoupe, INKS, inkPixels, separate, verdict, type Ink, type Offset } from "../src/model/plates";

const home = (): Record<Ink, Offset> => ({ c: { x: 0, y: 0 }, m: { x: 0, y: 0 }, y: { x: 0, y: 0 }, k: { x: 0, y: 0 } });

describe("Press Check plates", () => {
  test("multiplying the four plates gives the page back", () => {
    const colours = [255, 255, 255, 0, 0, 0, 194, 87, 31, 36, 33, 27, 44, 97, 87, 213, 32, 31];
    const rgba = new Uint8ClampedArray((colours.length / 3) * 4).fill(255);
    colours.forEach((value, i) => (rgba[Math.floor(i / 3) * 4 + (i % 3)] = value));
    const coverage = separate(rgba);
    const product = new Array<number>(rgba.length).fill(1);
    for (const { ink } of INKS) {
      const pixels = new Uint8ClampedArray(rgba.length);
      inkPixels(ink, coverage[ink], pixels);
      pixels.forEach((value, i) => (product[i] *= value / 255));
    }
    product.forEach((value, i) => expect(Math.abs(value * 255 - rgba[i])).toBeLessThan(1.5));
  });

  test("neutral greys use only the black plate", () => {
    const { c, m, y, k } = separate(new Uint8ClampedArray([100, 100, 100, 255]));
    expect([c[0], m[0], y[0], k[0]]).toEqual([0, 0, 0, 155]);
  });

  test("the loupe leaves bare paper white and prints solids solid", () => {
    const view = { width: 20, height: 20, density: 1, at: { x: 10, y: 10 }, zoom: 2, size: 8 };
    const draw = (value: number) => {
      const out = new Uint8ClampedArray(8 * 8 * 4);
      drawLoupe(separate(new Uint8ClampedArray(20 * 20 * 4).fill(value)), home(), view, out);
      return out;
    };
    expect(draw(255).every((v) => v === 255)).toBe(true);
    expect(draw(0).every((v, i) => v === (i % 4 === 3 ? 255 : 0))).toBe(true);
  });

  test("the verdict names the plate that is furthest out", () => {
    expect(verdict(home()).title).toBe("Perfect register");
    const { detail } = verdict({ ...home(), m: { x: 1, y: 0 }, c: { x: 3, y: 4 } });
    expect(detail).toStartWith("Cyan is 5.0 pt out.");
  });
});
