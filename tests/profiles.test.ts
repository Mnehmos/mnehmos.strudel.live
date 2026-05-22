import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { performanceStateSchema, type PerformanceState } from "@mnehmos/strudel-schemas";
import { compilePerformanceState, validatePatch } from "@mnehmos/strudel-live-engine";

const templatesDir = join(process.cwd(), "templates");
const allTemplates = readdirSync(templatesDir)
  .filter((f) => f.endsWith(".json") && f !== "style_recipes.json");

describe("profile templates", () => {
  for (const file of allTemplates) {
    it(`${file} parses as a valid performance state`, () => {
      const raw = readFileSync(join(templatesDir, file), "utf8");
      const state = performanceStateSchema.parse(JSON.parse(raw));
      expect(state.session_id).toMatch(/^[a-z][a-z0-9_-]*$/);
      expect(state.bpm).toBeGreaterThanOrEqual(40);
      expect(state.bpm).toBeLessThanOrEqual(180);
    });

    it(`${file} compiles to host commands without leaking JS`, () => {
      const raw = readFileSync(join(templatesDir, file), "utf8");
      const state = performanceStateSchema.parse(JSON.parse(raw)) as PerformanceState;
      const sync = compilePerformanceState(state);
      if (sync.type !== "full_sync") throw new Error("expected full_sync");
      for (const track of sync.tracks) {
        expect(track.expression).not.toContain("eval(");
        expect(track.expression).not.toContain("fetch(");
        expect(track.expression).not.toContain("import(");
      }
    });

    it(`${file} passes a noop self-validation`, () => {
      const raw = readFileSync(join(templatesDir, file), "utf8");
      const state = performanceStateSchema.parse(JSON.parse(raw));
      // synthetic patch: bump bpm by 0 — exercises the validator on every track's pattern
      const result = validatePatch(state, {
        type: "performance_patch",
        intent: "self-check",
        apply_at: "next_bar",
        requested_by: "system",
        changes: [{ op: "set_bpm", bpm: state.bpm }],
      });
      // BPM=BPM passes range and delta checks. Destructive-gate may complain if no rollback,
      // but set_bpm is destructive — so check the issue codes for our self-check are minimal.
      const fatalIssues = result.issues.filter((i) =>
        [
          "pattern.eval",
          "pattern.fetch",
          "strudel.eval",
          "strudel.fetch",
          "strudel.process",
          "strudel.root",
          "strudel_program.eval",
          "strudel_program.fetch",
          "strudel_program.process",
          "strudel_program.root",
          "sample.not_allowed",
          "gain.ceiling",
          "master_gain.ceiling",
        ].includes(i.code),
      );
      expect(fatalIssues).toEqual([]);
    });
  }
});
