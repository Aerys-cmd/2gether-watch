import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Builds the room app into the ASP.NET wwwroot so Kestrel serves it as a static asset.
// File names are fixed (no hash) because the Razor page cache-busts them itself
// with asp-append-version.
export default defineConfig({
  plugins: [svelte()],
  build: {
    outDir: "../wwwroot/app",
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
    rollupOptions: {
      input: { room: "src/room/main.ts" },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "[name][extname]",
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
