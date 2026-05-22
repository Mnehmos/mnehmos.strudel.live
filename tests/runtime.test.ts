import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SqliteSessionStore } from "@mnehmos/strudel-storage";
import { LiveToolRuntime } from "../packages/mcp-server/src/runtime.js";
import type { TtsClient } from "@mnehmos/strudel-speech";
import { estimateDurationSeconds } from "@mnehmos/strudel-speech";
import { formatToolError, formatToolResult, invokeTool, toolCatalog } from "../packages/mcp-server/src/tools.js";

class CapturingSink {
  public commands: unknown[] = [];
  broadcast(command: unknown) {
    this.commands.push(command);
  }
}

class MockTtsClient implements TtsClient {
  async synthesize(input: Parameters<TtsClient["synthesize"]>[0]) {
    return {
      audio: new Uint8Array([0, 0, 0, 0]),
      durationSecondsEstimate: estimateDurationSeconds(input.text),
    };
  }
}

const templatesDir = join(process.cwd(), "templates");
const examplesDir = join(process.cwd(), "examples");

describe("LiveToolRuntime end-to-end flows", () => {
  let dataDir: string;
  let speechDir: string;
  let dbPath: string;
  let store: SqliteSessionStore;
  let sink: CapturingSink;
  let runtime: LiveToolRuntime;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "strudel-runtime-"));
    speechDir = join(dataDir, "speech");
    dbPath = join(dataDir, "test.sqlite");
    store = new SqliteSessionStore(dbPath);
    sink = new CapturingSink();
    runtime = new LiveToolRuntime({
      store,
      host: sink,
      templatesDir,
      examplesDir,
      ttsClient: new MockTtsClient(),
      speechOutputDir: speechDir,
    });
  });

  afterEach(() => {
    store.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("MCP tool schemas validate as JSON schemas with object type and action enum", () => {
    for (const tool of toolCatalog) {
      expect(tool.inputSchema).toMatchObject({ type: "object" });
      const action = (tool.inputSchema.properties as Record<string, unknown>).action;
      expect(action).toMatchObject({ type: "string" });
      expect((action as { enum?: string[] }).enum?.length).toBeGreaterThan(0);
    }
  });

  it("rejects unknown actions before mutating state", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });

    await expect(
      invokeTool(runtime, {
        tool: "track_manage",
        args: { action: "not_real", track_id: "kick" },
      }),
    ).rejects.toThrow(/allowed/);
  });

  it("creates a session from a template, applies a patch, and rolls back", async () => {
    const state = await invokeTool(runtime, {
      tool: "session_manage",
      args: { action: "create", template: "cold_briefing" },
    });
    expect(state).toMatchObject({ session_id: "cold_briefing_template", revision: 0 });

    const applied = (await invokeTool(runtime, {
      tool: "patch_manage",
      args: {
        action: "apply",
        patch: {
          type: "performance_patch",
          intent: "drop kick gain a touch",
          apply_at: "next_bar",
          requested_by: "human",
          changes: [{ op: "set_gain", track_id: "kick", gain: 0.6 }],
        },
      },
    })) as { state: { revision: number }; rollback_snapshot_id: string; commands: { type: string }[] };

    expect(applied.state.revision).toBe(1);
    expect(applied.commands.some((c) => c.type === "set_gain")).toBe(true);

    const rolled = (await invokeTool(runtime, {
      tool: "patch_manage",
      args: { action: "rollback" },
    })) as { revision: number };
    expect(rolled.revision).toBe(0);
  });

  it("applies compact track batches for rapid DJ edits", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });

    const applied = (await invokeTool(runtime, {
      tool: "track_manage",
      args: {
        action: "batch",
        mode: "apply",
        intent: "rapid gain and mute pass",
        apply_at: "next_bar",
        changes: [
          { action: "set_gain", track_id: "kick", gain: 0.55 },
          { action: "mute", track_id: "drone" },
        ],
      },
    })) as { state: { decks: { A: { tracks: Array<{ id: string; gain: number; muted: boolean }> } } }; commands: unknown[] };

    const tracks = applied.state.decks.A.tracks;
    expect(tracks.find((track) => track.id === "kick")?.gain).toBe(0.55);
    expect(tracks.find((track) => track.id === "drone")?.muted).toBe(true);
    expect(applied.commands.length).toBeGreaterThan(0);
  });

  it("wraps quick patch changes without requiring full patch boilerplate", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });

    const queued = (await invokeTool(runtime, {
      tool: "patch_manage",
      args: {
        action: "quick_queue",
        intent: "queue acid lift",
        apply_at: "next_bar",
        changes: [{ op: "set_gain", track_id: "bass_pulse", gain: 0.62 }],
      },
    })) as { ok: boolean; queued_patch_id: string };

    expect(queued.ok).toBe(true);
    expect(queued.queued_patch_id).toMatch(/^patch_/);
  });

  it("formats transport results compactly and errors with actionable metadata", async () => {
    const state = await invokeTool(runtime, {
      tool: "session_manage",
      args: { action: "create", template: "cold_briefing" },
    });

    const compact = formatToolResult("session_manage", "create", state) as Record<string, unknown>;
    expect(compact).toMatchObject({ ok: true, tool: "session_manage", action: "create", session: "cold_briefing_template" });
    expect(compact.decks).toBeUndefined();

    const error = formatToolError("track_manage", "not_real", new Error("Unknown track_manage action \"not_real\"; allowed: add"));
    expect(error).toMatchObject({
      ok: false,
      tool: "track_manage",
      action: "not_real",
      error: { code: "bad_action" },
      hint: "Use the tool schema action enum.",
    });
  });

  it("rejects raw JS in patterns and records the rejection", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });
    const result = (await invokeTool(runtime, {
      tool: "patch_manage",
      args: {
        action: "propose",
        patch: {
          type: "performance_patch",
          intent: "smuggle eval",
          apply_at: "next_bar",
          requested_by: "llm",
          changes: [{ op: "set_pattern", track_id: "kick", pattern: "bd; eval(fetch('x'))" }],
        },
      },
    })) as { ok: boolean; issues: Array<{ code: string }> };
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("pattern.eval");
  });

  it("panics mute all tracks and forces safe mode + emits a panic host command", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "war_room_escalation" } });
    const result = (await invokeTool(runtime, {
      tool: "performance_manage",
      args: { action: "panic", reason: "test panic" },
    })) as { state: { safe_mode: { enabled: boolean }; decks: { A: { tracks: { muted: boolean }[] } } } };

    expect(result.state.safe_mode.enabled).toBe(true);
    for (const t of result.state.decks.A.tracks) {
      expect(t.muted).toBe(true);
    }
    const panicCommand = sink.commands.find((c) => (c as { type: string }).type === "panic");
    expect(panicCommand).toBeDefined();
  });

  it("sets a full Strudel program through performance_manage", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });

    const state = (await invokeTool(runtime, {
      tool: "performance_manage",
      args: {
        action: "set_strudel_program",
        apply_at: "next_bar",
        strudel: {
          mode: "source",
          prelude: "",
          source: "setcpm(23)\nconst bass = note(\"d1\").s(\"sawtooth\")\n$: bass.lpf(200)",
        },
      },
    })) as { strudel: { mode: string; source: string }; revision: number };

    expect(state.strudel.mode).toBe("source");
    expect(state.strudel.source).toContain("const bass");
    expect(sink.commands.some((c) => typeof c === "object" && c !== null && (c as { type?: string }).type === "full_sync")).toBe(true);
  });

  it("blocks destructive ops in safe mode and reports inspectable issues", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });
    // seed a rollback so destructive ops would normally be allowed
    await invokeTool(runtime, {
      tool: "patch_manage",
      args: {
        action: "apply",
        patch: {
          type: "performance_patch",
          intent: "seed",
          apply_at: "next_bar",
          requested_by: "human",
          changes: [{ op: "set_gain", track_id: "kick", gain: 0.6 }],
        },
      },
    });
    await invokeTool(runtime, {
      tool: "performance_manage",
      args: { action: "set_safe_mode", enabled: true, reason: "rehearsal" },
    });

    const result = (await invokeTool(runtime, {
      tool: "patch_manage",
      args: {
        action: "validate",
        patch: {
          type: "performance_patch",
          intent: "remove kick mid-show",
          apply_at: "next_bar",
          requested_by: "llm",
          changes: [{ op: "remove_track", track_id: "kick" }],
        },
      },
    })) as { ok: boolean; issues: Array<{ code: string }> };
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("safe_mode.blocked");
  });

  it("imports a music_plan.json and proposes section/bpm patches", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });
    const result = (await invokeTool(runtime, {
      tool: "cue_manage",
      args: { action: "import_music_plan", example: "myanmar_junta_21" },
    })) as { plan: { video_id: string }; proposed_patches: unknown[]; state: { cues: { label: string }[] } };

    expect(result.plan.video_id).toBe("myanmar_junta_21");
    expect(result.proposed_patches.length).toBeGreaterThan(0);
    const cueLabels = result.state.cues.map((c) => c.label);
    expect(cueLabels).toContain("map_arrows_begin");
    expect(cueLabels).toContain("regional_implication");
  });

  it("synthesizes speech via mock TTS, persists manifest, and schedules a host command", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });

    const intent = {
      id: "dubstep_tutorial_intro",
      text: "First, take a tight kick and let the bass answer it.",
      voice: "coral",
      model: "gpt-4o-mini-tts",
      instructions: "Energetic UK bass-music tutorial narrator. Short, clear, excited, not shouty.",
      apply_at: "next_bar",
      gain: 0.55,
      duck_music: true,
      duck_depth: 0.55,
      max_duration_seconds: 8,
      disclosure: "AI-generated voice",
      requested_by: "human",
    };

    const manifest = (await invokeTool(runtime, {
      tool: "speech_manage",
      args: { action: "synthesize", intent },
    })) as { speech_id: string; output_path: string };
    expect(manifest.speech_id).toBe("dubstep_tutorial_intro");

    const scheduled = (await invokeTool(runtime, {
      tool: "speech_manage",
      args: { action: "schedule", speech_id: manifest.speech_id, apply_at: "next_bar" },
    })) as { type: string; manifest: { speech_id: string } };
    expect(scheduled.type).toBe("schedule_speech");
    expect(scheduled.manifest.speech_id).toBe("dubstep_tutorial_intro");

    const speechCommand = sink.commands.find((c) => (c as { type: string }).type === "schedule_speech");
    expect(speechCommand).toBeDefined();
  });

  it("rejects speech synthesis when disclosure is missing", async () => {
    await invokeTool(runtime, { tool: "session_manage", args: { action: "create", template: "cold_briefing" } });
    await expect(
      invokeTool(runtime, {
        tool: "speech_manage",
        args: {
          action: "synthesize",
          intent: {
            id: "missing_disclosure",
            text: "Hello",
            disclosure: "",
            max_duration_seconds: 5,
            gain: 0.5,
            duck_music: true,
            duck_depth: 0.4,
          },
        },
      }),
    ).rejects.toThrow(/disclosure/);
  });
});
