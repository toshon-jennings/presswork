import { createHash } from "node:crypto";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { themeBootScript } from "./src/lib/themeBoot";

/** index.html holds this comment; the build puts the pre-paint theme script there. */
const THEME_PLACEHOLDER = "<!-- presswork-theme-boot -->";
/** index.html holds this comment; the build puts the CSP meta tag there. */
const CSP_PLACEHOLDER = "<!-- presswork-csp -->";

/** The hash of one inline script's text, in the form a CSP source list wants. */
function scriptHash(text: string): string {
  return `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
}

/**
 * The CSP meta policy. Every inline script in the final HTML is hashed, so
 * the pre-paint theme script and any inline script the dev server adds are
 * allowed without 'unsafe-inline'. frame-ancestors is left to the host header
 * in public/_headers because a meta tag cannot set it.
 */
function cspContent(html: string): string {
  const hashes = new Set<string>();
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attributes = match[1];
    const body = match[2];
    if (/\bsrc\s*=/i.test(attributes)) continue;
    if (body.length > 0) hashes.add(scriptHash(body));
  }
  const scriptSrc = ["'self'", ...hashes].join(" ");
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; ");
}

export default defineConfig({
  // Relative asset paths so the same build works at a domain root,
  // a GitHub Pages project subpath, or a Cloudflare Pages URL.
  base: "./",
  plugins: [
    react(),
    {
      // The theme script comes from src/lib/themeBoot.ts, so the storage key and
      // the preference order cannot drift from the app. This runs after Vite's
      // own HTML transforms so the CSP hash covers every inline script in the
      // final document, including the dev server's React refresh preamble.
      name: "presswork-theme-and-csp",
      transformIndexHtml: {
        order: "post",
        handler(html: string) {
          if (!html.includes(THEME_PLACEHOLDER)) {
            throw new Error(`index.html must contain ${THEME_PLACEHOLDER}`);
          }
          if (!html.includes(CSP_PLACEHOLDER)) {
            throw new Error(`index.html must contain ${CSP_PLACEHOLDER}`);
          }
          const withTheme = html.replace(THEME_PLACEHOLDER, () => `<script>\n${themeBootScript()}\n    </script>`);
          const meta = `<meta http-equiv="Content-Security-Policy" content="${cspContent(withTheme)}" />`;
          return withTheme.replace(CSP_PLACEHOLDER, () => meta);
        },
      },
    },
  ],
  server: { host: "127.0.0.1", port: 5173 },
});
