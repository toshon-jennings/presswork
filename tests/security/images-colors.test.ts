import { describe, expect, test } from "bun:test";
import { safeImageSrc } from "../../src/lib/files";
import { fillCss, safeColor, strokeCss } from "../../src/model/render";

describe("image source checks", () => {
  test("accepts inline base64 image data only", () => {
    expect(safeImageSrc("data:image/png;base64,iVBORw0KGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(safeImageSrc("  data:image/jpeg;base64,AAAA  ")).toBe("data:image/jpeg;base64,AAAA");
    expect(safeImageSrc("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    );
  });

  test("rejects external URLs, active schemes and malformed data URLs", () => {
    const rejected = [
      "https://evil.test/image.png",
      "http://evil.test/image.png",
      "//evil.test/image.png",
      "/relative.png",
      "blob:https://evil.test/123",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "data:image/png,AAAA",
      "data:image/png;base64,",
      "data:image/png;base64,AAAA\" onerror=\"alert(1)",
      "data:image/png;base64,AA\nAA",
      "",
      "   ",
      null,
      undefined,
      42,
      {},
    ];
    for (const value of rejected) expect(safeImageSrc(value)).toBeNull();
  });
});

describe("colour checks", () => {
  test("accepts only three, six or eight digit hex colours", () => {
    expect(safeColor("#fff", "#000000")).toBe("#fff");
    expect(safeColor(" #A1B2C3 ", "#000000")).toBe("#A1B2C3");
    expect(safeColor("#112233", "#000000")).toBe("#112233");
    expect(safeColor("#11223344", "#000000")).toBe("#11223344");
  });

  test("rejects names, functions, injection attempts and non-strings", () => {
    const fallback = "#123456";
    const rejected = [
      "red",
      "rgb(255, 0, 0)",
      "hsl(0 100% 50%)",
      "#ff",
      "#ffff",
      "#ggg",
      "#fff; background:url(https://evil.test/x)",
      "#fff url(javascript:alert(1))",
      "url(javascript:alert(1))",
      "transparent",
      "",
      null,
      undefined,
      7,
    ];
    for (const value of rejected) expect(safeColor(value, fallback)).toBe(fallback);
  });

  test("fill and stroke CSS never use an unsafe colour", () => {
    expect(
      fillCss({ type: "solid", color: "https://evil.test/x", color2: "#fff", angle: 45 }),
    ).toBe("transparent");
    expect(
      fillCss({
        type: "gradient",
        color: "url(javascript:alert(1))",
        color2: "#abc; background:url(x)",
        angle: 45,
      }),
    ).toBe("linear-gradient(45deg, #000000, #000000)");
    expect(
      fillCss({ type: "solid", color: "#c2571f", color2: "#fff", angle: 45 }),
    ).toBe("#c2571f");
    expect(
      strokeCss({
        enabled: true,
        color: "url(javascript:alert(1))",
        width: 2,
        dash: "dashdot",
      }),
    ).toBe("2px dashed #000000");
    expect(strokeCss({ enabled: false, color: "#ff0000", width: 2, dash: "solid" })).toBe("none");
  });
});
