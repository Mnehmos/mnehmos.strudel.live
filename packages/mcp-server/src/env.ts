import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Minimal .env loader to avoid a dotenv dependency.
 * Only loads keys that are not already set in process.env.
 * Server-side only — never imported by browser apps.
 */
export function loadDotEnv(filePath = resolve(process.cwd(), ".env")): Record<string, string> {
  if (!existsSync(filePath)) {
    return {};
  }
  const text = readFileSync(filePath, "utf8");
  const out: Record<string, string> = {};

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex < 1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
  return out;
}
