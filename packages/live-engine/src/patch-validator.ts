import {
  type PatchChange,
  type PerformancePatch,
  type PerformanceState,
  type Track,
  performancePatchSchema,
  performanceStateSchema,
  speechIntentSchema,
} from "@mnehmos/strudel-schemas";

export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  code: string;
  message: string;
  path: string;
  severity: ValidationSeverity;
}

export interface ValidationOptions {
  allowedSamples: readonly string[];
  maxActiveTracks: number;
  maxBpmDelta: number;
  maxTrackGain: number;
  maxMasterGain: number;
  minBpm: number;
  maxBpm: number;
  requireRollbackForDestructive: boolean;
  blockedInSafeMode: readonly string[];
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  state?: PerformanceState;
  patch?: PerformancePatch;
}

export const defaultValidationOptions: ValidationOptions = {
  // Canonical Dirt-Samples folder names — github.com/tidalcycles/Dirt-Samples.
  // Strudel ships these as built-ins; the LLM may reference any of them.
  // A few project-internal aliases (jbreak, tbd, jsd, jcp, ride, crash, gong,
  // impact, alarm, top) are kept so older templates and the alarm/sting roles
  // still validate.
  allowedSamples: [
    "808", "808bd", "808cy", "808hc", "808ht", "808lc", "808lt", "808mc", "808mt", "808oh", "808sd",
    "909", "ab", "ade", "ades2", "ades3", "ades4", "alex", "alphabet", "amencutup", "armora", "arp",
    "arpy", "auto", "baa", "baa2", "bass", "bass0", "bass1", "bass2", "bass3", "bassdm", "bassfoo",
    "battles", "bd", "bend", "bev", "bin", "birds", "birds3", "bleep", "blip", "blue", "bottle",
    "breaks125", "breaks152", "breaks157", "breaks165", "breath", "bubble", "can", "casio", "cb",
    "cc", "chin", "circus", "clak", "click", "clubkick", "co", "coins", "control", "cosmicg", "cp",
    "cr", "crow", "d", "db", "diphone", "diphone2", "dist", "dork2", "dorkbot", "dr", "dr2", "dr55",
    "dr_few", "drum", "drumtraks", "e", "east", "electro1", "em2", "erk", "f", "feel", "feelfx",
    "fest", "fire", "flick", "fm", "foo", "future", "gab", "gabba", "gabbaloud", "gabbalouder",
    "glasstap", "glitch", "glitch2", "gretsch", "gtr", "h", "hand", "hardcore", "hardkick", "haw",
    "hc", "hh", "hh27", "hit", "hmm", "ho", "hoover", "house", "ht", "if", "ifdrums", "incoming",
    "industrial", "insect", "invaders", "jazz", "jungbass", "jungle", "juno", "jvbass", "kicklinn",
    "koy", "kurt", "latibro", "led", "less", "lighter", "linnhats", "lt", "made", "made2", "mash",
    "mash2", "metal", "miniyeah", "monsterb", "moog", "mouth", "mp3", "msg", "mt", "mute",
    "newnotes", "noise", "noise2", "notes", "num", "numbers", "oc", "odx", "off", "outdoor", "pad",
    "padlong", "pebbles", "perc", "peri", "pluck", "popkick", "print", "proc", "procshort", "psr",
    "rave", "rave2", "ravemono", "realclaps", "reverbkick", "rm", "rs", "sax", "sd", "seawolf",
    "sequential", "sf", "sheffield", "short", "sid", "simplesine", "sitar", "sn", "space",
    "speakspell", "speech", "speechless", "speedupdown", "stab", "stomp", "subroc3d", "sugar",
    "sundance", "tabla", "tabla2", "tablex", "tacscan", "tech", "techno", "tink", "tok", "toys",
    "trump", "ul", "ulgab", "uxay", "v", "voodoo", "wind", "wobble", "world", "xmas", "yeah",
    // Project-internal aliases for cue roles and prior templates:
    "ride", "crash", "gong", "impact", "alarm", "top", "break", "jbreak", "tbd", "jsd", "jcp",
    "oh", "rim",
    // Strudel built-in synths / oscillators (callable via s("...") even though they
    // are not Dirt folders). Allow-listed so drum/sting/duck role patterns can
    // reference them without tripping the unknown-sample check.
    "sawtooth", "square", "sine", "triangle", "pulse",
    "supersaw", "supr", "sbd", "dbd", "dsd",
    "white", "pink", "brown",
    "wt_comp", "wt_acid", "wt_steam", "wt_organ",
  ],
  maxActiveTracks: 12,
  maxBpmDelta: 18,
  maxTrackGain: 0.85,
  maxMasterGain: 0.95,
  minBpm: 40,
  maxBpm: 180,
  requireRollbackForDestructive: true,
  blockedInSafeMode: ["add_track", "remove_track", "set_bpm", "set_master_gain", "set_strudel_program"],
};

const destructiveOps = new Set<PatchChange["op"]>([
  "remove_track",
  "set_bpm",
  "set_master_gain",
  "set_role",
]);

const forbiddenPatternTokens: Array<{ code: string; pattern: RegExp; message: string }> = [
  { code: "pattern.eval", pattern: /\beval\s*\(/i, message: "Patterns cannot call eval()." },
  { code: "pattern.fetch", pattern: /\bfetch\s*\(/i, message: "Patterns cannot call fetch()." },
  { code: "pattern.import", pattern: /\bimport\s*(\(|["'])/i, message: "Patterns cannot import code." },
  { code: "pattern.require", pattern: /\brequire\s*\(/i, message: "Patterns cannot require modules." },
  { code: "pattern.function", pattern: /\bFunction\s*\(/i, message: "Patterns cannot construct functions." },
  {
    code: "pattern.process",
    pattern: /\b(process|globalThis|window|document|self|Worker|XMLHttpRequest)\b/i,
    message: "Patterns cannot touch host globals.",
  },
  { code: "pattern.script_tag", pattern: /<\s*script/i, message: "Patterns cannot contain script tags." },
  { code: "pattern.statement", pattern: /[;{}]/, message: "Patterns must be mini-notation, not JavaScript statements." },
  { code: "pattern.quote", pattern: /["'`]/, message: "Pattern text cannot contain quotes." },
];

const forbiddenStrudelExpressionTokens: Array<{ code: string; pattern: RegExp; message: string }> = [
  { code: "strudel.eval", pattern: /\beval\s*\(/i, message: "Strudel expressions cannot call eval()." },
  { code: "strudel.fetch", pattern: /\bfetch\s*\(/i, message: "Strudel expressions cannot call fetch()." },
  { code: "strudel.import", pattern: /\bimport\s*(\(|["'])/i, message: "Strudel expressions cannot import code." },
  { code: "strudel.require", pattern: /\brequire\s*\(/i, message: "Strudel expressions cannot require modules." },
  { code: "strudel.function", pattern: /\bFunction\s*\(/i, message: "Strudel expressions cannot construct functions." },
  {
    code: "strudel.process",
    pattern: /\b(process|globalThis|window|document|self|Worker|XMLHttpRequest|localStorage|sessionStorage|navigator|location)\b/i,
    message: "Strudel expressions cannot touch host globals.",
  },
  { code: "strudel.prototype", pattern: /\b(__proto__|prototype|constructor)\b/i, message: "Strudel expressions cannot access prototypes." },
  { code: "strudel.script_tag", pattern: /<\s*script/i, message: "Strudel expressions cannot contain script tags." },
  { code: "strudel.statement", pattern: /[;{}]/, message: "Strudel expressions must be a single expression, not statements." },
  { code: "strudel.assignment", pattern: /(^|[^=!<>])=(?!=)/, message: "Strudel expressions cannot assign values." },
  { code: "strudel.arrow", pattern: /=>/, message: "Strudel expressions cannot define functions." },
  { code: "strudel.keyword", pattern: /\b(new|class|while|for|return|await|async|try|catch|throw)\b/i, message: "Strudel expressions cannot use JavaScript control flow." },
  { code: "strudel.reactive_prefix", pattern: /^\s*\$:/m, message: "Use only the expression body; the compiler adds the $: prefix." },
];

const strudelExpressionRootPattern =
  /^\s*(?:(?:s|sound|note|n|freq|stack|cat|seq|arrange)\s*\(|silence\s*(?:\.|$))/;

const forbiddenStrudelProgramTokens: Array<{ code: string; pattern: RegExp; message: string }> = [
  { code: "strudel_program.eval", pattern: /\beval\s*\(/i, message: "Strudel programs cannot call eval()." },
  { code: "strudel_program.fetch", pattern: /\bfetch\s*\(/i, message: "Strudel programs cannot call fetch()." },
  { code: "strudel_program.import", pattern: /\bimport\s*(\(|["'])/i, message: "Strudel programs cannot import code." },
  { code: "strudel_program.require", pattern: /\brequire\s*\(/i, message: "Strudel programs cannot require modules." },
  { code: "strudel_program.function", pattern: /\bFunction\s*\(/i, message: "Strudel programs cannot construct functions." },
  {
    code: "strudel_program.process",
    pattern: /\b(process|globalThis|window|document|self|Worker|XMLHttpRequest|localStorage|sessionStorage|navigator|location)\b/i,
    message: "Strudel programs cannot touch host globals.",
  },
  { code: "strudel_program.prototype", pattern: /\b(__proto__|prototype|constructor)\b/i, message: "Strudel programs cannot access prototypes." },
  { code: "strudel_program.script_tag", pattern: /<\s*script/i, message: "Strudel programs cannot contain script tags." },
  { code: "strudel_program.loop", pattern: /\b(while|for)\s*\(/i, message: "Strudel programs cannot define loops." },
  { code: "strudel_program.keyword", pattern: /\b(new|class|await|async|try|catch|throw)\b/i, message: "Strudel programs cannot use unsafe JavaScript control flow." },
];

export function validatePatch(
  stateInput: unknown,
  patchInput: unknown,
  partialOptions: Partial<ValidationOptions> = {},
): ValidationResult {
  const options = { ...defaultValidationOptions, ...partialOptions };
  const issues: ValidationIssue[] = [];
  const stateResult = performanceStateSchema.safeParse(stateInput);
  const patchResult = performancePatchSchema.safeParse(patchInput);

  if (!stateResult.success) {
    for (const issue of stateResult.error.issues) {
      issues.push({
        code: "state.schema",
        message: issue.message,
        path: issue.path.join("."),
        severity: "error",
      });
    }
  }

  if (!patchResult.success) {
    for (const issue of patchResult.error.issues) {
      issues.push({
        code: "patch.schema",
        message: issue.message,
        path: issue.path.join("."),
        severity: "error",
      });
    }
  }

  if (!stateResult.success || !patchResult.success) {
    return { ok: false, issues };
  }

  const state = stateResult.data;
  const patch = patchResult.data;
  const trackIndex = indexTracks(state);
  validateUniqueTrackIds(state, issues);
  validateStrudelProgram(state.strudel, "strudel", issues);

  if (state.safe_mode.enabled) {
    for (const change of patch.changes) {
      if (options.blockedInSafeMode.includes(change.op)) {
        addIssue(issues, "safe_mode.blocked", "changes", `Operation ${change.op} is blocked in safe mode (${state.safe_mode.reason || "no reason"}).`);
      }
    }
  }

  if (options.requireRollbackForDestructive) {
    const hasDestructive = patch.changes.some((c) => destructiveOps.has(c.op));
    if (hasDestructive && state.rollback_points.length === 0) {
      addIssue(
        issues,
        "rollback.missing_point",
        "changes",
        "Destructive operations require at least one prior rollback point.",
      );
    }
  }

  let projectedActiveTracks = countActiveTracks(state);
  let projectedBpm = state.bpm;

  patch.changes.forEach((change, index) => {
    const path = `changes.${index}`;

    switch (change.op) {
      case "add_track":
        if (trackIndex.has(change.track.id)) {
          addIssue(issues, "track.duplicate", `${path}.track.id`, `Track ${change.track.id} already exists.`);
        }
        validateTrack(change.track, `${path}.track`, issues, options);
        if (!change.track.muted) {
          projectedActiveTracks += 1;
        }
        break;

      case "remove_track":
        if (!trackIndex.has(change.track_id)) {
          addIssue(issues, "track.unknown", `${path}.track_id`, `Track ${change.track_id} does not exist.`);
        } else if (!trackIndex.get(change.track_id)?.track.muted) {
          projectedActiveTracks -= 1;
        }
        break;

      case "set_pattern":
        validateExistingTrack(change, trackIndex, path, issues);
        validatePattern(change.pattern, `${path}.pattern`, issues, options, trackIndex.get(change.track_id)?.track);
        if (change.gain !== undefined) {
          validateGain(change.gain, `${path}.gain`, issues, options);
        }
        break;

      case "set_strudel":
        validateExistingTrack(change, trackIndex, path, issues);
        validateStrudelExpression(change.strudel.expression, `${path}.strudel.expression`, issues);
        if (change.pattern !== undefined) {
          validatePattern(change.pattern, `${path}.pattern`, issues, options, trackIndex.get(change.track_id)?.track);
        }
        if (change.gain !== undefined) {
          validateGain(change.gain, `${path}.gain`, issues, options);
        }
        break;

      case "set_strudel_program":
        validateStrudelProgram(change.strudel, `${path}.strudel`, issues);
        break;

      case "set_role":
      case "set_gain":
      case "mute":
      case "unmute":
      case "solo":
      case "unsolo":
        validateExistingTrack(change, trackIndex, path, issues);
        if (change.op === "set_gain") {
          validateGain(change.gain, `${path}.gain`, issues, options);
        }
        if (change.op === "mute") {
          const track = trackIndex.get(change.track_id)?.track;
          if (track && !track.muted) projectedActiveTracks -= 1;
        }
        if (change.op === "unmute") {
          const track = trackIndex.get(change.track_id)?.track;
          if (track && track.muted) projectedActiveTracks += 1;
        }
        break;

      case "set_bpm":
        projectedBpm = change.bpm;
        validateBpmChange(state.bpm, change.bpm, `${path}.bpm`, issues, options);
        break;

      case "set_master_gain":
        if (change.gain > options.maxMasterGain) {
          addIssue(issues, "master_gain.ceiling", `${path}.gain`, `Master gain ${change.gain} exceeds ceiling ${options.maxMasterGain}.`);
        }
        break;

      case "set_scene":
      case "nudge_energy":
        break;
    }
  });

  if (projectedBpm < options.minBpm || projectedBpm > options.maxBpm) {
    addIssue(issues, "bpm.range", "bpm", `BPM must stay between ${options.minBpm} and ${options.maxBpm}.`);
  }

  if (projectedActiveTracks > options.maxActiveTracks) {
    addIssue(
      issues,
      "tracks.too_many_active",
      "changes",
      `Patch would create ${projectedActiveTracks} active tracks; limit is ${options.maxActiveTracks}.`,
    );
  }

  return {
    ok: issues.every((issue) => issue.severity !== "error"),
    issues,
    state,
    patch,
  };
}

function validateStrudelProgram(
  program: PerformanceState["strudel"],
  path: string,
  issues: ValidationIssue[],
): void {
  validateStrudelProgramText(program.prelude, `${path}.prelude`, issues, { allowEmpty: true });

  if (program.mode === "source") {
    if (!program.source || program.source.trim().length === 0) {
      addIssue(issues, "strudel_program.source_required", `${path}.source`, "Source mode requires a Strudel source string.");
    } else {
      validateStrudelProgramText(program.source, `${path}.source`, issues, { allowEmpty: false });
      if (!/^\s*(?:setcpm|setCpm|\$:|[a-z_$][\w$]*\s*=|const\s+|let\s+|var\s+|register\s*\(|stack\s*\(|s\s*\(|note\s*\(|n\s*\()/im.test(program.source)) {
        addIssue(
          issues,
          "strudel_program.root",
          `${path}.source`,
          "Source mode must look like Strudel code: setcpm(...), $: pattern lines, declarations, register(...), or pattern expressions.",
        );
      }
    }
  } else if (program.source && program.source.trim().length > 0) {
    addIssue(issues, "strudel_program.source_inactive", `${path}.source`, "Use mode source to evaluate full Strudel source.");
  }
}

function validateStrudelProgramText(
  source: string,
  path: string,
  issues: ValidationIssue[],
  options: { allowEmpty: boolean },
): void {
  if (source.trim().length === 0) {
    if (!options.allowEmpty) {
      addIssue(issues, "strudel_program.empty", path, "Strudel source cannot be empty.");
    }
    return;
  }

  for (const forbidden of forbiddenStrudelProgramTokens) {
    if (forbidden.pattern.test(source)) {
      addIssue(issues, forbidden.code, path, forbidden.message);
    }
  }

  for (const quote of ['"', "'", "`"] as const) {
    if (!isBalancedQuote(source, quote)) {
      addIssue(issues, "strudel_program.unbalanced_quote", path, `Strudel program has an unbalanced ${quote} quote.`);
    }
  }

  for (const bracket of [
    ["[", "]"],
    ["(", ")"],
    ["{", "}"],
  ] as const) {
    if (!isBalanced(source, bracket[0], bracket[1])) {
      addIssue(issues, "strudel_program.unbalanced", path, `Strudel program has unbalanced ${bracket[0]}${bracket[1]} brackets.`);
    }
  }
}

function validateTrack(track: Track, path: string, issues: ValidationIssue[], options: ValidationOptions): void {
  validatePattern(track.pattern, `${path}.pattern`, issues, options, track);
  if (track.strudel) {
    validateStrudelExpression(track.strudel.expression, `${path}.strudel.expression`, issues);
  }
  validateGain(track.gain, `${path}.gain`, issues, options);
}

function validatePattern(
  pattern: string,
  path: string,
  issues: ValidationIssue[],
  options: ValidationOptions,
  track?: Track,
): void {
  for (const forbidden of forbiddenPatternTokens) {
    if (forbidden.pattern.test(pattern)) {
      addIssue(issues, forbidden.code, path, forbidden.message);
    }
  }

  for (const bracket of [
    ["[", "]"],
    ["(", ")"],
    ["<", ">"],
  ] as const) {
    if (!isBalanced(pattern, bracket[0], bracket[1])) {
      addIssue(issues, "pattern.unbalanced", path, `Pattern has unbalanced ${bracket[0]}${bracket[1]} brackets.`);
    }
  }

  if (track?.role.startsWith("drums.") || track?.role.startsWith("sting.") || track?.role === "control.duck") {
    for (const sample of extractSampleNames(pattern)) {
      if (!options.allowedSamples.includes(sample)) {
        addIssue(issues, "sample.not_allowed", path, `Sample ${sample} is not allowlisted.`);
      }
    }
  }
}

function validateGain(
  gain: number,
  path: string,
  issues: ValidationIssue[],
  options: ValidationOptions,
): void {
  if (gain > options.maxTrackGain) {
    addIssue(issues, "gain.ceiling", path, `Track gain ${gain} exceeds ceiling ${options.maxTrackGain}.`);
  }
}

function validateStrudelExpression(expression: string, path: string, issues: ValidationIssue[]): void {
  for (const forbidden of forbiddenStrudelExpressionTokens) {
    if (forbidden.pattern.test(expression)) {
      addIssue(issues, forbidden.code, path, forbidden.message);
    }
  }

  if (!strudelExpressionRootPattern.test(expression)) {
    addIssue(
      issues,
      "strudel.root",
      path,
      "Strudel expressions must start with a pattern source such as s(...), note(...), n(...), stack(...), or silence.",
    );
  }

  for (const quote of ['"', "'", "`"] as const) {
    if (!isBalancedQuote(expression, quote)) {
      addIssue(issues, "strudel.unbalanced_quote", path, `Strudel expression has an unbalanced ${quote} quote.`);
    }
  }

  for (const bracket of [
    ["[", "]"],
    ["(", ")"],
    ["<", ">"],
  ] as const) {
    if (!isBalanced(expression, bracket[0], bracket[1])) {
      addIssue(issues, "strudel.unbalanced", path, `Strudel expression has unbalanced ${bracket[0]}${bracket[1]} brackets.`);
    }
  }
}

function validateBpmChange(
  currentBpm: number,
  nextBpm: number,
  path: string,
  issues: ValidationIssue[],
  options: ValidationOptions,
): void {
  if (Math.abs(nextBpm - currentBpm) > options.maxBpmDelta) {
    addIssue(
      issues,
      "bpm.jump",
      path,
      `BPM change from ${currentBpm} to ${nextBpm} exceeds max delta ${options.maxBpmDelta}.`,
    );
  }
}

function validateExistingTrack(
  change: Extract<PatchChange, { track_id: string }>,
  trackIndex: Map<string, { deckId: "A" | "B"; track: Track; index: number }>,
  path: string,
  issues: ValidationIssue[],
): void {
  if (!trackIndex.has(change.track_id)) {
    addIssue(issues, "track.unknown", `${path}.track_id`, `Track ${change.track_id} does not exist.`);
  }
}

function validateUniqueTrackIds(state: PerformanceState, issues: ValidationIssue[]): void {
  const seen = new Set<string>();
  for (const [deckId, deck] of Object.entries(state.decks)) {
    for (const track of deck.tracks) {
      if (seen.has(track.id)) {
        addIssue(issues, "track.duplicate_state", `decks.${deckId}.tracks`, `Track ${track.id} appears more than once.`);
      }
      seen.add(track.id);
    }
  }
}

function indexTracks(state: PerformanceState): Map<string, { deckId: "A" | "B"; track: Track; index: number }> {
  const index = new Map<string, { deckId: "A" | "B"; track: Track; index: number }>();

  for (const deckId of ["A", "B"] as const) {
    state.decks[deckId].tracks.forEach((track, trackIndex) => {
      index.set(track.id, { deckId, track, index: trackIndex });
    });
  }

  return index;
}

function countActiveTracks(state: PerformanceState): number {
  return Object.values(state.decks)
    .flatMap((deck) => deck.tracks)
    .filter((track) => !track.muted).length;
}

function extractSampleNames(pattern: string): string[] {
  const samples = new Set<string>();
  const matches = pattern.matchAll(/[a-z][a-z0-9_-]*/gi);

  for (const match of matches) {
    const sample = match[0].toLowerCase();
    if (!/^[a-g](b|#)?[0-9]?$/i.test(sample)) {
      samples.add(sample);
    }
  }

  return [...samples];
}

function isBalanced(value: string, open: string, close: string): boolean {
  let depth = 0;
  for (const char of value) {
    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth < 0) {
        return false;
      }
    }
  }
  return depth === 0;
}

function isBalancedQuote(value: string, quote: string): boolean {
  let inQuote = false;
  let escaped = false;
  for (const char of value) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === quote) {
      inQuote = !inQuote;
    }
  }
  return !inQuote;
}

function addIssue(issues: ValidationIssue[], code: string, path: string, message: string): void {
  issues.push({ code, message, path, severity: "error" });
}

const forbiddenSpeechTokens: Array<{ code: string; pattern: RegExp; message: string }> = [
  { code: "speech.script_tag", pattern: /<\s*script/i, message: "Speech text cannot contain script tags." },
  { code: "speech.url", pattern: /https?:\/\//i, message: "Speech text cannot contain URLs." },
  { code: "speech.eval", pattern: /\beval\s*\(/i, message: "Speech text cannot contain eval()." },
];

export interface SpeechValidationOptions {
  maxTextLength: number;
  maxDurationSeconds: number;
  maxGain: number;
  requireDisclosure: boolean;
  forbiddenSubstrings: readonly string[];
}

export const defaultSpeechValidationOptions: SpeechValidationOptions = {
  maxTextLength: 900,
  maxDurationSeconds: 12,
  maxGain: 0.8,
  requireDisclosure: true,
  forbiddenSubstrings: [],
};

export function validateSpeechIntent(
  intent: unknown,
  partial: Partial<SpeechValidationOptions> = {},
): ValidationResult {
  const options = { ...defaultSpeechValidationOptions, ...partial };
  const issues: ValidationIssue[] = [];

  const parsed = speechIntentSchema.safeParse(intent);

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        code: "speech.schema",
        message: issue.message,
        path: issue.path.join("."),
        severity: "error",
      });
    }
    return { ok: false, issues };
  }

  const value = parsed.data;

  if (value.text.length > options.maxTextLength) {
    addIssue(issues, "speech.too_long", "text", `Text length ${value.text.length} exceeds max ${options.maxTextLength}.`);
  }

  if (value.max_duration_seconds > options.maxDurationSeconds) {
    addIssue(
      issues,
      "speech.duration_excessive",
      "max_duration_seconds",
      `Max duration ${value.max_duration_seconds}s exceeds policy ${options.maxDurationSeconds}s.`,
    );
  }

  if (value.gain > options.maxGain) {
    addIssue(issues, "speech.gain_ceiling", "gain", `Speech gain ${value.gain} exceeds ceiling ${options.maxGain}.`);
  }

  if (options.requireDisclosure && (!value.disclosure || value.disclosure.trim().length === 0)) {
    addIssue(issues, "speech.disclosure_required", "disclosure", "AI disclosure is required for synthesized speech.");
  }

  for (const forbidden of forbiddenSpeechTokens) {
    if (forbidden.pattern.test(value.text)) {
      addIssue(issues, forbidden.code, "text", forbidden.message);
    }
  }

  for (const substring of options.forbiddenSubstrings) {
    if (value.text.toLowerCase().includes(substring.toLowerCase())) {
      addIssue(issues, "speech.forbidden_substring", "text", `Speech text contains forbidden substring: ${substring}.`);
    }
  }

  return {
    ok: issues.every((issue) => issue.severity !== "error"),
    issues,
  };
}
