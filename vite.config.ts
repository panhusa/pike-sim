import { defineConfig } from "vite";

// Relative base so the build works under /visuals/pike/ as well as at a site root.
// three.js gets its own chunk: it changes far less often than the game, so a game update
// does not make the browser download the library again.
export default defineConfig({
  base: "./",
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/three/")) return "three";
        },
      },
    },
  },
});
