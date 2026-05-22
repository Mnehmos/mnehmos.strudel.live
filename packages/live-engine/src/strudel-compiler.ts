import type {
  ApplyPoint,
  DeckId,
  PerformanceState,
  SpeechManifest,
  Track,
  TrackRole,
} from "@mnehmos/strudel-schemas";

export type HostCommand =
  | {
      type: "full_sync";
      revision: number;
      bpm: number;
      cpm: number;
      meter: string;
      master_gain: number;
      source: string;
      tracks: CompiledTrack[];
      scene: Record<DeckId, string>;
    }
  | {
      type: "replace_track";
      apply_at: ApplyPoint;
      revision: number;
      track: CompiledTrack;
    }
  | {
      type: "remove_track";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
    }
  | {
      type: "set_pattern";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
      pattern: string;
      gain?: number;
    }
  | {
      type: "set_gain";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
      gain: number;
    }
  | {
      type: "mute";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
    }
  | {
      type: "unmute";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
    }
  | {
      type: "solo";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
    }
  | {
      type: "unsolo";
      apply_at: ApplyPoint;
      revision: number;
      track_id: string;
    }
  | {
      type: "set_bpm";
      apply_at: ApplyPoint;
      revision: number;
      bpm: number;
      cpm: number;
    }
  | {
      type: "set_scene";
      apply_at: ApplyPoint;
      revision: number;
      deck_id: DeckId;
      scene: string;
    }
  | {
      type: "set_master_gain";
      apply_at: ApplyPoint;
      revision: number;
      gain: number;
    }
  | {
      type: "set_safe_mode";
      revision: number;
      enabled: boolean;
      reason: string;
    }
  | {
      type: "schedule_speech";
      revision: number;
      apply_at: ApplyPoint;
      manifest: SpeechManifest;
    }
  | {
      type: "play_speech";
      revision: number;
      speech_id: string;
    }
  | {
      type: "mute_speech";
      revision: number;
      speech_id: string;
    }
  | {
      type: "panic";
      revision: number;
      reason: string;
    }
  | {
      type: "transport";
      revision: number;
      action: "play" | "stop" | "pause" | "resume";
    };

export interface CompiledTrack {
  id: string;
  deck_id: DeckId;
  role: TrackRole;
  muted: boolean;
  solo: boolean;
  gain: number;
  expression: string;
  pattern: string;
}

const roleSource: Record<TrackRole, { source: "sample" | "note"; instrument?: string }> = {
  "drums.kick": { source: "sample" },
  "drums.snare": { source: "sample" },
  "drums.hats": { source: "sample" },
  "drums.percussion": { source: "sample" },
  "bass.pulse": { source: "note", instrument: "sawtooth" },
  "bass.sub": { source: "note", instrument: "sine" },
  "texture.drone": { source: "note", instrument: "sawtooth" },
  "texture.noise": { source: "sample" },
  "harmony.pad": { source: "note", instrument: "triangle" },
  "melody.lead": { source: "note", instrument: "square" },
  "sting.alarm": { source: "sample" },
  "sting.impact": { source: "sample" },
  "control.duck": { source: "sample" },
};

export function compilePerformanceState(state: PerformanceState): HostCommand {
  const tracks = compileTracks(state);
  return {
    type: "full_sync",
    revision: state.revision,
    bpm: state.bpm,
    cpm: bpmToCpm(state.bpm),
    meter: state.meter,
    master_gain: state.master_gain,
    source: toStrudelSource(state),
    tracks,
    scene: {
      A: state.decks.A.scene,
      B: state.decks.B.scene,
    },
  };
}

export function compileTrack(track: Track, deckId: DeckId): CompiledTrack {
  return {
    id: track.id,
    deck_id: deckId,
    role: track.role,
    muted: track.muted,
    solo: track.solo,
    gain: track.gain,
    pattern: track.pattern,
    expression: compileTrackExpression(track),
  };
}

export function compileTrackExpression(track: Track): string {
  if (track.muted) {
    return "silence";
  }

  if (track.strudel) {
    const expression = track.strudel.expression.trim();
    if (expression === "silence" || track.strudel.append_gain === false) {
      return expression;
    }
    return `${expression}.gain(${numberLiteral(track.gain)})`;
  }

  const source = roleSource[track.role];
  const safePattern = JSON.stringify(track.pattern);
  const safeGain = numberLiteral(track.gain);

  if (source.source === "sample") {
    if (track.role === "control.duck") {
      return `s(${safePattern}).gain(0).duckorbit("2:4:5").duckattack(.08).duckdepth(".75:.55:.35")`;
    }
    return `s(${safePattern}).gain(${safeGain})`;
  }

  const instrument = JSON.stringify(source.instrument ?? "sawtooth");
  return `note(${safePattern}).s(${instrument}).gain(${safeGain})`;
}

export function toStrudelSource(state: PerformanceState): string {
  if (state.strudel.mode === "source") {
    return (state.strudel.source ?? "").trimEnd();
  }

  const lines = [`setcpm(${numberLiteral(bpmToCpm(state.bpm))})`, ""];

  const prelude = state.strudel.prelude.trim();
  if (prelude.length > 0) {
    lines.push("// Strudel prelude");
    lines.push(prelude);
    lines.push("");
  }

  for (const deckId of ["A", "B"] as const) {
    lines.push(`// Deck ${deckId}: ${state.decks[deckId].scene}`);
    for (const track of state.decks[deckId].tracks) {
      lines.push(`// ${track.id} ${track.role}`);
      lines.push(`$: ${compileTrackExpression(track)}`);
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

export function compileTracks(state: PerformanceState): CompiledTrack[] {
  return (["A", "B"] as const).flatMap((deckId) =>
    state.decks[deckId].tracks.map((track) => compileTrack(track, deckId)),
  );
}

export function bpmToCpm(bpm: number): number {
  return bpm / 4;
}

export function compilePatchChanges(
  state: PerformanceState,
  patch: { changes: import("@mnehmos/strudel-schemas").PatchChange[]; apply_at: ApplyPoint },
): HostCommand[] {
  const commands: HostCommand[] = [];
  const revision = state.revision;

  for (const change of patch.changes) {
    switch (change.op) {
      case "add_track": {
        const compiled = compileTrack(change.track, change.deck_id);
        commands.push({ type: "replace_track", apply_at: patch.apply_at, revision, track: compiled });
        break;
      }
      case "remove_track":
        commands.push({
          type: "remove_track",
          apply_at: patch.apply_at,
          revision,
          track_id: change.track_id,
        });
        break;
      case "set_pattern":
        commands.push({
          type: "set_pattern",
          apply_at: patch.apply_at,
          revision,
          track_id: change.track_id,
          pattern: change.pattern,
          gain: change.gain,
        });
        break;
      case "set_strudel": {
        const updated = findTrack(state, change.track_id);
        if (updated) {
          const track = {
            ...updated.track,
            strudel: change.strudel,
            pattern: change.pattern ?? updated.track.pattern,
            gain: change.gain ?? updated.track.gain,
          };
          commands.push({
            type: "replace_track",
            apply_at: patch.apply_at,
            revision,
            track: compileTrack(track, updated.deckId),
          });
        }
        break;
      }
      case "set_strudel_program":
        // The follow-up full_sync carries the complete program source.
        break;
      case "set_gain":
        commands.push({
          type: "set_gain",
          apply_at: patch.apply_at,
          revision,
          track_id: change.track_id,
          gain: change.gain,
        });
        break;
      case "set_role": {
        // No direct host op; emit a replace_track with new role using existing pattern data
        const existing = findTrack(state, change.track_id);
        if (existing) {
          const recompiled = compileTrack({ ...existing.track, role: change.role }, existing.deckId);
          commands.push({ type: "replace_track", apply_at: patch.apply_at, revision, track: recompiled });
        }
        break;
      }
      case "mute":
        commands.push({ type: "mute", apply_at: patch.apply_at, revision, track_id: change.track_id });
        break;
      case "unmute":
        commands.push({ type: "unmute", apply_at: patch.apply_at, revision, track_id: change.track_id });
        break;
      case "solo":
        commands.push({ type: "solo", apply_at: patch.apply_at, revision, track_id: change.track_id });
        break;
      case "unsolo":
        commands.push({ type: "unsolo", apply_at: patch.apply_at, revision, track_id: change.track_id });
        break;
      case "set_bpm":
        commands.push({
          type: "set_bpm",
          apply_at: patch.apply_at,
          revision,
          bpm: change.bpm,
          cpm: bpmToCpm(change.bpm),
        });
        break;
      case "set_scene":
        commands.push({
          type: "set_scene",
          apply_at: patch.apply_at,
          revision,
          deck_id: change.deck_id,
          scene: change.scene,
        });
        break;
      case "nudge_energy":
        // No direct host command; the host can read energy from full_sync after apply
        break;
      case "set_master_gain":
        commands.push({
          type: "set_master_gain",
          apply_at: patch.apply_at,
          revision,
          gain: change.gain,
        });
        break;
    }
  }

  return commands;
}

function findTrack(state: PerformanceState, trackId: string):
  | { deckId: DeckId; track: Track }
  | undefined {
  for (const deckId of ["A", "B"] as const) {
    const track = state.decks[deckId].tracks.find((t) => t.id === trackId);
    if (track) {
      return { deckId, track };
    }
  }
  return undefined;
}

function numberLiteral(value: number): string {
  return Number(value.toFixed(4)).toString();
}
