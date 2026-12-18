/**
 * The static What's new page and the in-app window must both match the shared
 * content in src/content/whatsNew.ts exactly: same wording, punctuation, entry
 * order, and updated date.
 *
 * The in-app window renders from the shared module. The static page is plain
 * HTML, so this test fails when it drifts from the shared module.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { WHATS_NEW_ENTRIES, WHATS_NEW_UPDATED } from "../src/content/whatsNew";
import { InfoDialog } from "../src/components/InfoDialogs";

/** Collapse only HTML line-wrapping whitespace. Punctuation and words stay as written. */
const collapseHtmlWhitespace = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

interface Entry {
  date: string;
  title: string;
  items: string[];
}

function pageEntries(): { updated: string; entries: Entry[] } {
  const html = readFileSync("public/whats-new.html", "utf8");
  const doc = new JSDOM(html).window.document;
  const entries = [...doc.querySelectorAll("section.entry")].map((section) => ({
    date: collapseHtmlWhitespace(section.querySelector(".entry-date")?.textContent),
    title: collapseHtmlWhitespace(section.querySelector("h2")?.textContent),
    items: [...section.querySelectorAll("ul li")].map((li) => collapseHtmlWhitespace(li.textContent)),
  }));
  const updated = collapseHtmlWhitespace(doc.querySelector(".meta")?.textContent).replace(/^Updated\s+/i, "");
  return { updated, entries };
}

function dialogEntries(): { updated: string; entries: Entry[] } {
  const html = renderToStaticMarkup(createElement(InfoDialog, { kind: "whatsNew", onClose: () => {} }));
  const doc = new JSDOM(html).window.document;
  const entries = [...doc.querySelectorAll("section.info-entry")].map((section) => ({
    date: collapseHtmlWhitespace(section.querySelector(".info-date")?.textContent),
    title: collapseHtmlWhitespace(section.querySelector("h3")?.textContent),
    items: [...section.querySelectorAll("ul li")].map((li) => collapseHtmlWhitespace(li.textContent)),
  }));
  const updated = collapseHtmlWhitespace(doc.querySelector(".modal-head p")?.textContent).replace(/^Updated\s+/i, "");
  return { updated, entries };
}

describe("What's new stays in sync", () => {
  test("the static page matches the shared entries in wording and order", () => {
    const page = pageEntries();
    expect(page.entries.length).toBeGreaterThan(0);
    expect(page.entries).toEqual(WHATS_NEW_ENTRIES);
  });

  test("the in-app window matches the shared entries in wording and order", () => {
    expect(dialogEntries().entries).toEqual(WHATS_NEW_ENTRIES);
  });

  test("the static page and the in-app window show the shared updated date", () => {
    expect(pageEntries().updated).toBe(WHATS_NEW_UPDATED);
    expect(dialogEntries().updated).toBe(WHATS_NEW_UPDATED);
  });

  test("the in-app window has no hardcoded copy of the entries", () => {
    const source = readFileSync("src/components/InfoDialogs.tsx", "utf8");
    for (const entry of WHATS_NEW_ENTRIES) {
      expect(source).not.toContain(entry.title);
      for (const item of entry.items) expect(source).not.toContain(item);
    }
  });
});
