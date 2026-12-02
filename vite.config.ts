import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Relative asset paths so the same build works at a domain root,
  // a GitHub Pages project subpath, or a Cloudflare Pages URL.
  base: "./",
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5173 },
});
