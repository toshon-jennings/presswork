import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { themeBootScript } from "./src/lib/themeBoot";

/** index.html holds this comment; the build puts the pre-paint theme script there. */
const THEME_PLACEHOLDER = "<!-- presswork-theme-boot -->";

export default defineConfig({
  // Relative asset paths so the same build works at a domain root,
  // a GitHub Pages project subpath, or a Cloudflare Pages URL.
  base: "./",
  plugins: [
    react(),
    {
      // The theme script comes from src/lib/themeBoot.ts, so the storage key and
      // the preference order cannot drift from the app.
      name: "presswork-theme-boot",
      transformIndexHtml(html: string) {
        if (!html.includes(THEME_PLACEHOLDER)) {
          throw new Error(`index.html must contain ${THEME_PLACEHOLDER}`);
        }
        return html.replace(THEME_PLACEHOLDER, () => `<script>\n${themeBootScript()}\n    </script>`);
      },
    },
  ],
  server: { host: "127.0.0.1", port: 5173 },
});
