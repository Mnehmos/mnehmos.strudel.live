import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema, type PerformancePatch, type PerformanceState } from "@mnehmos/strudel-schemas";
import {
  advanceClock,
  applyPerformancePatch,
  buildLiveStatePacket,
  buildQueuedPatch,
  enqueuePatch,
  isPatchReadyToApply,
  resolveApplyPoint,
} from "@mnehmos/strudel-live-engine";

describe("scheduler", () => {
  it("resolves musical boundaries from current transport position", () => {
    const state = loadTemplate("cold_briefing.json");
    state.transport.bar = 17;
    state.transport.beat = 3;

    expect(resolveApplyPoint(state, "next_beat")).toMatchObject({ bar: 17, beat: 4, beats_until_apply: 1 });
    expect(resolveApplyPoint(state, "next_bar")).toMatchObject({ bar: 18, beat: 1, beats_until_apply: 2 });
    expect(resolveApplyPoint(state, "next_4_bars")).toMatchObject({ bar: 21, beat: 1 });
    expect(resolveApplyPoint(state, "next_phrase")).toMatchObject({ bar: 25, beat: 1 });
    expect(resolveApplyPoint(state, "immediate")).toMatchObject({ bar: 17, beat: 3, beats_until_apply: 0 });
  });

  it("advances clock across bar and phrase boundaries", () => {
    const state = loadTemplate("cold_briefing.json");
    state.transport.bar = 1;
    state.transport.beat = 4;
    state.transport.phrase = 1;

    const tick = advanceClock(state, 1);
    expect(tick).toMatchObject({ bar: 2, beat: 1, bar_rolled: true });

    state.transport.bar = 8;
    state.transport.beat = 4;
    const phraseTick = advanceClock(state, 1);
    expect(phraseTick).toMatchObject({ bar: 9, beat: 1, phrase: 2, phrase_rolled: true });
  });

  it("flags missed apply windows", () => {
    const state = loadTemplate("cold_briefing.json");
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "hats",
      apply_at: "next_bar",
      requested_by: "llm",
      changes: [
        {
          op: "add_track",
          deck_id: "A",
          track: { id: "hats", role: "drums.hats", pattern: "hh*4", gain: 0.3, muted: false, solo: false },
        },
      ],
    };
    state.transport.bar = 4;
    state.transport.beat = 4;
    const queued = buildQueuedPatch(state, patch);
    expect(queued.target_bar).toBe(5);

    // Advance state way past the target
    const advanced = structuredClone(state) as PerformanceState;
    advanced.transport.bar = 10;
    advanced.transport.beat = 2;
    const result = isPatchReadyToApply(advanced, queued);
    expect(result.missed_window).toBe(true);
    expect(result.ready).toBe(false);
  });

  it("enqueues a validated patch and exposes it in the live state packet", () => {
    const state = applyPerformancePatch(loadTemplate("cold_briefing.json"), {
      type: "performance_patch",
      intent: "seed rollback so destructive ops are allowed",
      apply_at: "next_bar",
      requested_by: "human",
      changes: [{ op: "set_gain", track_id: "kick", gain: 0.6 }],
    }).state;

    const { state: next, queued, issues } = enqueuePatch(state, {
      type: "performance_patch",
      intent: "queue a future hats change",
      apply_at: "next_4_bars",
      requested_by: "llm",
      changes: [{ op: "set_gain", track_id: "kick", gain: 0.55 }],
    });

    expect(issues).toEqual([]);
    expect(queued.status).toBe("pending");
    expect(next.queued_patches).toHaveLength(1);

    const packet = buildLiveStatePacket(next);
    expect(packet.queued_patches[0]?.patch_id).toBe(queued.patch_id);
    expect(packet.safe_apply_points).toContain("next_4_bars");
  });
});

function loadTemplate(name: string): PerformanceState {
  const raw = readFileSync(join(process.cwd(), "templates", name), "utf8");
  return performanceStateSchema.parse(JSON.parse(raw));
}
