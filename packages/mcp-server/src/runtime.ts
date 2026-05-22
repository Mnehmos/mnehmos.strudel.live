import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

function createTextHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
import {
  applyPerformancePatch,
  buildLiveStatePacket,
  buildCuePatchesFromMusicPlan,
  compilePerformanceState,
  compilePatchChanges,
  enqueuePatch,
  isPatchReadyToApply,
  mergeMusicPlanCues,
  panicState,
  previewPatch,
  resolveApplyPoint,
  restoreRollbackSnapshot,
  setSafeMode,
  setTransportStatus,
  validatePatch,
  validateSpeechIntent,
  type HostCommand,
  type LiveStatePacket,
  type PatchPreview,
  type ValidationIssue,
} from "@mnehmos/strudel-live-engine";
import {
  type MusicPlan,
  type PatchChange,
  type PerformancePatch,
  type PerformanceState,
  type SpeechIntent,
  type SpeechManifest,
  musicPlanSchema,
  performancePatchSchema,
  performanceStateSchema,
  speechIntentSchema,
} from "@mnehmos/strudel-schemas";
import { OpenAiTtsClient, readEnvConfig, synthesizeSpeechToFile, type TtsClient } from "@mnehmos/strudel-speech";
import { SqliteSessionStore } from "@mnehmos/strudel-storage";

export interface HostCommandSink {
  broadcast(command: HostCommand): void;
  emitState?(state: PerformanceState, packet: LiveStatePacket): void;
}

export interface LiveToolRuntimeOptions {
  store: SqliteSessionStore;
  host?: HostCommandSink;
  templatesDir?: string;
  examplesDir?: string;
  ttsClient?: TtsClient;
  speechOutputDir?: string;
}

export class NoSessionError extends Error {
  constructor() {
    super("No open live session. Call session_manage with action=open or create first.");
    this.name = "NoSessionError";
  }
}

export class LiveToolRuntime {
  private state: PerformanceState | null = null;
  private readonly store: SqliteSessionStore;
  private readonly host?: HostCommandSink;
  private readonly templatesDir: string;
  private readonly examplesDir: string;
  private readonly ttsClient: TtsClient | undefined;
  private readonly speechOutputDir: string | undefined;

  constructor(options: LiveToolRuntimeOptions) {
    this.store = options.store;
    this.host = options.host;
    this.templatesDir = options.templatesDir ?? resolve(process.cwd(), "templates");
    this.examplesDir = options.examplesDir ?? resolve(process.cwd(), "examples");
    this.ttsClient = options.ttsClient ?? buildDefaultTtsClient();
    this.speechOutputDir = options.speechOutputDir;
  }

  // ---------- session_manage ----------

  createSession(input: { state?: unknown; template?: string }): PerformanceState {
    let state: PerformanceState;
    if (input.state) {
      state = performanceStateSchema.parse(input.state);
    } else if (input.template) {
      state = this.loadTemplate(input.template);
    } else {
      throw new Error("session_manage.create requires either state or template.");
    }

    this.store.createSession(state);
    this.state = state;
    this.broadcastFullSync();
    return state;
  }

  openSession(sessionId: string): PerformanceState {
    const state = this.store.loadState(sessionId);
    if (!state) {
      throw new Error(`Session ${sessionId} not found.`);
    }
    this.state = state;
    this.broadcastFullSync();
    return state;
  }

  saveSession(): PerformanceState {
    const state = this.getState();
    this.store.saveState(state);
    return state;
  }

  listSessions() {
    return this.store.listSessions();
  }

  closeSession(): { closed_session: string | null } {
    const closed = this.state?.session_id ?? null;
    this.state = null;
    return { closed_session: closed };
  }

  snapshotSession(reason = "manual snapshot") {
    const state = this.getState();
    const now = new Date().toISOString();
    const id = `rollback_${state.revision}_${Date.now()}`;
    this.store.saveRollbackSnapshot({
      id,
      session_id: state.session_id,
      revision: state.revision,
      reason,
      state,
      created_at: now,
    });
    const next = structuredClone(state);
    next.rollback_points = [
      ...next.rollback_points,
      { id, revision: state.revision, reason, created_at: now },
    ].slice(-20);
    this.state = next;
    this.store.saveState(next);
    return { id, revision: state.revision, reason, created_at: now };
  }

  restoreSession(snapshotId: string): PerformanceState {
    const stored = this.store.loadRollbackSnapshot(snapshotId);
    if (!stored) {
      throw new Error(`Rollback snapshot ${snapshotId} not found.`);
    }
    const restored = restoreRollbackSnapshot({
      id: stored.id,
      revision: stored.revision,
      reason: stored.reason,
      created_at: stored.created_at,
      state: stored.state,
    });
    this.state = restored;
    this.store.saveState(restored);
    this.broadcastFullSync();
    return restored;
  }

  loadTemplate(templateName: string): PerformanceState {
    const safeName = templateName.endsWith(".json") ? templateName : `${templateName}.json`;
    if (safeName.includes("..") || safeName.includes("/") || safeName.includes("\\")) {
      throw new Error(`Invalid template name: ${templateName}`);
    }
    const file = readFileSync(join(this.templatesDir, safeName), "utf8");
    return performanceStateSchema.parse(JSON.parse(file));
  }

  // ---------- performance_manage ----------

  transport(action: "play" | "stop" | "pause" | "resume"): PerformanceState {
    const map = {
      play: "playing",
      stop: "stopped",
      pause: "paused",
      resume: "playing",
    } as const;
    const next = setTransportStatus(this.getState(), map[action]);
    this.state = next;
    this.store.saveState(next);
    this.host?.broadcast({ type: "transport", revision: next.revision, action });
    return next;
  }

  panic(reason = "manual panic"): { state: PerformanceState; command: HostCommand } {
    const next = panicState(this.getState(), reason);
    this.state = next;
    this.store.saveState(next);
    const command: HostCommand = { type: "panic", revision: next.revision, reason };
    this.host?.broadcast(command);
    return { state: next, command };
  }

  setSafeMode(enabled: boolean, reason = ""): PerformanceState {
    const next = setSafeMode(this.getState(), enabled, reason);
    this.state = next;
    this.store.saveState(next);
    this.host?.broadcast({
      type: "set_safe_mode",
      revision: next.revision,
      enabled,
      reason,
    });
    return next;
  }

  setStrudelProgram(
    strudel: unknown,
    apply_at: PerformancePatch["apply_at"] = "next_bar",
  ): PerformanceState {
    if (!strudel) {
      throw new Error("strudel program required");
    }
    const patch: PerformancePatch = {
      type: "performance_patch",
      intent: "set state-level Strudel program",
      apply_at,
      requested_by: "human",
      changes: [{ op: "set_strudel_program", strudel: strudel as never }],
    };
    return this.applyPatch(patch).state;
  }

  clearStrudelProgram(apply_at: PerformancePatch["apply_at"] = "next_bar"): PerformanceState {
    return this.setStrudelProgram({ mode: "tracks", prelude: "" }, apply_at);
  }

  // ---------- patch_manage ----------

  proposePatch(patchInput: unknown): { queued_patch_id: string; ok: boolean; issues: ValidationIssue[] } {
    const patch = performancePatchSchema.parse(patchInput);
    const state = this.getState();
    const { state: next, queued, issues } = enqueuePatch(state, patch);
    this.state = next;
    this.store.appendPatchLog({
      session_id: next.session_id,
      patch,
      accepted: queued.status === "pending",
      issues,
    });
    this.store.saveState(next);
    return { queued_patch_id: queued.patch_id, ok: queued.status === "pending", issues };
  }

  validatePatch(patchInput: unknown) {
    return validatePatch(this.getState(), patchInput);
  }

  previewPatch(patchInput: unknown): PatchPreview {
    const patch = performancePatchSchema.parse(patchInput);
    return previewPatch(this.getState(), patch);
  }

  applyPatch(patchInput: unknown): { state: PerformanceState; rollback_snapshot_id: string; commands: HostCommand[] } {
    const patch = performancePatchSchema.parse(patchInput);
    const state = this.getState();
    const result = applyPerformancePatch(state, patch);
    this.state = result.state;
    this.store.saveState(result.state);
    this.store.appendPatchLog({
      session_id: result.state.session_id,
      patch,
      accepted: true,
      issues: [],
    });
    this.store.saveRollbackSnapshot({
      id: result.rollback_snapshot.id,
      session_id: result.state.session_id,
      revision: result.rollback_snapshot.revision,
      reason: result.rollback_snapshot.reason,
      state: result.rollback_snapshot.state,
      created_at: result.rollback_snapshot.created_at,
    });
    const commands = compilePatchChanges(result.state, patch);
    for (const command of commands) {
      this.host?.broadcast(command);
    }
    this.broadcastFullSync();
    return {
      state: result.state,
      rollback_snapshot_id: result.rollback_snapshot.id,
      commands,
    };
  }

  batchApplyPatches(patchInputs: unknown[]): {
    applied: Array<{ patch_id: string; rollback_snapshot_id: string; commands: HostCommand[] }>;
    final_state: PerformanceState;
  } {
    if (!Array.isArray(patchInputs) || patchInputs.length === 0) {
      throw new Error("batch_apply requires a non-empty array of patches");
    }
    const applied: Array<{ patch_id: string; rollback_snapshot_id: string; commands: HostCommand[] }> = [];
    for (const patchInput of patchInputs) {
      const r = this.applyPatch(patchInput);
      applied.push({
        patch_id: r.state.queued_patches.at(-1)?.patch_id ?? `patch_${r.state.revision}`,
        rollback_snapshot_id: r.rollback_snapshot_id,
        commands: r.commands,
      });
    }
    return { applied, final_state: this.getState() };
  }

  rollback(snapshotId?: string): PerformanceState {
    const state = this.getState();
    const targetId = snapshotId ?? state.rollback_points.at(-1)?.id;
    if (!targetId) {
      throw new Error("No rollback snapshot available.");
    }
    return this.restoreSession(targetId);
  }

  listQueuedPatches() {
    return this.getState().queued_patches;
  }

  flushReadyPatches(): { applied: string[]; expired: string[] } {
    const state = this.getState();
    const applied: string[] = [];
    const expired: string[] = [];

    for (const queued of [...state.queued_patches]) {
      if (queued.status !== "pending") continue;
      const readiness = isPatchReadyToApply(this.getState(), queued);
      if (readiness.missed_window) {
        const cur = this.getState();
        const next = structuredClone(cur);
        const idx = next.queued_patches.findIndex((q) => q.patch_id === queued.patch_id);
        if (idx >= 0) {
          next.queued_patches[idx] = { ...next.queued_patches[idx]!, status: "expired" };
        }
        this.state = next;
        this.store.saveState(next);
        expired.push(queued.patch_id);
        continue;
      }
      if (readiness.ready) {
        try {
          this.applyPatch(queued.patch);
          applied.push(queued.patch_id);
        } catch {
          // already logged as rejected
        }
      }
    }

    return { applied, expired };
  }

  // ---------- deck/track/cue managers (thin wrappers) ----------

  deckManage(input: {
    action: "load_scene" | "mute" | "solo" | "set_gain";
    deck_id: "A" | "B";
    scene?: string;
    track_id?: string;
    gain?: number;
  }): PerformanceState {
    const state = this.getState();
    if (input.action === "load_scene") {
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: `load scene ${input.scene ?? ""} into deck ${input.deck_id}`,
        apply_at: "next_bar",
        requested_by: "human",
        changes: [{ op: "set_scene", deck_id: input.deck_id, scene: input.scene ?? "empty" }],
      };
      return this.applyPatch(patch).state;
    }
    if (input.action === "mute" || input.action === "solo") {
      if (!input.track_id) {
        throw new Error("track_id required for mute/solo");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: `${input.action} ${input.track_id}`,
        apply_at: "next_beat",
        requested_by: "human",
        changes: [{ op: input.action, track_id: input.track_id }],
      };
      return this.applyPatch(patch).state;
    }
    if (input.action === "set_gain") {
      if (!input.track_id || input.gain === undefined) {
        throw new Error("track_id and gain required for set_gain");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: `set gain on ${input.track_id}`,
        apply_at: "next_beat",
        requested_by: "human",
        changes: [{ op: "set_gain", track_id: input.track_id, gain: input.gain }],
      };
      return this.applyPatch(patch).state;
    }
    return state;
  }

  trackManage(input: {
    action:
      | "add"
      | "remove"
      | "set_pattern"
      | "set_strudel"
      | "set_gain"
      | "mute"
      | "unmute"
      | "solo"
      | "unsolo"
      | "batch";
    track_id?: string;
    deck_id?: "A" | "B";
    track?: unknown;
    pattern?: string;
    strudel?: unknown;
    gain?: number;
    changes?: unknown[];
    mode?: "apply" | "queue" | "validate" | "preview";
    intent?: string;
    apply_at?: PerformancePatch["apply_at"];
  }): unknown {
    const apply_at = input.apply_at ?? "next_bar";
    if (input.action === "batch") {
      if (!Array.isArray(input.changes) || input.changes.length === 0) {
        throw new Error("changes required for track batch");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: input.intent ?? `track batch ${input.changes.length} change(s)`,
        apply_at,
        requested_by: "human",
        changes: input.changes.map(toTrackPatchChange),
      };
      switch (input.mode ?? "apply") {
        case "validate":
          return this.validatePatch(patch);
        case "preview":
          return this.previewPatch(patch);
        case "queue":
          return this.proposePatch(patch);
        case "apply":
          return this.applyPatch(patch);
        default:
          throw new Error(`Unknown track batch mode ${String(input.mode)}; allowed: apply, queue, validate, preview`);
      }
    }
    if (input.action === "add") {
      if (!input.deck_id || !input.track) {
        throw new Error("deck_id and track required for add");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: "add track",
        apply_at,
        requested_by: "human",
        changes: [{ op: "add_track", deck_id: input.deck_id, track: input.track as never }],
      };
      return this.applyPatch(patch).state;
    }
    if (input.action === "remove") {
      if (!input.track_id) {
        throw new Error("track_id required for remove");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: `remove ${input.track_id}`,
        apply_at,
        requested_by: "human",
        changes: [{ op: "remove_track", track_id: input.track_id }],
      };
      return this.applyPatch(patch).state;
    }
    if (input.action === "set_pattern") {
      if (!input.track_id || !input.pattern) {
        throw new Error("track_id and pattern required for set_pattern");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: `set pattern on ${input.track_id}`,
        apply_at,
        requested_by: "human",
        changes: [
          { op: "set_pattern", track_id: input.track_id, pattern: input.pattern, gain: input.gain },
        ],
      };
      return this.applyPatch(patch).state;
    }
    if (input.action === "set_strudel") {
      if (!input.track_id || !input.strudel) {
        throw new Error("track_id and strudel required for set_strudel");
      }
      const patch: PerformancePatch = {
        type: "performance_patch",
        intent: `set strudel expression on ${input.track_id}`,
        apply_at,
        requested_by: "human",
        changes: [
          {
            op: "set_strudel",
            track_id: input.track_id,
            strudel: input.strudel as never,
            pattern: input.pattern,
            gain: input.gain,
          },
        ],
      };
      return this.applyPatch(patch).state;
    }
    if (input.action === "set_gain") {
      if (!input.track_id || input.gain === undefined) {
        throw new Error("track_id and gain required for set_gain");
      }
      return this.applyPatch({
        type: "performance_patch",
        intent: `set gain on ${input.track_id}`,
        apply_at,
        requested_by: "human",
        changes: [{ op: "set_gain", track_id: input.track_id, gain: input.gain }],
      }).state;
    }
    if (
      input.action === "mute" ||
      input.action === "unmute" ||
      input.action === "solo" ||
      input.action === "unsolo"
    ) {
      if (!input.track_id) {
        throw new Error("track_id required");
      }
      return this.applyPatch({
        type: "performance_patch",
        intent: `${input.action} ${input.track_id}`,
        apply_at,
        requested_by: "human",
        changes: [{ op: input.action, track_id: input.track_id }],
      }).state;
    }
    return this.getState();
  }

  // ---------- cue_manage ----------

  importMusicPlan(input: { plan?: unknown; example?: string }): {
    plan: MusicPlan;
    proposed_patches: PerformancePatch[];
    state: PerformanceState;
  } {
    let raw: unknown = input.plan;
    if (!raw && input.example) {
      if (input.example.includes("..") || input.example.includes("/") || input.example.includes("\\")) {
        throw new Error(`Invalid example name: ${input.example}`);
      }
      const file = join(this.examplesDir, input.example, "music_plan.json");
      raw = JSON.parse(readFileSync(file, "utf8"));
    }
    const plan = musicPlanSchema.parse(raw);
    let state = this.getState();
    state = mergeMusicPlanCues(state, plan);
    this.state = state;
    this.store.saveState(state);
    this.store.saveMusicPlan(state.session_id, plan);
    const patches = buildCuePatchesFromMusicPlan(state, plan);
    for (const patch of patches) {
      this.proposePatch(patch);
    }
    this.broadcastFullSync();
    return { plan, proposed_patches: patches, state: this.getState() };
  }

  fireCue(label: string): PerformanceState {
    const state = this.getState();
    const next = structuredClone(state);
    const cue = next.cues.find((c) => c.label === label);
    if (!cue) {
      throw new Error(`Cue ${label} not found.`);
    }
    cue.fired = true;
    this.state = next;
    this.store.saveState(next);
    return next;
  }

  // ---------- speech_manage ----------

  validateSpeechIntent(intent: unknown) {
    return validateSpeechIntent(intent);
  }

  async synthesizeSpeech(
    intentInput: unknown,
    options: { prepare?: boolean; forceResynth?: boolean } = {},
  ): Promise<SpeechManifest & { cached: boolean }> {
    const intent = speechIntentSchema.parse(intentInput);
    const validation = validateSpeechIntent(intent);
    if (!validation.ok) {
      const detail = validation.issues.map((i) => `${i.path}: ${i.message}`).join("; ");
      throw new Error(`Speech intent validation failed: ${detail}`);
    }
    const state = this.getState();
    const expectedHash = createTextHash(intent.text);

    // Cache check: same speech_id with matching text_hash, voice, model → reuse
    const cachedManifest = !options.forceResynth
      ? state.speech_manifests.find(
          (m) =>
            m.speech_id === intent.id &&
            m.text_hash === expectedHash &&
            m.voice === intent.voice &&
            m.model === intent.model,
        ) ??
        this.store
          .listSpeechManifests(state.session_id)
          .find(
            (m) =>
              m.speech_id === intent.id &&
              m.text_hash === expectedHash &&
              m.voice === intent.voice &&
              m.model === intent.model,
          )
      : undefined;

    let manifest: SpeechManifest;
    let cached = false;
    if (cachedManifest && existsSync(cachedManifest.output_path)) {
      manifest = cachedManifest;
      cached = true;
    } else {
      if (!this.ttsClient) {
        throw new Error("No TTS client configured. Set OPENAI_API_KEY in server .env.");
      }
      const result = await synthesizeSpeechToFile(this.ttsClient, {
        intent,
        sessionId: state.session_id,
        outputDir: this.speechOutputDir
          ? `${this.speechOutputDir.replace(/[\\/]$/, "")}/${state.session_id}`
          : undefined,
      });
      manifest = result.manifest;
      this.store.saveSpeechManifest(manifest);
    }

    const next = structuredClone(state);
    const filteredManifests = next.speech_manifests.filter((m) => m.speech_id !== manifest.speech_id);
    next.speech_manifests = [...filteredManifests, manifest].slice(-50);
    this.state = next;
    this.store.saveState(next);

    // Auto-prepare: broadcast schedule_speech so host pre-fetches and decodes the buffer.
    if (options.prepare !== false) {
      this.host?.broadcast({
        type: "schedule_speech",
        revision: next.revision,
        apply_at: intent.apply_at,
        manifest,
      });
    }

    return { ...manifest, cached };
  }

  async batchSynthesizeSpeech(
    intentInputs: unknown[],
    options: { prepare?: boolean; forceResynth?: boolean } = {},
  ): Promise<Array<SpeechManifest & { cached: boolean }>> {
    if (!Array.isArray(intentInputs) || intentInputs.length === 0) {
      throw new Error("batch_synthesize requires a non-empty array of intents");
    }
    // Pre-validate each intent and check cache. Only un-cached ones hit the API.
    return Promise.all(intentInputs.map((intent) => this.synthesizeSpeech(intent, options)));
  }

  async playSpeechNow(intentOrId: unknown): Promise<{
    manifest: SpeechManifest;
    play_command: HostCommand;
    cached: boolean;
  }> {
    // If a string, treat as speech_id; otherwise synthesize from intent.
    let manifest: SpeechManifest;
    let cached = false;
    if (typeof intentOrId === "string") {
      const state = this.getState();
      const found =
        state.speech_manifests.find((m) => m.speech_id === intentOrId) ??
        this.store.listSpeechManifests(state.session_id).find((m) => m.speech_id === intentOrId);
      if (!found) {
        throw new Error(`Speech ${intentOrId} not found. Synthesize first.`);
      }
      manifest = found;
      cached = true;
      this.host?.broadcast({
        type: "schedule_speech",
        revision: state.revision,
        apply_at: "next_bar",
        manifest,
      });
    } else {
      const result = await this.synthesizeSpeech(intentOrId, { prepare: true });
      manifest = result;
      cached = result.cached;
    }
    const command = this.playSpeech(manifest.speech_id);
    return { manifest, play_command: command, cached };
  }

  scheduleSpeech(input: { speech_id: string; apply_at?: PerformancePatch["apply_at"] }): HostCommand {
    const state = this.getState();
    const manifest =
      state.speech_manifests.find((m) => m.speech_id === input.speech_id) ??
      this.store.listSpeechManifests(state.session_id).find((m) => m.speech_id === input.speech_id);
    if (!manifest) {
      throw new Error(`Speech manifest ${input.speech_id} not found. Synthesize first.`);
    }
    const command: HostCommand = {
      type: "schedule_speech",
      revision: state.revision,
      apply_at: input.apply_at ?? "next_bar",
      manifest,
    };
    this.host?.broadcast(command);
    return command;
  }

  playSpeech(speechId: string): HostCommand {
    const command: HostCommand = {
      type: "play_speech",
      revision: this.getState().revision,
      speech_id: speechId,
    };
    this.host?.broadcast(command);
    return command;
  }

  muteSpeech(speechId: string): HostCommand {
    const command: HostCommand = {
      type: "mute_speech",
      revision: this.getState().revision,
      speech_id: speechId,
    };
    this.host?.broadcast(command);
    return command;
  }

  // ---------- observe_live_state ----------

  observeLiveState(videoTimeSeconds?: number): LiveStatePacket {
    return buildLiveStatePacket(this.getState(), videoTimeSeconds);
  }

  observeCompiled(): { source: string; commands: HostCommand } {
    const command = compilePerformanceState(this.getState());
    return { source: command.type === "full_sync" ? command.source : "", commands: command };
  }

  // ---------- internal helpers ----------

  hasState(): boolean {
    return this.state !== null;
  }

  getStateOrNull(): PerformanceState | null {
    return this.state;
  }

  updateTransportFromHost(input: { bar: number; beat: number; phrase: number }): PerformanceState | null {
    if (!this.state) return null;
    const next = structuredClone(this.state);
    next.transport.bar = Math.max(1, Math.floor(input.bar));
    next.transport.beat = Math.max(1, Math.floor(input.beat));
    next.transport.phrase = Math.max(1, Math.floor(input.phrase));
    this.state = next;
    return next;
  }

  resolveBoundary(applyAt: PerformancePatch["apply_at"]) {
    return resolveApplyPoint(this.getState(), applyAt);
  }

  private getState(): PerformanceState {
    if (!this.state) {
      throw new NoSessionError();
    }
    return this.state;
  }

  private broadcastFullSync(): void {
    if (!this.state) return;
    const command = compilePerformanceState(this.state);
    this.host?.broadcast(command);
    if (this.host?.emitState) {
      this.host.emitState(this.state, buildLiveStatePacket(this.state));
    }
  }
}

function toTrackPatchChange(input: unknown): PatchChange {
  const change = requireRecord(input, "track batch change");
  const action = String(change.action ?? change.op ?? "");

  switch (action) {
    case "add":
    case "add_track": {
      if (!change.track) {
        throw new Error("track required for track batch add");
      }
      return {
        op: "add_track",
        deck_id: requireDeckId(change.deck_id, "add"),
        track: change.track as never,
      };
    }
    case "remove":
    case "remove_track":
      return { op: "remove_track", track_id: requireStringField(change, "track_id", action) };
    case "set_pattern":
      return {
        op: "set_pattern",
        track_id: requireStringField(change, "track_id", action),
        pattern: requireStringField(change, "pattern", action),
        gain: optionalNumberField(change, "gain"),
      };
    case "set_strudel": {
      if (!change.strudel) {
        throw new Error("strudel required for track batch set_strudel");
      }
      return {
        op: "set_strudel",
        track_id: requireStringField(change, "track_id", action),
        strudel: change.strudel as never,
        pattern: optionalStringField(change, "pattern"),
        gain: optionalNumberField(change, "gain"),
      };
    }
    case "set_gain":
      return {
        op: "set_gain",
        track_id: requireStringField(change, "track_id", action),
        gain: requireNumberField(change, "gain", action),
      };
    case "mute":
    case "unmute":
    case "solo":
    case "unsolo":
      return { op: action, track_id: requireStringField(change, "track_id", action) };
    default:
      throw new Error(
        `Unknown track batch action ${action || "(missing)"}; allowed: add, remove, set_pattern, set_strudel, set_gain, mute, unmute, solo, unsolo`,
      );
  }
}

function requireRecord(input: unknown, context: string): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error(`${context} must be an object`);
  }
  return input as Record<string, unknown>;
}

function requireStringField(record: Record<string, unknown>, field: string, context: string): string {
  const value = record[field];
  if (typeof value !== "string" || !value) {
    throw new Error(`${field} required for track batch ${context}`);
  }
  return value;
}

function optionalStringField(record: Record<string, unknown>, field: string): string | undefined {
  const value = record[field];
  return typeof value === "string" ? value : undefined;
}

function requireNumberField(record: Record<string, unknown>, field: string, context: string): number {
  const value = record[field];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${field} required for track batch ${context}`);
  }
  return value;
}

function optionalNumberField(record: Record<string, unknown>, field: string): number | undefined {
  const value = record[field];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function requireDeckId(value: unknown, context: string): "A" | "B" {
  if (value !== "A" && value !== "B") {
    throw new Error(`deck_id required for track batch ${context}`);
  }
  return value;
}

function buildDefaultTtsClient(): TtsClient | undefined {
  const config = readEnvConfig();
  if (!config.OPENAI_API_KEY) {
    return undefined;
  }
  try {
    return new OpenAiTtsClient({ apiKey: config.OPENAI_API_KEY });
  } catch {
    return undefined;
  }
}
