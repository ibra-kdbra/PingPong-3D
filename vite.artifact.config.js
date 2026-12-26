import react from "@vitejs/plugin-react";
import path from "path";

// One-file build (npm run build:single): the whole game as a single
// self-contained HTML page, every asset inlined, one JS chunk.
export default {
  plugins: [react()],
  define: {
    __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
    // One file has no phone page of its own; pairing sends phones to the site's.
    __PAD_PAGE__: JSON.stringify("https://ibra-kdbra.github.io/PingPong-3D/pad.html"),
  },
  root: "src/",
  publicDir: "../public/",
  base: "./",
  resolve: {
    alias: {
      "three-stdlib": path.resolve(import.meta.dirname, "node_modules/three-stdlib"),
    },
  },
  build: {
    outDir: "../artifact-dist",
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
};
