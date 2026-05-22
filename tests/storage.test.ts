import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema } from "@mnehmos/strudel-schemas";
import { SqliteSessionStore } from "@mnehmos/strudel-storage";

describe("sqlite session store", () => {
  it("creates and reloads a performance session", () => {
    const dbPath = join(process.cwd(), "data", "test-session.sqlite");
    rmSync(dbPath, { force: true });
    const store = new SqliteSessionStore(dbPath);
    const state = performanceStateSchema.parse({
      session_id: "test_session",
      bpm: 92,
      meter: "4/4",
      key: "D minor",
      style: "cold_briefing",
      decks: {
        A: { scene: "cold_briefing", tracks: [] },
        B: { scene: "empty", tracks: [] },
      },
    });

    store.createSession(state);
    const loaded = store.loadState("test_session");
    store.close();

    expect(loaded?.session_id).toBe("test_session");
    expect(loaded?.bpm).toBe(92);
  });
});

