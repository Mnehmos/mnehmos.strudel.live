import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema } from "@mnehmos/strudel-schemas";
import { buildLiveStatePacket, compilePerformanceState, resolveApplyPoint } from "@mnehmos/strudel-live-engine";

describe("live host protocol", () => {
  it("describes current live state without making the LLM the clock", () => {
    const state = loadTemplate("cold_briefing.json");
    state.transport.status = "playing";
    state.transport.bar = 17;
    state.transport.beat = 3;

    const packet = buildLiveStatePacket(state, 15);

    expect(packet.transport).toBe("playing");
    expect(packet.bar).toBe(17);
    expect(packet.beat).toBe(3);
    expect(packet.current_scene).toBe("cold_briefing");
    expect(packet.next_cue_in_seconds).toBe(3);
    expect(packet.safe_apply_points).toContain("next_bar");
  });

  it("resolves patches to musical boundaries", () => {
    const state = loadTemplate("cold_briefing.json");
    state.transport.bar = 17;
    state.transport.beat = 4;

    expect(resolveApplyPoint(state, "next_beat")).toMatchObject({ bar: 18, beat: 1 });
    expect(resolveApplyPoint(state, "next_bar")).toMatchObject({ bar: 18, beat: 1 });
    expect(resolveApplyPoint(state, "next_4_bars")).toMatchObject({ bar: 21, beat: 1 });
  });

  it("uses full_sync commands as inspectable host input", () => {
    const state = loadTemplate("cold_briefing.json");
    const command = compilePerformanceState(state);

    expect(command.type).toBe("full_sync");
    expect(command.source).toContain("// Deck A: cold_briefing");
    expect(command.source).not.toContain("eval(");
  });
});

function loadTemplate(name: string) {
  const raw = readFileSync(join(process.cwd(), "templates", name), "utf8");
  return performanceStateSchema.parse(JSON.parse(raw));
}
