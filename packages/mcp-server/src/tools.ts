import type { LiveStatePacket } from "@mnehmos/strudel-live-engine";
import type { PatchChange, PerformancePatch, PerformanceState } from "@mnehmos/strudel-schemas";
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
const trackActions = [
  "add",
  "remove",
  "set_pattern",
  "set_strudel",
  "set_gain",
  "mute",
  "unmute",
  "solo",
  "unsolo",
  "batch",
] as const;
const cueActions = ["import_music_plan", "fire_cue", "list_cues"] as const;
const patchActions = [
  "propose",
  "validate",
  "preview",
  "apply",
  "quick_validate",
  "quick_preview",
  "quick_apply",
  "quick_queue",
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

const applyAtSchema = {
  type: "string",
  enum: ["immediate", "next_beat", "next_bar", "next_4_bars", "next_phrase"],
} as const;

const responseSchema = {
  type: "string",
  enum: ["compact", "full"],
  description: "Default compact. Use full only when the complete nested state/source is needed.",
} as const;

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
        response: responseSchema,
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
        apply_at: applyAtSchema,
        response: responseSchema,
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
        response: responseSchema,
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
        changes: {
          type: "array",
          description:
            "Used with action=batch. Array of compact track changes such as {action:'set_gain', track_id:'kick', gain:0.7}.",
          items: { type: "object" },
        },
        mode: {
          type: "string",
          enum: ["apply", "queue", "validate", "preview"],
          description: "Used with action=batch. Defaults to apply.",
        },
        intent: { type: "string" },
        apply_at: applyAtSchema,
        response: responseSchema,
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
        response: responseSchema,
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
        changes: {
          type: "array",
          description:
            "Used with quick_* actions. Array of raw PatchChange objects; the server wraps them in a PerformancePatch.",
          items: { type: "object" },
        },
        intent: { type: "string", description: "Quick patch intent. Required only when the default intent is not enough." },
        apply_at: applyAtSchema,
        snapshot_id: { type: "string" },
        response: responseSchema,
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
        apply_at: applyAtSchema,
        force_resynth: {
          type: "boolean",
          description: "If true, ignore cached manifest with matching text_hash and re-call the TTS API.",
        },
        prepare: {
          type: "boolean",
          description:
            "If true (default), synthesize also broadcasts schedule_speech so the host pre-loads the buffer.",
        },
        response: responseSchema,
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
        response: responseSchema,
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
        response: responseSchema,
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
  assertKnownAction(tool, action);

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
        changes: args.changes as unknown[] | undefined,
        mode: args.mode as never,
        intent: args.intent as string | undefined,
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

export type ResponseMode = "compact" | "full";

export function responseMode(args: Record<string, unknown>): ResponseMode {
  return args.response === "full" ? "full" : "compact";
}

export function formatToolResult(
  tool: ToolName,
  action: string,
  result: unknown,
  mode: ResponseMode = "compact",
): unknown {
  if (mode === "full") {
    return result;
  }

  const base = { ok: true as const, tool, action };
  if (isPerformanceState(result)) {
    return { ...base, ...compactState(result) };
  }
  if (isLiveStatePacket(result)) {
    return { ...base, packet: compactPacket(result) };
  }
  if (Array.isArray(result)) {
    return { ...base, count: result.length, items: result.slice(0, 20).map(compactArrayItem) };
  }
  if (!isRecord(result)) {
    return { ...base, value: result };
  }

  if (action === "compiled" && typeof result.source === "string") {
    return { ...base, chars: result.source.length, source: result.source };
  }
  if ("state" in result && isPerformanceState(result.state)) {
    const out: Record<string, unknown> = { ...base, ...compactState(result.state) };
    if (typeof result.rollback_snapshot_id === "string") out.rollback = result.rollback_snapshot_id;
    if (Array.isArray(result.commands)) out.commands = result.commands.map(compactCommand);
    if (isRecord(result.command)) out.command = compactCommand(result.command);
    return out;
  }
  if ("final_state" in result && isPerformanceState(result.final_state)) {
    return {
      ...base,
      ...compactState(result.final_state),
      applied: Array.isArray(result.applied) ? result.applied.length : 0,
    };
  }
  if (typeof result.queued_patch_id === "string") {
    return {
      ...base,
      queued: result.queued_patch_id,
      accepted: result.ok === true,
      issues: compactIssues(result.issues),
    };
  }
  if (isValidationResult(result)) {
    return { ...base, valid: result.ok, issues: compactIssues(result.issues) };
  }
  if (Array.isArray(result.applied) && Array.isArray(result.expired)) {
    return { ...base, applied: result.applied, expired: result.expired };
  }
  if (Array.isArray(result.changed_tracks)) {
    return {
      ...base,
      tracks: result.changed_tracks,
      bpm: [result.bpm_before, result.bpm_after],
      energy: [result.energy_before, result.energy_after],
      active: [result.active_tracks_before, result.active_tracks_after],
    };
  }
  if (typeof result.speech_id === "string") {
    return {
      ...base,
      speech: result.speech_id,
      cached: result.cached === true,
      path: result.output_path,
      seconds: result.duration_estimate_seconds,
    };
  }
  if (isRecord(result.manifest) && typeof result.manifest.speech_id === "string") {
    return {
      ...base,
      speech: result.manifest.speech_id,
      cached: result.cached === true,
      command: compactCommand(result.play_command),
    };
  }
  if (typeof result.type === "string") {
    return { ...base, command: compactCommand(result) };
  }

  return { ...base, ...compactRecord(result) };
}

export function formatToolError(
  tool: string,
  action: string | undefined,
  error: unknown,
): {
  ok: false;
  tool: string;
  action?: string;
  error: { code: string; message: string; issues?: Array<Record<string, unknown>> };
  hint?: string;
} {
  const message = error instanceof Error ? error.message : String(error);
  const meta = isRecord(error) ? error : {};
  const code = errorCode(meta, message);
  const issues = compactIssues(meta.issues);
  const body: {
    ok: false;
    tool: string;
    action?: string;
    error: { code: string; message: string; issues?: Array<Record<string, unknown>> };
    hint?: string;
  } = {
    ok: false,
    tool,
    error: {
      code,
      message: truncate(message, 600),
    },
  };
  if (action) body.action = action;
  if (issues.length) body.error.issues = issues;
  const hint = errorHint(code, message);
  if (hint) body.hint = hint;
  return body;
}

function assertKnownAction(tool: ToolName, action: string): void {
  const descriptor = loadToolSchema(tool);
  const allowed = descriptor.actions.join(", ");
  if (!action) {
    throw new Error(`Missing action for ${tool}; allowed: ${allowed}`);
  }
  if (!descriptor.actions.includes(action)) {
    throw new Error(`Unknown ${tool} action "${action}"; allowed: ${allowed}`);
  }
}

function buildQuickPatch(args: Record<string, unknown>): PerformancePatch {
  if (!Array.isArray(args.changes) || args.changes.length === 0) {
    throw new Error("changes required for quick patch actions");
  }
  return {
    type: "performance_patch",
    intent: typeof args.intent === "string" && args.intent ? args.intent : `quick patch ${args.changes.length} change(s)`,
    apply_at: (args.apply_at as PerformancePatch["apply_at"] | undefined) ?? "next_bar",
    requested_by: "human",
    changes: args.changes as PatchChange[],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPerformanceState(value: unknown): value is PerformanceState {
  return (
    isRecord(value) &&
    typeof value.session_id === "string" &&
    typeof value.revision === "number" &&
    isRecord(value.decks) &&
    isRecord(value.transport)
  );
}

function isLiveStatePacket(value: unknown): value is LiveStatePacket {
  return (
    isRecord(value) &&
    typeof value.transport === "string" &&
    typeof value.bpm === "number" &&
    Array.isArray(value.active_tracks) &&
    Array.isArray(value.queued_patches)
  );
}

function isValidationResult(value: Record<string, unknown>): value is { ok: boolean; issues: unknown[] } {
  return typeof value.ok === "boolean" && Array.isArray(value.issues);
}

function compactState(state: PerformanceState): Record<string, unknown> {
  return {
    session: state.session_id,
    rev: state.revision,
    bpm: state.bpm,
    energy: state.energy,
    master: state.master_gain,
    transport: state.transport.status,
    bar: state.transport.bar,
    beat: state.transport.beat,
    phrase: state.transport.phrase,
    scene: { A: state.decks.A.scene, B: state.decks.B.scene },
    active: Object.values(state.decks)
      .flatMap((deck) => deck.tracks)
      .filter((track) => !track.muted)
      .map((track) => track.id),
    queued: state.queued_patches.filter((patch) => patch.status === "pending").length,
    safe: state.safe_mode.enabled,
    strudel: state.strudel.mode,
  };
}

function compactPacket(packet: LiveStatePacket): Record<string, unknown> {
  return {
    transport: packet.transport,
    bpm: packet.bpm,
    energy: packet.energy,
    master: packet.master_gain,
    bar: packet.bar,
    beat: packet.beat,
    phrase: packet.phrase,
    scene: packet.current_scene,
    active: packet.active_tracks,
    queued: packet.queued_patches.length,
    safe: packet.safe_mode,
    cue: packet.next_cue_label,
    cue_in: packet.next_cue_in_seconds,
    speech: packet.speech_id,
  };
}

function compactCommand(commandInput: unknown): Record<string, unknown> {
  if (!isRecord(commandInput)) {
    return { value: commandInput };
  }
  const out: Record<string, unknown> = {};
  const type = commandInput.type;
  if (typeof type === "string") out.type = type;
  const revision = commandInput.revision;
  if (typeof revision === "number") out.rev = revision;
  const trackId = commandInput.track_id;
  if (typeof trackId === "string") out.track = trackId;
  const speechId = commandInput.speech_id;
  if (typeof speechId === "string") out.speech = speechId;
  const applyAt = commandInput.apply_at;
  if (typeof applyAt === "string") out.at = applyAt;
  const action = commandInput.action;
  if (typeof action === "string") out.action = action;
  const deckId = commandInput.deck_id;
  if (typeof deckId === "string") out.deck = deckId;
  const gain = commandInput.gain;
  if (typeof gain === "number") out.gain = gain;
  const source = commandInput.source;
  if (typeof source === "string") out.source_chars = source.length;
  return out;
}

function compactArrayItem(item: unknown): unknown {
  if (isPerformanceState(item)) return compactState(item);
  if (!isRecord(item)) return item;
  if (typeof item.patch_id === "string") {
    const patch = isRecord(item.patch) ? item.patch : {};
    return {
      id: item.patch_id,
      status: item.status,
      intent: patch.intent,
      at: patch.apply_at,
      issues: Array.isArray(item.issues) ? item.issues.length : 0,
    };
  }
  return compactRecord(item);
}

function compactRecord(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "state" || key === "commands" || key === "source") continue;
    if (typeof value === "string") out[key] = truncate(value, 240);
    else if (typeof value === "number" || typeof value === "boolean" || value === null) out[key] = value;
    else if (Array.isArray(value)) out[key] = { count: value.length };
    else if (isRecord(value)) out[key] = { keys: Object.keys(value).slice(0, 8) };
  }
  return out;
}

function compactIssues(input: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 12).map((issue) => {
    const record = isRecord(issue) ? issue : {};
    const path = record.path;
    const message = record.message;
    const code = record.code;
    return {
      code: typeof code === "string" ? code : "issue",
      path: Array.isArray(path) ? path.join(".") : typeof path === "string" ? path : "",
      msg: typeof message === "string" ? truncate(message, 180) : truncate(String(issue), 180),
    };
  });
}

function errorCode(meta: Record<string, unknown>, message: string): string {
  if (typeof meta.code === "string") return meta.code;
  if (meta.name === "NoSessionError" || /No open live session/i.test(message)) return "no_session";
  if (/Unknown tool/i.test(message)) return "bad_tool";
  if (meta.name === "ZodError" || Array.isArray(meta.issues)) return "schema";
  if (/Unknown .* action|Missing action/i.test(message)) return "bad_action";
  if (/validation failed/i.test(message)) return "validation";
  if (/required/i.test(message)) return "missing_required";
  return "tool_error";
}

function errorHint(code: string, message: string): string | undefined {
  if (code === "no_session") return "Open or create a session first.";
  if (code === "bad_tool") return "Use one of the listed MCP tool names.";
  if (code === "bad_action") return "Use the tool schema action enum.";
  if (code === "schema") return "Match the tool input schema and keep action names exact.";
  if (code === "validation") return "Inspect issues, make the smallest musical edit, then validate or queue again.";
  if (code === "missing_required" || /required/i.test(message)) return "Provide the missing required field named in the error.";
  return undefined;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 3)}...` : value;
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
    case "quick_validate":
      return runtime.validatePatch(buildQuickPatch(args));
    case "quick_preview":
      return runtime.previewPatch(buildQuickPatch(args));
    case "quick_apply":
      return runtime.applyPatch(buildQuickPatch(args));
    case "quick_queue":
      return runtime.proposePatch(buildQuickPatch(args));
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
