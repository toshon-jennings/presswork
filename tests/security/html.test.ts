import "./dom";
import { describe, expect, test } from "bun:test";
import { parseRichText, sanitizeRichHtml } from "../../src/model/html";

describe("rich HTML sanitizer", () => {
  test("keeps allowed formatting and drops active content and links", () => {
    const html =
      '<p onclick="alert(1)">Hello <b>bold</b> <i>italic</i>' +
      "<script>alert(1)</script>" +
      '<img src="https://evil.test/pixel.png" onerror="alert(2)">' +
      "<svg><script>alert(3)</script></svg>" +
      '<iframe src="https://evil.test/frame"></iframe>' +
      '<a href="javascript:alert(4)">link</a>' +
      "<style>p{background:url(https://evil.test/x)}</style>" +
      "</p>";

    expect(sanitizeRichHtml(html)).toBe("<p>Hello <b>bold</b> <i>italic</i>link</p>");
  });

  test("keeps safe inline formatting and drops unsafe CSS", () => {
    const html =
      '<p style="color:#c2571f;font-size:12px;font-weight:700;background-image:url(https://evil.test/x);position:fixed">' +
      'Safe<span style="font-family:Inter;background:url(javascript:alert(1));color:expression(alert(1))"> text</span>' +
      "</p>";

    const out = sanitizeRichHtml(html);
    expect(out).toContain("Safe");
    expect(out).toContain("font-weight:700");
    expect(out).toContain("font-family:Inter");
    expect(out).toMatch(/color:/);
    expect(out).not.toMatch(/background|position|url\(|expression|javascript:/i);
  });

  test("escapes text and unwraps unknown elements", () => {
    const out = sanitizeRichHtml('<section><p>"A &amp; B" &lt; C</p></section>');
    expect(out).toBe("<p>&quot;A &amp; B&quot; &lt; C</p>");
    expect(out).not.toContain("<section>");
  });

  test("drops active markup before parsing rich text", () => {
    const paragraphs = parseRichText(
      '<p>Hello <b>there</b><img src=x onerror=alert(1)><script>alert(2)</script></p>',
    );
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].runs.map((run) => run.text).join("")).toBe("Hello there");
    expect(paragraphs[0].runs[1].bold).toBe(true);
  });

  test("outside a browser it escapes all markup", () => {
    const parser = globalThis.DOMParser;
    try {
      // @ts-expect-error deliberate removal to exercise the browserless path
      delete globalThis.DOMParser;
      expect(sanitizeRichHtml("<script>alert(1)</script><p>Hi</p>")).toBe(
        "&lt;script&gt;alert(1)&lt;/script&gt;&lt;p&gt;Hi&lt;/p&gt;",
      );
    } finally {
      globalThis.DOMParser = parser;
    }
  });
});
