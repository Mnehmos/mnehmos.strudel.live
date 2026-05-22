import type {
  ApplyPoint,
  PerformancePatch,
  PerformanceState,
  QueuedPatch,
} from "@mnehmos/strudel-schemas";

export interface MusicalApplyTarget {
  apply_at: ApplyPoint;
  bar: number;
  beat: number;
  phrase: number;
  beats_until_apply: number;
}

export interface LiveStatePacket {
  transport: PerformanceState["transport"]["status"];
  bpm: number;
  bar: number;
  beat: number;
  phrase: number;
  current_scene: string;
  next_cue_in_seconds: number | null;
  next_cue_label: string | null;
  energy: number;
  master_gain: number;
  safe_mode: boolean;
  active_tracks: string[];
  queued_patches: Array<{
    patch_id: string;
    intent: string;
    target_bar: number | null;
    target_beat: number | null;
    apply_at: ApplyPoint;
  }>;
  recent_rollback_points: Array<{ id: string; revision: number; reason: string; created_at: string }>;
  safe_apply_points: ApplyPoint[];
  speech_active: boolean;
  speech_id: string | null;
}

export const beatsPerPhrase = 32; // 8 bars × 4 beats default

export function getBeatsPerBar(state: PerformanceState): number {
  const top = state.meter.split("/")[0] ?? "4";
  return parseInt(top, 10) || 4;
}

export function resolveApplyPoint(state: PerformanceState, applyAt: ApplyPoint): MusicalApplyTarget {
  const beatsPerBar = getBeatsPerBar(state);
  const currentBar = state.transport.bar;
  const currentBeat = Math.min(state.transport.beat, beatsPerBar);

  if (applyAt === "immediate") {
    return {
      apply_at: applyAt,
      bar: currentBar,
      beat: currentBeat,
      phrase: state.transport.phrase,
      beats_until_apply: 0,
    };
  }

  if (applyAt === "next_beat") {
    if (currentBeat >= beatsPerBar) {
      return {
        apply_at: applyAt,
        bar: currentBar + 1,
        beat: 1,
        phrase: state.transport.phrase,
        beats_until_apply: 1,
      };
    }
    return {
      apply_at: applyAt,
      bar: currentBar,
      beat: currentBeat + 1,
      phrase: state.transport.phrase,
      beats_until_apply: 1,
    };
  }

  if (applyAt === "next_bar") {
    const beatsUntil = beatsPerBar - currentBeat + 1;
    return {
      apply_at: applyAt,
      bar: currentBar + 1,
      beat: 1,
      phrase: state.transport.phrase,
      beats_until_apply: beatsUntil,
    };
  }

  if (applyAt === "next_4_bars") {
    const barsUntilBoundary = 4 - ((currentBar - 1) % 4);
    const beatsUntil = barsUntilBoundary * beatsPerBar - currentBeat + 1;
    return {
      apply_at: applyAt,
      bar: currentBar + barsUntilBoundary,
      beat: 1,
      phrase: state.transport.phrase + 1,
      beats_until_apply: beatsUntil,
    };
  }

  // next_phrase: every 8 bars
  const barsPerPhrase = 8;
  const barsUntilBoundary = barsPerPhrase - ((currentBar - 1) % barsPerPhrase);
  const beatsUntil = barsUntilBoundary * beatsPerBar - currentBeat + 1;
  return {
    apply_at: applyAt,
    bar: currentBar + barsUntilBoundary,
    beat: 1,
    phrase: state.transport.phrase + 1,
    beats_until_apply: beatsUntil,
  };
}

export function beatsToSeconds(bpm: number, beats: number): number {
  if (bpm <= 0) {
    return 0;
  }
  return (60 / bpm) * beats;
}

export function buildLiveStatePacket(state: PerformanceState, videoTimeSeconds?: number): LiveStatePacket {
  const nextCue =
    videoTimeSeconds === undefined ? null : state.cues.find((cue) => !cue.fired && cue.time >= videoTimeSeconds) ?? null;
  const activeTracks = Object.values(state.decks)
    .flatMap((deck) => deck.tracks)
    .filter((track) => !track.muted)
    .map((track) => track.id);

  return {
    transport: state.transport.status,
    bpm: state.bpm,
    bar: state.transport.bar,
    beat: state.transport.beat,
    phrase: state.transport.phrase,
    current_scene: state.decks.A.scene,
    next_cue_in_seconds:
      nextCue && videoTimeSeconds !== undefined ? Math.max(0, nextCue.time - videoTimeSeconds) : null,
    next_cue_label: nextCue?.label ?? null,
    energy: state.energy,
    master_gain: state.master_gain,
    safe_mode: state.safe_mode.enabled,
    active_tracks: activeTracks,
    queued_patches: state.queued_patches
      .filter((qp) => qp.status === "pending")
      .map((qp) => ({
        patch_id: qp.patch_id,
        intent: qp.patch.intent,
        target_bar: qp.target_bar ?? null,
        target_beat: qp.target_beat ?? null,
        apply_at: qp.patch.apply_at,
      })),
    recent_rollback_points: state.rollback_points
      .slice(-5)
      .map((r) => ({ id: r.id, revision: r.revision, reason: r.reason, created_at: r.created_at })),
    safe_apply_points: ["immediate", "next_beat", "next_bar", "next_4_bars", "next_phrase"],
    speech_active: false,
    speech_id: null,
  };
}

export interface ClockTickResult {
  bar: number;
  beat: number;
  phrase: number;
  bar_rolled: boolean;
  phrase_rolled: boolean;
}

export function advanceClock(
  state: Pick<PerformanceState, "transport" | "meter">,
  beats = 1,
): ClockTickResult {
  const beatsPerBar = parseInt(state.meter.split("/")[0] ?? "4", 10) || 4;
  let bar = state.transport.bar;
  let beat = state.transport.beat;
  let phrase = state.transport.phrase;
  let barRolled = false;
  let phraseRolled = false;

  for (let i = 0; i < beats; i += 1) {
    beat += 1;
    if (beat > beatsPerBar) {
      beat = 1;
      bar += 1;
      barRolled = true;
      if ((bar - 1) % 8 === 0) {
        phrase += 1;
        phraseRolled = true;
      }
    }
  }

  return { bar, beat, phrase, bar_rolled: barRolled, phrase_rolled: phraseRolled };
}

export interface PatchReadinessOptions {
  maxBeatsLate: number;
}

export const defaultPatchReadinessOptions: PatchReadinessOptions = {
  maxBeatsLate: 1,
};

export function isPatchReadyToApply(
  state: PerformanceState,
  queued: QueuedPatch,
  partial: Partial<PatchReadinessOptions> = {},
): { ready: boolean; missed_window: boolean; reason: string } {
  const options = { ...defaultPatchReadinessOptions, ...partial };
  const beatsPerBar = getBeatsPerBar(state);

  if (queued.status !== "pending") {
    return { ready: false, missed_window: false, reason: `status ${queued.status}` };
  }

  if (queued.patch.apply_at === "immediate") {
    return { ready: true, missed_window: false, reason: "immediate" };
  }

  if (queued.target_bar === undefined) {
    return { ready: false, missed_window: false, reason: "no target_bar" };
  }

  const targetAbsBeat = (queued.target_bar - 1) * beatsPerBar + (queued.target_beat ?? 1);
  const currentAbsBeat = (state.transport.bar - 1) * beatsPerBar + state.transport.beat;

  if (currentAbsBeat === targetAbsBeat) {
    return { ready: true, missed_window: false, reason: "at boundary" };
  }
  if (currentAbsBeat > targetAbsBeat) {
    if (currentAbsBeat - targetAbsBeat <= options.maxBeatsLate) {
      return { ready: true, missed_window: false, reason: "within slack window" };
    }
    return {
      ready: false,
      missed_window: true,
      reason: `missed window by ${currentAbsBeat - targetAbsBeat} beats`,
    };
  }
  return { ready: false, missed_window: false, reason: "waiting" };
}

export function buildQueuedPatch(
  state: PerformanceState,
  patch: PerformancePatch,
): QueuedPatch {
  const target = resolveApplyPoint(state, patch.apply_at);
  const id =
    patch.patch_id ?? `patch_${state.session_id}_${state.revision}_${Math.floor(Math.random() * 1_000_000)}`;
  return {
    patch_id: id,
    patch,
    status: "pending",
    enqueued_at: new Date().toISOString(),
    target_bar: target.bar,
    target_beat: target.beat,
    target_phrase: target.phrase,
    issues: [],
  };
}
