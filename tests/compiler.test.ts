import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema, type PerformanceState, type Track } from "@mnehmos/strudel-schemas";
import { compilePerformanceState, compileTrackExpression, toStrudelSource } from "@mnehmos/strudel-live-engine";

describe("strudel compiler", () => {
  it("lowers a validated sample track into a narrow Strudel expression", () => {
    const state = loadTemplate("cold_briefing.json");
    const kick = state.decks.A.tracks.find((track) => track.id === "kick");

    expect(kick).toBeDefined();
    expect(compileTrackExpression(kick!)).toBe('s("bd*2").gain(0.72)');
  });

  it("compiles full performance state into host commands and preview source", () => {
    const state = loadTemplate("cold_briefing.json");
    const command = compilePerformanceState(state);
    const source = toStrudelSource(state);

    expect(command.type).toBe("full_sync");
    expect(command.cpm).toBe(23);
    expect(command.tracks.map((track) => track.id)).toEqual(["kick", "bass_pulse", "drone"]);
    expect(source).toContain("setcpm(23)");
    expect(source).toContain('$: note("d1 ~ d1 ~").s("sawtooth").gain(0.45)');
  });

  it("compiles duck controller lanes as zero-gain control signals", () => {
    const state = loadTemplate("acid_glitch_livecode.json");
    const duck = state.decks.A.tracks.find((track) => track.id === "duck_controller");

    expect(duck).toBeDefined();
    expect(compileTrackExpression(duck!)).toContain(".gain(0).duckorbit");
  });

  it("passes explicit Strudel track expressions through to @strudel/web source", () => {
    const track: Track = {
      id: "acid_line",
      role: "bass.pulse",
      pattern: "f1*16",
      gain: 0.5,
      muted: false,
      solo: false,
      strudel: {
        expression: 'n(irand(10).sub(7).seg(16)).scale("c:minor").rib(46, 1).s("sawtooth").lpf(200).lpenv(slider(0.5)).lpq(12).distort("2.2:.3")',
      },
    };

    expect(compileTrackExpression(track)).toBe(
      'n(irand(10).sub(7).seg(16)).scale("c:minor").rib(46, 1).s("sawtooth").lpf(200).lpenv(slider(0.5)).lpq(12).distort("2.2:.3").gain(0.5)',
    );
  });

  it("includes Strudel preludes before compiled track lines", () => {
    const state = loadTemplate("cold_briefing.json") as PerformanceState;
    state.strudel = {
      mode: "tracks",
      prelude: "register('acidenv', (x, pat) => pat.lpf(100).lpenv(x * 9).lpq(12))",
    };

    const source = toStrudelSource(state);

    expect(source).toContain("// Strudel prelude");
    expect(source).toContain("register('acidenv'");
    expect(source.indexOf("register('acidenv'")).toBeLessThan(source.indexOf("// Deck A"));
  });

  it("uses source mode as the complete Strudel program", () => {
    const state = loadTemplate("cold_briefing.json") as PerformanceState;
    state.strudel = {
      mode: "source",
      prelude: "",
      source: "setcpm(33)\nconst bass = note(\"d1\").s(\"sawtooth\")\n$: bass.lpf(200)",
    };

    expect(toStrudelSource(state)).toBe("setcpm(33)\nconst bass = note(\"d1\").s(\"sawtooth\")\n$: bass.lpf(200)");
  });
});

function loadTemplate(name: string) {
  const raw = readFileSync(join(process.cwd(), "templates", name), "utf8");
  return performanceStateSchema.parse(JSON.parse(raw));
}
