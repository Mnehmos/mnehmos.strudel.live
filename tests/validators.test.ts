import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema, type PerformancePatch } from "@mnehmos/strudel-schemas";
import { applyPerformancePatch, restoreRollbackSnapshot, validatePatch } from "@mnehmos/strudel-live-engine";

describe("patch validators", () => {
  it("accepts a bar-quantized live pattern patch", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "bring in hats before the map reveal",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "add_track",
          deck_id: "A",
          track: {
            id: "hats",
            role: "drums.hats",
            pattern: "hh*8",
            gain: 0.32,
            muted: false,
            solo: false,
          },
        },
      ],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("rejects unsafe raw JavaScript in pattern text", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "attempt raw runtime injection",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "set_pattern",
          track_id: "kick",
          pattern: "bd; eval(fetch('x'))",
        },
      ],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("pattern.eval");
    expect(result.issues.map((issue) => issue.code)).toContain("pattern.fetch");
  });

  it("accepts guarded Strudel expressions for full track-level synthesis chains", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "turn bass into procedural acid",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "set_strudel",
          track_id: "bass_pulse",
          pattern: "f1*16",
          strudel: {
            expression:
              'n(irand(10).sub(7).seg(16)).scale("c:minor").rib(46, 1).s("sawtooth").lpf(200).lpenv(slider(0.5)).lpq(12).distort("2.2:.3")',
          },
          gain: 0.5,
        },
      ],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("rejects host-global access in Strudel expressions", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "attempt raw runtime injection through strudel",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "set_strudel",
          track_id: "bass_pulse",
          strudel: { expression: 'note("d1").s("sawtooth").lpf(window.fetch("x"))' },
        },
      ],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("strudel.fetch");
    expect(result.issues.map((issue) => issue.code)).toContain("strudel.process");
  });

  it("accepts guarded full Strudel programs for top-level helpers and const voices", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "install full Strudel acid program",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "set_strudel_program",
          strudel: {
            mode: "source",
            prelude: "",
            source: [
              "setcpm(33)",
              "register('acidenv', (x, pat) => pat.lpf(100).lpenv(x * 9).lps(.1).lpd(.1).lpq(12))",
              "const bass = n(irand(10).sub(7).seg(16)).scale(\"c:minor\").rib(46, 1).s(\"sawtooth\")",
              "$: bass.acidenv(slider(.5)).distort(\"2.2:.3\")",
              "$: all(x => x.mul(postgain(.9)))",
            ].join("\n"),
          },
        },
      ],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("rejects host-global access in full Strudel programs", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "attempt full program injection",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "set_strudel_program",
          strudel: {
            mode: "source",
            prelude: "",
            source: "setcpm(33)\n$: note(\"d1\").s(\"sawtooth\").lpf(window.fetch(\"x\"))",
          },
        },
      ],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("strudel_program.fetch");
    expect(result.issues.map((issue) => issue.code)).toContain("strudel_program.process");
  });

  it("rejects gain above the live ceiling", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "push kick too hot",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [{ op: "set_gain", track_id: "kick", gain: 0.95 }],
    };

    const result = validatePatch(state, patch);

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("gain.ceiling");
  });

  it("captures rollback before mutating state", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "increase bass pulse",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [{ op: "set_gain", track_id: "bass_pulse", gain: 0.52 }],
    };

    const result = applyPerformancePatch(state, patch);
    const restored = restoreRollbackSnapshot(result.rollback_snapshot);

    expect(result.state.revision).toBe(1);
    expect(result.state.decks.A.tracks.find((track) => track.id === "bass_pulse")?.gain).toBe(0.52);
    expect(restored.revision).toBe(0);
    expect(restored.decks.A.tracks.find((track) => track.id === "bass_pulse")?.gain).toBe(0.45);
  });
});

function loadTemplate(name: string) {
  const raw = readFileSync(join(process.cwd(), "templates", name), "utf8");
  return performanceStateSchema.parse(JSON.parse(raw));
}
