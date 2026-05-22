import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema, type PerformancePatch, type PerformanceState } from "@mnehmos/strudel-schemas";
import { compilePatchChanges, compilePerformanceState } from "@mnehmos/strudel-live-engine";

describe("host command compilation", () => {
  it("compiles a set_pattern + set_gain patch into typed host commands", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "tighten kick and lower bass",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [
        { op: "set_pattern", track_id: "kick", pattern: "bd*4", gain: 0.6 },
        { op: "set_gain", track_id: "bass_pulse", gain: 0.4 },
      ],
    };

    const commands = compilePatchChanges(state, patch);
    expect(commands).toHaveLength(2);
    expect(commands[0]).toMatchObject({ type: "set_pattern", track_id: "kick", pattern: "bd*4", gain: 0.6 });
    expect(commands[1]).toMatchObject({ type: "set_gain", track_id: "bass_pulse", gain: 0.4 });
    for (const command of commands) {
      expect(command.apply_at).toBe("next_bar");
    }
  });

  it("compiles set_strudel patches into replace_track commands with full Strudel expressions", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "replace bass compiler shorthand with full Strudel acid chain",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [
        {
          op: "set_strudel",
          track_id: "bass_pulse",
          strudel: {
            expression: 'note("d1 d1 f1 d1").s("sawtooth").lpf(180).lpq(12).distort("2.2:.3")',
          },
          gain: 0.42,
        },
      ],
    };

    const commands = compilePatchChanges(state, patch);

    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ type: "replace_track", track: { id: "bass_pulse" } });
    expect(commands[0]).toHaveProperty(
      "track.expression",
      'note("d1 d1 f1 d1").s("sawtooth").lpf(180).lpq(12).distort("2.2:.3").gain(0.42)',
    );
  });

  it("includes meter, master_gain, and scene map in full_sync output", () => {
    const state = loadTemplate("acid_glitch_livecode.json");
    const sync = compilePerformanceState(state);
    expect(sync.type).toBe("full_sync");
    if (sync.type !== "full_sync") return;
    expect(sync.meter).toBe(state.meter);
    expect(sync.master_gain).toBe(state.master_gain);
    expect(sync.scene.A).toBe(state.decks.A.scene);
    expect(sync.tracks.map((t) => t.id)).toContain("kick_spine");
    expect(sync.source).not.toContain("eval(");
  });

  it("emits transport host commands without leaking arbitrary JS", () => {
    const state = loadTemplate("cold_briefing.json");
    const sync = compilePerformanceState(state);
    if (sync.type !== "full_sync") throw new Error("expected full_sync");
    for (const track of sync.tracks) {
      expect(track.expression).not.toContain("eval(");
      expect(track.expression).not.toContain("fetch(");
      expect(track.expression).not.toContain("import(");
    }
  });
});

function loadTemplate(name: string): PerformanceState {
  const raw = readFileSync(join(process.cwd(), "templates", name), "utf8");
  return performanceStateSchema.parse(JSON.parse(raw));
}
