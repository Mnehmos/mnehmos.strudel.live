import {
  type MusicPlan,
  type PerformancePatch,
  type PerformanceState,
  type QueuedPatch,
  type RollbackPoint,
  performancePatchSchema,
  performanceStateSchema,
} from "@mnehmos/strudel-schemas";
import { validatePatch, type ValidationIssue, type ValidationOptions } from "./patch-validator.js";
import { buildQueuedPatch, resolveApplyPoint } from "./scheduler.js";

export interface RollbackSnapshot {
  id: string;
  revision: number;
  reason: string;
  created_at: string;
  state: PerformanceState;
}

export interface ApplyPatchResult {
  state: PerformanceState;
  rollback_snapshot: RollbackSnapshot;
  applied_patch_id: string;
}

export interface PatchPreview {
  changed_tracks: string[];
  bpm_before: number;
  bpm_after: number;
  energy_before: number;
  energy_after: number;
  active_tracks_before: number;
  active_tracks_after: number;
}

export function parsePerformanceState(input: unknown): PerformanceState {
  return performanceStateSchema.parse(input);
}

export function parsePerformancePatch(input: unknown): PerformancePatch {
  return performancePatchSchema.parse(input);
}

export function createRollbackSnapshot(state: PerformanceState, reason: string): RollbackSnapshot {
  const now = new Date().toISOString();
  return {
    id: `rollback_${state.revision}_${Date.now()}`,
    revision: state.revision,
    reason: reason.slice(0, 240),
    created_at: now,
    state: structuredClone(state),
  };
}

export function applyPerformancePatch(
  stateInput: unknown,
  patchInput: unknown,
  options: Partial<ValidationOptions> = {},
): ApplyPatchResult {
  const validation = validatePatch(stateInput, patchInput, options);
  if (!validation.ok || !validation.state || !validation.patch) {
    const detail = validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ");
    const error = new Error(`Patch validation failed: ${detail}`);
    (error as Error & { code: string; issues: ValidationIssue[] }).code = "patch.validation";
    (error as Error & { code: string; issues: ValidationIssue[] }).issues = validation.issues;
    throw error;
  }

  const snapshot = createRollbackSnapshot(validation.state, validation.patch.intent);
  const next = structuredClone(validation.state);
  const patchId =
    validation.patch.patch_id ?? `patch_${next.session_id}_${next.revision}_${Math.floor(Math.random() * 1_000_000)}`;

  for (const change of validation.patch.changes) {
    switch (change.op) {
      case "add_track":
        next.decks[change.deck_id].tracks.push(structuredClone(change.track));
        break;
      case "remove_track":
        removeTrack(next, change.track_id);
        break;
      case "set_pattern": {
        const track = findTrack(next, change.track_id);
        track.pattern = change.pattern;
        delete track.strudel;
        if (change.gain !== undefined) {
          track.gain = change.gain;
        }
        break;
      }
      case "set_strudel": {
        const track = findTrack(next, change.track_id);
        track.strudel = structuredClone(change.strudel);
        if (change.pattern !== undefined) {
          track.pattern = change.pattern;
        }
        if (change.gain !== undefined) {
          track.gain = change.gain;
        }
        break;
      }
      case "set_strudel_program":
        next.strudel = structuredClone(change.strudel);
        break;
      case "set_role":
        findTrack(next, change.track_id).role = change.role;
        break;
      case "set_gain":
        findTrack(next, change.track_id).gain = change.gain;
        break;
      case "mute":
        findTrack(next, change.track_id).muted = true;
        break;
      case "unmute":
        findTrack(next, change.track_id).muted = false;
        break;
      case "solo":
        findTrack(next, change.track_id).solo = true;
        break;
      case "unsolo":
        findTrack(next, change.track_id).solo = false;
        break;
      case "set_bpm":
        next.bpm = change.bpm;
        break;
      case "set_scene":
        next.decks[change.deck_id].scene = change.scene;
        break;
      case "nudge_energy":
        next.energy = change.energy;
        break;
      case "set_master_gain":
        next.master_gain = change.gain;
        break;
    }
  }

  next.revision += 1;
  next.rollback_points = appendRollbackPoint(next.rollback_points, snapshot);

  // mark queued patch as applied if present
  const queueIndex = next.queued_patches.findIndex((q) => q.patch_id === patchId);
  if (queueIndex >= 0) {
    next.queued_patches[queueIndex] = {
      ...next.queued_patches[queueIndex]!,
      status: "applied",
      applied_at_revision: next.revision,
    };
  }

  return { state: next, rollback_snapshot: snapshot, applied_patch_id: patchId };
}

export function restoreRollbackSnapshot(snapshot: RollbackSnapshot): PerformanceState {
  return parsePerformanceState(snapshot.state);
}

export function enqueuePatch(state: PerformanceState, patch: PerformancePatch): {
  state: PerformanceState;
  queued: QueuedPatch;
  issues: ValidationIssue[];
} {
  const validation = validatePatch(state, patch);
  if (!validation.ok) {
    const next = structuredClone(state);
    const target = resolveApplyPoint(state, patch.apply_at);
    const queued: QueuedPatch = {
      patch_id:
        patch.patch_id ?? `patch_${state.session_id}_${state.revision}_${Math.floor(Math.random() * 1_000_000)}`,
      patch,
      status: "rejected",
      enqueued_at: new Date().toISOString(),
      target_bar: target.bar,
      target_beat: target.beat,
      target_phrase: target.phrase,
      issues: validation.issues,
    };
    next.queued_patches.push(queued);
    return { state: next, queued, issues: validation.issues };
  }

  const next = structuredClone(state);
  const queued = buildQueuedPatch(state, patch);
  next.queued_patches.push(queued);
  return { state: next, queued, issues: [] };
}

export function panicState(state: PerformanceState, reason: string): PerformanceState {
  const next = structuredClone(state);
  next.transport.status = "panic";
  for (const deckId of ["A", "B"] as const) {
    for (const track of next.decks[deckId].tracks) {
      track.muted = true;
    }
  }
  next.safe_mode = {
    enabled: true,
    reason: `panic: ${reason}`.slice(0, 240),
    activated_at: new Date().toISOString(),
  };
  return next;
}

export function setSafeMode(state: PerformanceState, enabled: boolean, reason = ""): PerformanceState {
  const next = structuredClone(state);
  next.safe_mode = {
    enabled,
    reason: reason.slice(0, 240),
    activated_at: enabled ? new Date().toISOString() : undefined,
  };
  return next;
}

export function setTransportStatus(
  state: PerformanceState,
  status: PerformanceState["transport"]["status"],
): PerformanceState {
  const next = structuredClone(state);
  next.transport.status = status;
  return next;
}

export function previewPatch(state: PerformanceState, patch: PerformancePatch): PatchPreview {
  const validation = validatePatch(state, patch);
  const beforeActive = countActive(state);
  if (!validation.ok || !validation.state || !validation.patch) {
    return {
      changed_tracks: [],
      bpm_before: state.bpm,
      bpm_after: state.bpm,
      energy_before: state.energy,
      energy_after: state.energy,
      active_tracks_before: beforeActive,
      active_tracks_after: beforeActive,
    };
  }

  const projection = structuredClone(state);
  let nextBpm = state.bpm;
  let nextEnergy = state.energy;
  const changedTracks: string[] = [];

  for (const change of patch.changes) {
    switch (change.op) {
      case "add_track":
        projection.decks[change.deck_id].tracks.push(structuredClone(change.track));
        changedTracks.push(change.track.id);
        break;
      case "remove_track":
        removeTrack(projection, change.track_id);
        changedTracks.push(change.track_id);
        break;
      case "set_bpm":
        nextBpm = change.bpm;
        break;
      case "nudge_energy":
        nextEnergy = change.energy;
        break;
      case "mute":
      case "unmute":
      case "solo":
      case "unsolo":
      case "set_role":
      case "set_gain":
      case "set_pattern":
      case "set_strudel":
        changedTracks.push(change.track_id);
        break;
      case "set_strudel_program":
        changedTracks.push(...projection.decks.A.tracks.map((track) => track.id));
        changedTracks.push(...projection.decks.B.tracks.map((track) => track.id));
        break;
      case "set_scene":
        break;
      case "set_master_gain":
        break;
    }
  }

  return {
    changed_tracks: Array.from(new Set(changedTracks)),
    bpm_before: state.bpm,
    bpm_after: nextBpm,
    energy_before: state.energy,
    energy_after: nextEnergy,
    active_tracks_before: beforeActive,
    active_tracks_after: countActive(projection),
  };
}

export function buildCuePatchesFromMusicPlan(
  state: PerformanceState,
  plan: MusicPlan,
): PerformancePatch[] {
  const patches: PerformancePatch[] = [];

  if (plan.bpm !== state.bpm) {
    const target = clamp(plan.bpm, state.bpm - 18, state.bpm + 18);
    patches.push({
      type: "performance_patch",
      patch_id: `plan_bpm_${plan.video_id}`,
      intent: `align bpm with music_plan ${plan.video_id}`,
      apply_at: "next_phrase",
      requested_by: "system",
      changes: [{ op: "set_bpm", bpm: target }],
    });
  }

  for (const section of plan.sections) {
    patches.push({
      type: "performance_patch",
      patch_id: `plan_section_${plan.video_id}_${section.label}`.replace(/[^a-z0-9_-]/gi, "_").slice(0, 64),
      intent: `section ${section.label} energy ${section.energy}`,
      apply_at: "next_phrase",
      requested_by: "system",
      changes: [{ op: "nudge_energy", energy: section.energy }],
    });
  }

  return patches;
}

export function mergeMusicPlanCues(state: PerformanceState, plan: MusicPlan): PerformanceState {
  const next = structuredClone(state);
  const planCues = plan.cues.map((cue) => ({
    time: cue.time,
    label: cue.label,
    intensity: cue.intensity,
    instruction: cue.instruction,
    fired: false,
  }));
  next.cues = mergeUnique(next.cues, planCues);
  return next;
}

function mergeUnique<T extends { time: number; label: string }>(a: T[], b: T[]): T[] {
  const seen = new Set(a.map((c) => `${c.time}|${c.label}`));
  const out = [...a];
  for (const item of b) {
    const key = `${item.time}|${item.label}`;
    if (!seen.has(key)) {
      out.push(item);
      seen.add(key);
    }
  }
  out.sort((x, y) => x.time - y.time);
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function countActive(state: PerformanceState): number {
  return Object.values(state.decks)
    .flatMap((d) => d.tracks)
    .filter((t) => !t.muted).length;
}

function findTrack(state: PerformanceState, trackId: string) {
  for (const deck of Object.values(state.decks)) {
    const track = deck.tracks.find((candidate) => candidate.id === trackId);
    if (track) {
      return track;
    }
  }
  throw new Error(`Track ${trackId} does not exist.`);
}

function removeTrack(state: PerformanceState, trackId: string): void {
  for (const deck of Object.values(state.decks)) {
    const index = deck.tracks.findIndex((track) => track.id === trackId);
    if (index >= 0) {
      deck.tracks.splice(index, 1);
      return;
    }
  }
}

function appendRollbackPoint(points: RollbackPoint[], snapshot: RollbackSnapshot): RollbackPoint[] {
  return [
    ...points,
    {
      id: snapshot.id,
      revision: snapshot.revision,
      reason: snapshot.reason,
      created_at: snapshot.created_at,
    },
  ].slice(-20);
}
