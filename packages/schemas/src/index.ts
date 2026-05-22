import { z } from "zod";

export const schemaVersion = "mnehmos.strudel.live.performance_state.v1" as const;

export const deckIdSchema = z.enum(["A", "B"]);

export const identifierSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_-]*$/i, "Use letters, numbers, underscores, and dashes.");

export const trackRoleSchema = z.enum([
  "drums.kick",
  "drums.snare",
  "drums.hats",
  "drums.percussion",
  "bass.pulse",
  "bass.sub",
  "texture.drone",
  "texture.noise",
  "harmony.pad",
  "melody.lead",
  "sting.alarm",
  "sting.impact",
  "control.duck",
]);

export const patternSchema = z.string().min(1).max(240);

export const strudelExpressionSchema = z.string().min(1).max(4000);

export const strudelProgramSourceSchema = z.string().min(1).max(20000);

export const strudelPreludeSchema = z.string().max(8000).default("");

export const strudelTrackSchema = z.object({
  expression: strudelExpressionSchema,
  append_gain: z.boolean().default(true),
});

export const strudelProgramSchema = z.object({
  mode: z.enum(["tracks", "source"]).default("tracks"),
  prelude: strudelPreludeSchema,
  source: strudelProgramSourceSchema.optional(),
});

export const applyPointSchema = z.enum([
  "immediate",
  "next_beat",
  "next_bar",
  "next_4_bars",
  "next_phrase",
]);

export const meterSchema = z
  .string()
  .regex(/^[1-9][0-9]?\/(2|4|8|16)$/, "Meter must look like 4/4, 3/4, or 7/8.");

export const clockSchema = z.object({
  mode: z.enum(["internal", "midi", "osc", "video"]).default("internal"),
  quantize: applyPointSchema.default("next_bar"),
  latency_ms: z.number().int().min(0).max(500).default(80),
});

export const transportSchema = z.object({
  status: z.enum(["stopped", "playing", "paused", "panic"]).default("stopped"),
  bar: z.number().int().min(1).default(1),
  beat: z.number().int().min(1).default(1),
  phrase: z.number().int().min(1).default(1),
});

export const trackSchema = z.object({
  id: identifierSchema,
  role: trackRoleSchema,
  pattern: patternSchema,
  gain: z.number().min(0).max(1).default(0.5),
  muted: z.boolean().default(false),
  solo: z.boolean().default(false),
  sample: identifierSchema.optional(),
  strudel: strudelTrackSchema.optional(),
  notes: z.string().max(240).optional(),
  mutation: z
    .object({
      probability: z.number().min(0).max(1).default(0),
      cadence_bars: z.number().int().min(1).max(64).default(8),
      knobs: z.array(identifierSchema).max(16).default([]),
    })
    .optional(),
});

export const deckSchema = z.object({
  scene: identifierSchema,
  tracks: z.array(trackSchema).max(32).default([]),
});

export const cueSchema = z.object({
  time: z.number().min(0),
  label: z.string().min(1).max(120),
  intensity: z.number().min(0).max(1).default(0.5),
  instruction: z.string().max(500).default(""),
  fired: z.boolean().default(false),
});

export const rollbackPointSchema = z.object({
  id: identifierSchema,
  revision: z.number().int().min(0),
  reason: z.string().max(240),
  created_at: z.string().datetime(),
});

export const safeModeSchema = z.object({
  enabled: z.boolean().default(false),
  reason: z.string().max(240).default(""),
  activated_at: z.string().datetime().optional(),
});

export const speechIntentSchema = z.object({
  id: identifierSchema,
  text: z.string().min(1).max(1000),
  voice: z
    .enum(["alloy", "ash", "ballad", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer", "verse"])
    .default("coral"),
  model: z.enum(["gpt-4o-mini-tts", "gpt-4o-tts", "tts-1", "tts-1-hd"]).default("gpt-4o-mini-tts"),
  instructions: z.string().max(800).default(""),
  apply_at: applyPointSchema.default("next_bar"),
  gain: z.number().min(0).max(0.85).default(0.55),
  duck_music: z.boolean().default(true),
  duck_depth: z.number().min(0).max(0.9).default(0.55),
  max_duration_seconds: z.number().min(0.5).max(20).default(8),
  disclosure: z.string().max(240).default("AI-generated voice"),
  requested_by: z.enum(["llm", "human", "system"]).default("llm"),
  requested_at: z.string().datetime().optional(),
});

export const speechManifestSchema = z.object({
  speech_id: identifierSchema,
  session_id: identifierSchema,
  model: z.string(),
  voice: z.string(),
  text_hash: z.string(),
  output_path: z.string(),
  format: z.enum(["wav", "mp3", "opus", "aac", "flac", "pcm"]).default("wav"),
  duration_estimate_seconds: z.number().min(0),
  gain: z.number().min(0).max(1).default(0.55),
  duck_music: z.boolean().default(true),
  duck_depth: z.number().min(0).max(0.9).default(0.55),
  disclosure: z.string().default("AI-generated voice"),
  created_at: z.string().datetime(),
});

export const queuedPatchStatusSchema = z.enum([
  "pending",
  "applied",
  "rejected",
  "expired",
  "rolled_back",
]);

const trackTargetChangeSchema = z.object({
  track_id: identifierSchema,
});

export const patchChangeSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add_track"),
    deck_id: deckIdSchema,
    track: trackSchema,
  }),
  z.object({
    op: z.literal("remove_track"),
    track_id: identifierSchema,
  }),
  z.object({
    op: z.literal("set_pattern"),
    track_id: identifierSchema,
    pattern: patternSchema,
    gain: z.number().min(0).max(1).optional(),
  }),
  z.object({
    op: z.literal("set_strudel"),
    track_id: identifierSchema,
    strudel: strudelTrackSchema,
    pattern: patternSchema.optional(),
    gain: z.number().min(0).max(1).optional(),
  }),
  z.object({
    op: z.literal("set_strudel_program"),
    strudel: strudelProgramSchema,
  }),
  z.object({
    op: z.literal("set_role"),
    track_id: identifierSchema,
    role: trackRoleSchema,
  }),
  z.object({
    op: z.literal("set_gain"),
    track_id: identifierSchema,
    gain: z.number().min(0).max(1),
  }),
  trackTargetChangeSchema.extend({
    op: z.literal("mute"),
  }),
  trackTargetChangeSchema.extend({
    op: z.literal("unmute"),
  }),
  trackTargetChangeSchema.extend({
    op: z.literal("solo"),
  }),
  trackTargetChangeSchema.extend({
    op: z.literal("unsolo"),
  }),
  z.object({
    op: z.literal("set_bpm"),
    bpm: z.number().min(40).max(180),
  }),
  z.object({
    op: z.literal("set_scene"),
    deck_id: deckIdSchema,
    scene: identifierSchema,
  }),
  z.object({
    op: z.literal("nudge_energy"),
    energy: z.number().min(0).max(1),
  }),
  z.object({
    op: z.literal("set_master_gain"),
    gain: z.number().min(0).max(1),
  }),
]);

export const performancePatchSchema = z.object({
  type: z.literal("performance_patch"),
  patch_id: identifierSchema.optional(),
  intent: z.string().min(1).max(500),
  apply_at: applyPointSchema.default("next_bar"),
  changes: z.array(patchChangeSchema).min(1).max(16),
  requested_by: z.enum(["llm", "human", "clio", "svs", "system"]).default("llm"),
  requested_at: z.string().datetime().optional(),
  rollback_point_id: identifierSchema.optional(),
});

export const queuedPatchSchema = z.object({
  patch_id: identifierSchema,
  patch: performancePatchSchema,
  status: queuedPatchStatusSchema.default("pending"),
  enqueued_at: z.string().datetime(),
  target_bar: z.number().int().min(1).optional(),
  target_beat: z.number().int().min(1).optional(),
  target_phrase: z.number().int().min(1).optional(),
  applied_at_revision: z.number().int().min(0).optional(),
  issues: z.array(z.unknown()).default([]),
});

export const musicPlanCueSchema = z.object({
  time: z.number().min(0),
  label: z.string().min(1).max(120),
  intensity: z.number().min(0).max(1).default(0.5),
  instruction: z.string().max(500).default(""),
});

export const musicPlanSectionSchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
  label: z.string().min(1).max(120),
  energy: z.number().min(0).max(1),
  instruction: z.string().max(500).optional(),
});

export const musicPlanSchema = z.object({
  video_id: identifierSchema,
  duration: z.number().positive(),
  bpm: z.number().min(40).max(180),
  style: identifierSchema,
  sections: z.array(musicPlanSectionSchema).min(1),
  cues: z.array(musicPlanCueSchema).default([]),
  instructions: z.string().max(2000).optional(),
});

export const performanceStateSchema = z.object({
  schema_version: z.literal(schemaVersion).default(schemaVersion),
  session_id: identifierSchema,
  bpm: z.number().min(40).max(180),
  meter: meterSchema.default("4/4"),
  key: z.string().min(1).max(64).default("D minor"),
  style: identifierSchema.default("cold_briefing"),
  energy: z.number().min(0).max(1).default(0.35),
  master_gain: z.number().min(0).max(1).default(0.85),
  clock: clockSchema.default({ mode: "internal", quantize: "next_bar", latency_ms: 80 }),
  transport: transportSchema.default({ status: "stopped", bar: 1, beat: 1, phrase: 1 }),
  safe_mode: safeModeSchema.default({ enabled: false, reason: "" }),
  strudel: strudelProgramSchema.default({ mode: "tracks", prelude: "" }),
  decks: z.object({
    A: deckSchema,
    B: deckSchema,
  }),
  cues: z.array(cueSchema).default([]),
  revision: z.number().int().min(0).default(0),
  rollback_points: z.array(rollbackPointSchema).default([]),
  queued_patches: z.array(queuedPatchSchema).default([]),
  speech_manifests: z.array(speechManifestSchema).default([]),
});

export type ApplyPoint = z.infer<typeof applyPointSchema>;
export type Cue = z.infer<typeof cueSchema>;
export type DeckId = z.infer<typeof deckIdSchema>;
export type MusicPlan = z.infer<typeof musicPlanSchema>;
export type MusicPlanSection = z.infer<typeof musicPlanSectionSchema>;
export type MusicPlanCue = z.infer<typeof musicPlanCueSchema>;
export type PatchChange = z.infer<typeof patchChangeSchema>;
export type PerformancePatch = z.infer<typeof performancePatchSchema>;
export type PerformanceState = z.infer<typeof performanceStateSchema>;
export type QueuedPatch = z.infer<typeof queuedPatchSchema>;
export type QueuedPatchStatus = z.infer<typeof queuedPatchStatusSchema>;
export type RollbackPoint = z.infer<typeof rollbackPointSchema>;
export type SafeMode = z.infer<typeof safeModeSchema>;
export type SpeechIntent = z.infer<typeof speechIntentSchema>;
export type SpeechManifest = z.infer<typeof speechManifestSchema>;
export type Track = z.infer<typeof trackSchema>;
export type TrackRole = z.infer<typeof trackRoleSchema>;
