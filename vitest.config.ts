import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@mnehmos/strudel-schemas": fileURLToPath(new URL("./packages/schemas/src/index.ts", import.meta.url)),
      "@mnehmos/strudel-live-engine": fileURLToPath(new URL("./packages/live-engine/src/index.ts", import.meta.url)),
      "@mnehmos/strudel-storage": fileURLToPath(new URL("./packages/storage/src/index.ts", import.meta.url)),
      "@mnehmos/strudel-speech": fileURLToPath(new URL("./packages/speech/src/index.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
