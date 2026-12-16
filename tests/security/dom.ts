import { JSDOM } from "jsdom";

/** Installs the browser DOM APIs the sanitizer uses, for the security tests. */
const dom = new JSDOM("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  DOMParser: dom.window.DOMParser,
  Node: dom.window.Node,
  document: dom.window.document,
});
