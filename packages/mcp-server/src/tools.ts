import type { LiveToolRuntime } from "./runtime.js";

export type ToolName =
  | "session_manage"
  | "performance_manage"
  | "deck_manage"
  | "track_manage"
  | "cue_manage"
  | "patch_manage"
  | "speech_manage"
  | "render_manage"
  | "observe_live_state";

export interface ToolDescriptor {
  name: ToolName;
  description: string;
  actions: readonly string[];
  inputSchema: Record<string, unknown>;
}

const sessionActions = ["create", "open", "save", "list", "close", "snapshot", "restore", "load_template"] as const;
const performanceActions = [
  "play",
  "stop",
  "pause",
  "resume",
  "panic",
  "set_safe_mode",
  "set_strudel_program",
  "clear_strudel_program",
] as const;
const deckActions = ["load_scene", "mute", "solo", "set_gain"] as const;
const trackActions = ["add", "remove", "set_pattern", "set_strudel", "set_gain", "mute", "unmute", "solo", "unsolo"] as const;
const cueActions = ["import_music_plan", "fire_cue", "list_cues"] as const;
const patchActions = [
  "propose",
  "validate",
  "preview",
  "apply",
  "batch_apply",
  "rollback",
  "list_queue",
  "flush_queue",
] as const;
const speechActions = [
  "propose",
  "validate",
  "synthesize",
  "batch_synthesize",
  "schedule",
  "play",
  "play_now",
  "mute",
  "list",
  "rollback",
] as const;
const renderActions = ["record_master", "export_manifest", "mux_with_video"] as const;
const observeActions = ["read", "compiled"] as const;

export const toolCatalog: readonly ToolDescriptor[] = [
  {
    name: "session_manage",
    description: "Create, open, save, list, close, snapshot, and restore live performance sessions.",
    actions: sessionActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: sessionActions },
        session_id: { type: "string" },
        template: { type: "string", description: "Template name (e.g. cold_briefing)" },
        state: { type: "object", description: "Optional inline performance state to use when action=create" },
        reason: { type: "string" },
        snapshot_id: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "performance_manage",
    description: "Control transport, panic, and safe mode for the running performance.",
    actions: performanceActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: performanceActions },
        reason: { type: "string" },
        enabled: { type: "boolean" },
        strudel: {
          type: "object",
          description:
            "State-level Strudel program: { mode: 'tracks'|'source', prelude?, source? }. Source mode is evaluated as the complete @strudel/web program.",
        },
        apply_at: {
          type: "string",
          enum: ["immediate", "next_beat", "next_bar", "next_4_bars", "next_phrase"],
        },
      },
      required: ["action"],
    },
  },
  {
    name: "deck_manage",
    description: "Load scenes, mute, solo, and gain-stage decks.",
    actions: deckActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: deckActions },
        deck_id: { type: "string", enum: ["A", "B"] },
        scene: { type: "string" },
        track_id: { type: "string" },
        gain: { type: "number", minimum: 0, maximum: 1 },
      },
      required: ["action", "deck_id"],
    },
  },
  {
    name: "track_manage",
    description: "Add, remove, mutate, mute, solo, and gain-stage individual tracks.",
    actions: trackActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: trackActions },
        deck_id: { type: "string", enum: ["A", "B"] },
        track_id: { type: "string" },
        track: { type: "object" },
        pattern: { type: "string" },
        strudel: {
          type: "object",
          description:
            "Strudel track source: { expression, append_gain? }. The compiler adds $: and appends track gain unless append_gain is false.",
        },
        gain: { type: "number", minimum: 0, maximum: 1 },
        apply_at: {
          type: "string",
          enum: ["immediate", "next_beat", "next_bar", "next_4_bars", "next_phrase"],
        },
      },
      required: ["action"],
    },
  },
  {
    name: "cue_manage",
    description: "Import a music_plan.json, fire cues, and list active cue timeline.",
    actions: cueActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: cueActions },
        plan: { type: "object" },
        example: { type: "string", description: "Example folder under examples/" },
        label: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "patch_manage",
    description: "Propose, validate, preview, apply, batch-apply, and rollback validated live-state patches.",
    actions: patchActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: patchActions },
        patch: { type: "object" },
        patches: {
          type: "array",
          description: "Used with action=batch_apply. Array of PerformancePatch objects applied sequentially.",
          items: { type: "object" },
        },
        snapshot_id: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "speech_manage",
    description:
      "Propose AI speech, validate, synthesize (auto-prepares host), batch-synthesize, schedule, play, play_now (synth+play in one call), and mute. The synthesize action automatically broadcasts a schedule_speech to the host so the buffer pre-loads; you don't need to call schedule separately before play. Re-synthesizing an existing speech_id with the same text returns the cached manifest without hitting the OpenAI API.",
    actions: speechActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: speechActions },
        intent: {
          type: "object",
          description:
            "SpeechIntent: { id, text, voice, model, instructions, apply_at, gain, duck_music, duck_depth, max_duration_seconds, disclosure }",
        },
        intents: {
          type: "array",
          description: "Used with action=batch_synthesize. Array of SpeechIntent objects synthesized in parallel.",
          items: { type: "object" },
        },
        speech_id: { type: "string" },
        apply_at: {
          type: "string",
          enum: ["immediate", "next_beat", "next_bar", "next_4_bars", "next_phrase"],
        },
        force_resynth: {
          type: "boolean",
          description: "If true, ignore cached manifest with matching text_hash and re-call the TTS API.",
        },
        prepare: {
          type: "boolean",
          description:
            "If true (default), synthesize also broadcasts schedule_speech so the host pre-loads the buffer.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "render_manage",
    description: "Record master audio and produce a manifest. Recording/export is secondary to live performance.",
    actions: renderActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: renderActions },
        take_id: { type: "string" },
        video_path: { type: "string" },
        audio_path: { type: "string" },
        output_path: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "observe_live_state",
    description: "Return the current transport, beat, bar, phrase, scene, tracks, queued patches, rollback points, and safe-mode state.",
    actions: observeActions,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: observeActions },
        video_time_seconds: { type: "number", minimum: 0 },
      },
      required: ["action"],
    },
  },
];

export function searchTools(query: string): ToolDescriptor[] {
  const normalized = query.toLowerCase();
  return toolCatalog.filter(
    (tool) =>
      tool.name.includes(normalized) ||
      tool.description.toLowerCase().includes(normalized) ||
      tool.actions.some((action) => action.includes(normalized)),
  );
}

export function loadToolSchema(name: ToolName): ToolDescriptor {
  const descriptor = toolCatalog.find((tool) => tool.name === name);
  if (!descriptor) {
    throw new Error(`Unknown tool ${name}`);
  }
  return descriptor;
}

export interface ToolInvocation {
  tool: ToolName;
  args: Record<string, unknown>;
}

export async function invokeTool(
  runtime: LiveToolRuntime,
  invocation: ToolInvocation,
): Promise<unknown> {
  const { tool, args } = invocation;
  const action = String(args.action ?? "");

  switch (tool) {
    case "session_manage":
      return handleSessionManage(runtime, action, args);
    case "performance_manage":
      return handlePerformanceManage(runtime, action, args);
    case "deck_manage":
      return runtime.deckManage({
        action: action as never,
        deck_id: args.deck_id as never,
        scene: args.scene as string | undefined,
        track_id: args.track_id as string | undefined,
        gain: args.gain as number | undefined,
      });
    case "track_manage":
      return runtime.trackManage({
        action: action as never,
        deck_id: args.deck_id as never,
        track_id: args.track_id as string | undefined,
        track: args.track,
        pattern: args.pattern as string | undefined,
        strudel: args.strudel,
        gain: args.gain as number | undefined,
        apply_at: args.apply_at as never,
      });
    case "cue_manage":
      return handleCueManage(runtime, action, args);
    case "patch_manage":
      return handlePatchManage(runtime, action, args);
    case "speech_manage":
      return handleSpeechManage(runtime, action, args);
    case "render_manage":
      return handleRenderManage(runtime, action, args);
    case "observe_live_state":
      if (action === "compiled") {
        return runtime.observeCompiled();
      }
      return runtime.observeLiveState(args.video_time_seconds as number | undefined);
  }
}

function handleSessionManage(runtime: LiveToolRuntime, action: string, args: Record<string, unknown>): unknown {
  switch (action) {
    case "create":
      return runtime.createSession({
        state: args.state,
        template: args.template as string | undefined,
      });
    case "open":
      return runtime.openSession(String(args.session_id));
    case "save":
      return runtime.saveSession();
    case "list":
      return runtime.listSessions();
    case "close":
      return runtime.closeSession();
    case "snapshot":
      return runtime.snapshotSession(args.reason as string | undefined);
    case "restore":
      return runtime.restoreSession(String(args.snapshot_id));
    case "load_template":
      return runtime.loadTemplate(String(args.template));
    default:
      throw new Error(`Unknown session_manage action: ${action}`);
  }
}

function handlePerformanceManage(
  runtime: LiveToolRuntime,
  action: string,
  args: Record<string, unknown>,
): unknown {
  switch (action) {
    case "play":
    case "stop":
    case "pause":
    case "resume":
      return runtime.transport(action);
    case "panic":
      return runtime.panic((args.reason as string | undefined) ?? "manual panic");
    case "set_safe_mode":
      return runtime.setSafeMode(Boolean(args.enabled), (args.reason as string | undefined) ?? "");
    case "set_strudel_program":
      return runtime.setStrudelProgram(args.strudel, args.apply_at as never);
    case "clear_strudel_program":
      return runtime.clearStrudelProgram(args.apply_at as never);
    default:
      throw new Error(`Unknown performance_manage action: ${action}`);
  }
}

function handleCueManage(runtime: LiveToolRuntime, action: string, args: Record<string, unknown>): unknown {
  switch (action) {
    case "import_music_plan":
      return runtime.importMusicPlan({
        plan: args.plan,
        example: args.example as string | undefined,
      });
    case "fire_cue":
      return runtime.fireCue(String(args.label));
    case "list_cues":
      return runtime.observeLiveState().queued_patches;
    default:
      throw new Error(`Unknown cue_manage action: ${action}`);
  }
}

function handlePatchManage(runtime: LiveToolRuntime, action: string, args: Record<string, unknown>): unknown {
  switch (action) {
    case "propose":
      return runtime.proposePatch(args.patch);
    case "validate":
      return runtime.validatePatch(args.patch);
    case "preview":
      return runtime.previewPatch(args.patch);
    case "apply":
      return runtime.applyPatch(args.patch);
    case "batch_apply":
      return runtime.batchApplyPatches(args.patches as unknown[]);
    case "rollback":
      return runtime.rollback(args.snapshot_id as string | undefined);
    case "list_queue":
      return runtime.listQueuedPatches();
    case "flush_queue":
      return runtime.flushReadyPatches();
    default:
      throw new Error(`Unknown patch_manage action: ${action}`);
  }
}

async function handleSpeechManage(
  runtime: LiveToolRuntime,
  action: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const force = Boolean(args.force_resynth);
  const prepare = args.prepare !== false;
  switch (action) {
    case "propose":
    case "validate":
      return runtime.validateSpeechIntent(args.intent);
    case "synthesize":
      return runtime.synthesizeSpeech(args.intent, { prepare, forceResynth: force });
    case "batch_synthesize":
      return runtime.batchSynthesizeSpeech(args.intents as unknown[], { prepare, forceResynth: force });
    case "schedule":
      return runtime.scheduleSpeech({
        speech_id: String(args.speech_id),
        apply_at: args.apply_at as never,
      });
    case "play":
      return runtime.playSpeech(String(args.speech_id));
    case "play_now":
      return runtime.playSpeechNow(args.intent ?? String(args.speech_id));
    case "mute":
      return runtime.muteSpeech(String(args.speech_id));
    case "list":
      return runtime.getStateOrNull()?.speech_manifests ?? [];
    case "rollback":
      return runtime.muteSpeech(String(args.speech_id));
    default:
      throw new Error(`Unknown speech_manage action: ${action}`);
  }
}

function handleRenderManage(
  _runtime: LiveToolRuntime,
  action: string,
  args: Record<string, unknown>,
): unknown {
  switch (action) {
    case "record_master":
      return { status: "queued", take_id: args.take_id ?? `take_${Date.now()}` };
    case "export_manifest":
      return { status: "queued", manifest_path: args.output_path };
    case "mux_with_video":
      return { status: "queued", output_path: args.output_path };
    default:
      throw new Error(`Unknown render_manage action: ${action}`);
  }
}
