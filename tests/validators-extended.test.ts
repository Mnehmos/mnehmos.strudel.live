import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema, type PerformancePatch, type PerformanceState } from "@mnehmos/strudel-schemas";
import { applyPerformancePatch, validatePatch } from "@mnehmos/strudel-live-engine";

describe("extended validators", () => {
  it("rejects BPM jumps beyond the configured delta", () => {
    const state = loadTemplate("cold_briefing.json");
    // seed a rollback so destructive op gate doesn't fire instead
    const seeded = applyPerformancePatch(state, {
      type: "performance_patch",
      intent: "seed rollback",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [{ op: "set_gain", track_id: "kick", gain: 0.6 }],
    }).state;

    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "yank bpm to 140",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [{ op: "set_bpm", bpm: 140 }],
    };
    const result = validatePatch(seeded, patch);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("bpm.jump");
  });

  it("blocks destructive ops when no rollback point exists yet", () => {
    const state = loadTemplate("cold_briefing.json");
    expect(state.rollback_points).toHaveLength(0);
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "remove kick before any safety net",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [{ op: "remove_track", track_id: "kick" }],
    };
    const result = validatePatch(state, patch);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("rollback.missing_point");
  });

  it("rejects patches that would exceed the active voice ceiling", () => {
    const state = loadTemplate("acid_glitch_livecode.json");
    const seeded = applyPerformancePatch(state, {
      type: "performance_patch",
      intent: "seed rollback",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [{ op: "set_gain", track_id: "kick_spine", gain: 0.75 }],
    }).state;
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "flood deck with extra tracks",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: Array.from({ length: 8 }, (_, i) => ({
        op: "add_track",
        deck_id: "B",
        track: {
          id: `extra_track_${i}`,
          role: "drums.percussion",
          pattern: "perc*4",
          gain: 0.4,
          muted: false,
          solo: false,
        },
      })) as PerformancePatch["changes"],
    };
    const result = validatePatch(seeded, patch);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("tracks.too_many_active");
  });

  it("rejects unknown samples for drum-style tracks", () => {
    const state = loadTemplate("cold_briefing.json");
    const seeded = applyPerformancePatch(state, {
      type: "performance_patch",
      intent: "seed rollback",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [{ op: "set_gain", track_id: "kick", gain: 0.6 }],
    }).state;
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "load mystery sample",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [{ op: "set_pattern", track_id: "kick", pattern: "totally_unknown_sample*2" }],
    };
    const result = validatePatch(seeded, patch);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("sample.not_allowed");
  });
});

function loadTemplate(name: string): PerformanceState {
  const raw = readFileSync(join(process.cwd(), "templates", name), "utf8");
  return performanceStateSchema.parse(JSON.parse(raw));
}
