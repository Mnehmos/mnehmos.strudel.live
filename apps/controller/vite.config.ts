import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@mnehmos/strudel-schemas": fileURLToPath(new URL("../../packages/schemas/src/index.ts", import.meta.url)),
      "@mnehmos/strudel-live-engine": fileURLToPath(new URL("../../packages/live-engine/src/index.ts", import.meta.url)),
    },
  },
});
