import { createReadStream, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Connect, type ViteDevServer } from "vite";

const speechRoot = resolve(__dirname, "../../data/recordings/speech");

export default defineConfig({
  resolve: {
    alias: {
      "@mnehmos/strudel-schemas": fileURLToPath(new URL("../../packages/schemas/src/index.ts", import.meta.url)),
      "@mnehmos/strudel-live-engine": fileURLToPath(new URL("../../packages/live-engine/src/index.ts", import.meta.url)),
    },
  },
  plugins: [
    {
      name: "mnehmos-speech-static",
      configureServer(server: ViteDevServer) {
        server.middlewares.use("/speech", (req: Connect.IncomingMessage, res, _next) => {
          const url = req.url ?? "";
          const cleanPath = url.split("?")[0] ?? "";
          const segments = cleanPath.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
          if (segments.length < 1) {
            res.statusCode = 404;
            res.end("speech path requires {session}/{file} or {file}");
            return;
          }
          if (segments.some((s) => s.includes("..") || s.includes("\\"))) {
            res.statusCode = 400;
            res.end("invalid path");
            return;
          }
          const candidates = [join(speechRoot, ...segments)];
          if (segments.length === 1) {
            // Allow flat fallback (legacy)
            candidates.push(join(speechRoot, segments[0]!));
          }
          for (const file of candidates) {
            try {
              const stats = statSync(file);
              if (!stats.isFile()) continue;
              res.setHeader("Content-Type", contentTypeForExtension(file));
              res.setHeader("Content-Length", String(stats.size));
              createReadStream(file).pipe(res);
              return;
            } catch {
              // try next candidate
            }
          }
          res.statusCode = 404;
          res.end("speech artifact not found");
        });
      },
    },
  ],
});

function contentTypeForExtension(file: string): string {
  if (file.endsWith(".wav")) return "audio/wav";
  if (file.endsWith(".mp3")) return "audio/mpeg";
  if (file.endsWith(".opus")) return "audio/ogg";
  if (file.endsWith(".aac")) return "audio/aac";
  if (file.endsWith(".flac")) return "audio/flac";
  return "application/octet-stream";
}
