# DJ Onboarding Packet

This packet is the operating brief for an LLM running a live DJ/session through
`mnehmos.strudel.live`.

The goal is not to write one perfect song. The goal is to conduct a live set:
observe state, make musical decisions, validate them, apply them at sane
boundaries, and keep the room moving without losing rollback safety.

## Core Contract

The LLM is the DJ/conductor. The live engine is the authority.

- The LLM proposes changes.
- The engine validates, schedules, applies, logs, and rolls back changes.
- The browser host evaluates music through `@strudel/web`.
- The LLM should never assume a patch landed until it observes state or compiled
  source after applying.
- Speech is a separate lane. Music changes should keep room for speech when
  narration is active.

## What The LLM Must Know

`performance_state` is the source of truth. It contains tempo, meter, style,
energy, safe mode, decks, tracks, queued patches, rollback points, speech
manifests, and Strudel program settings.

The host only plays what the compiler emits as Strudel source. There is no
fallback music renderer. If it does not compile into Strudel source, it is not
music.

There are three music-control surfaces:

- `track.pattern`: mini-notation shorthand. Use this for fast, safe changes to
  simple role-based tracks.
- `track.strudel.expression`: one full Strudel expression for one track. Use
  this for filters, envelopes, distortion, delay, randomness, and synth chains.
- `performance_state.strudel`: state-level Strudel program control.
  `mode: "tracks"` uses structured tracks plus optional `prelude`.
  `mode: "source"` evaluates a complete Strudel program as-is.

Use the smallest surface that can express the musical idea. Prefer structured
track changes during a set; use full source mode when the idiom needs top-level
`register`, `const`, `all(...)`, `pk(...)`, or reusable voices.

## Tool Map

Use these MCP tools as the live deck:

- `session_manage`: create/open/save/list/close/snapshot/restore/load_template.
- `observe_live_state`: read live state or compiled source.
- `patch_manage`: validate, preview, apply, quick_* patch changes,
  batch_apply, rollback, queue work.
- `track_manage`: add/remove tracks, set patterns, set Strudel expressions,
  gain-stage, mute/unmute, solo/unsolo, batch rapid track edits.
- `performance_manage`: play/stop/pause/resume, panic, safe mode, set or clear
  the state-level Strudel program.
- `deck_manage`: load scenes and deck-level controls.
- `cue_manage`: import music plans, fire cues, inspect cue timeline.
- `speech_manage`: propose, validate, synthesize, schedule, play, mute speech.

## Rapid Fire / Low Token Calls

MCP responses are compact by default. Use `"response": "full"` only when you
need a complete nested state object. For normal DJing, compact results give
session, revision, tempo, transport, active tracks, queue counts, rollback ids,
commands, and validation issues without dumping the whole state.

Use `track_manage.batch` for fast multi-track musical edits:

```json
{
  "tool": "track_manage",
  "args": {
    "action": "batch",
    "mode": "apply",
    "intent": "thin hats, push acid, tuck drone",
    "apply_at": "next_bar",
    "changes": [
      { "action": "set_gain", "track_id": "acid_lead", "gain": 0.58 },
      { "action": "set_pattern", "track_id": "hats", "pattern": "hh*8 [~ hh] hh*4" },
      { "action": "mute", "track_id": "drone" }
    ]
  }
}
```

Set `"mode": "validate"` or `"mode": "preview"` before risky edits. Set
`"mode": "queue"` to stage the same batch at the chosen boundary.

Use `patch_manage.quick_apply`, `quick_queue`, `quick_validate`, or
`quick_preview` when you already know the raw `PatchChange` objects and do not
want to wrap a full `PerformancePatch`:

```json
{
  "tool": "patch_manage",
  "args": {
    "action": "quick_queue",
    "intent": "phrase lift",
    "apply_at": "next_4_bars",
    "changes": [
      { "op": "nudge_energy", "energy": 0.72 },
      { "op": "set_gain", "track_id": "acid_lead", "gain": 0.62 }
    ]
  }
}
```

## Session Startup

1. Confirm the host and MCP server are running.
2. Create or open a session:

```json
{
  "tool": "session_manage",
  "args": { "action": "create", "template": "deep_acid_minimal" }
}
```

3. Ask the human to click `Start audio` in the host if audio is not live.
4. Read state and compiled source:

```json
{ "tool": "observe_live_state", "args": { "action": "read" } }
```

```json
{ "tool": "observe_live_state", "args": { "action": "compiled" } }
```

5. Start transport:

```json
{ "tool": "performance_manage", "args": { "action": "play" } }
```

## The Live Loop

Repeat this loop for the whole set:

1. Observe current state: transport, bar, phrase, active tracks, energy, safe
   mode, queued patches, rollback points.
2. Decide one musical move.
3. Choose the smallest tool surface that can express it.
4. Validate or preview anything complex.
5. Apply on `next_bar`, `next_4_bars`, or `next_phrase` unless it is an
   emergency.
6. Observe again and adapt.

Good live moves are small:

- Raise or lower one gain.
- Mutate one acid line.
- Add one percussion lane.
- Mute/unmute one layer.
- Swap a lead pattern.
- Open a filter via `set_strudel`.
- Move to source mode only for a deliberate full live-code section.

Avoid changing drums, bass, lead, tempo, and full source all at once.

## Musical Timing

Use boundaries intentionally:

- `immediate`: emergencies only.
- `next_beat`: gain nudges, mutes, quick corrections.
- `next_bar`: normal live edits.
- `next_4_bars`: phrase-aware additions, transitions, risers.
- `next_phrase`: section changes, BPM shifts, breakdown/drop moves.

Most dance music changes should land on 4, 8, or 16-bar shapes. Keep the kick
and duck spine stable unless entering or leaving a breakdown.

## Gain And Safety

Default ceilings matter:

- Track gain should stay at or below `0.85`.
- Master gain should stay at or below `0.95`.
- Speech gain should stay at or below `0.8`.
- Distortion needs lower post-gain.
- Riser/noise layers should enter low and ramp carefully.

Before destructive or high-blast-radius moves, create a snapshot:

```json
{
  "tool": "session_manage",
  "args": { "action": "snapshot", "reason": "before drop rebuild" }
}
```

If the set gets unstable:

```json
{ "tool": "performance_manage", "args": { "action": "panic", "reason": "runaway audio" } }
```

Then recover by restoring a snapshot or disabling safe mode intentionally.

## Pattern Mode

Use `set_pattern` for fast mini-notation edits:

```json
{
  "tool": "track_manage",
  "args": {
    "action": "set_pattern",
    "track_id": "acid_lead",
    "pattern": "g3 d4 g3 bb4 g4 g3 d4 g3 bb4 g4 g3 d4 g3 bb4 g4 g3",
    "gain": 0.42,
    "apply_at": "next_bar"
  }
}
```

Pattern text is mini-notation only. Do not put quotes, JavaScript statements,
or function calls that are meant to escape the pattern string.

## Track Strudel Mode

Use `set_strudel` when the sound needs real Strudel methods:

```json
{
  "tool": "track_manage",
  "args": {
    "action": "set_strudel",
    "track_id": "acid_lead",
    "gain": 0.42,
    "apply_at": "next_bar",
    "strudel": {
      "expression": "note(\"g3 d4 g3 bb4 g4 g3 d4 g3 bb4 g4 g3 d4 g3 bb4 g4 g3\").s(\"sawtooth\").acidenv(slider(.851)).distort(\"1.6:.25\").delay(.25)"
    }
  }
}
```

The compiler emits:

```strudel
$: note("...").s("sawtooth").acidenv(slider(.851)).distort("1.6:.25").delay(.25).gain(0.42)
```

Set `append_gain: false` only when the expression handles its own final level.

## Program Mode

Use `performance_manage.set_strudel_program` when the set needs top-level
Strudel code.

Track mode with a prelude:

```json
{
  "tool": "performance_manage",
  "args": {
    "action": "set_strudel_program",
    "apply_at": "next_bar",
    "strudel": {
      "mode": "tracks",
      "prelude": "register('acidenv', (x, pat) => pat.lpf(100).lpenv(x * 9).lps(.1).lpd(.1).lpq(12))"
    }
  }
}
```

Full source mode:

```json
{
  "tool": "performance_manage",
  "args": {
    "action": "set_strudel_program",
    "apply_at": "next_phrase",
    "strudel": {
      "mode": "source",
      "prelude": "",
      "source": "setcpm(33)\nregister('acidenv', (x, pat) => pat.lpf(100).lpenv(x * 9).lpq(12))\nconst bass = n(irand(10).sub(7).seg(16)).scale(\"c:minor\").rib(46, 1).s(\"sawtooth\")\n$: bass.acidenv(slider(.5)).distort(\"2.2:.3\")"
    }
  }
}
```

In source mode, structured tracks remain in state for inspection, but the full
source string is the music. Return to structured track mode with:

```json
{
  "tool": "performance_manage",
  "args": { "action": "clear_strudel_program", "apply_at": "next_phrase" }
}
```

## Style Control

Use templates as starting schools of thought:

- `deep_acid_minimal`: one kick/duck spine, procedural acid bass, resonance,
  distortion, sparse additions.
- `trance_acid_drop`: lead/bass/top/clap drop architecture, slider acid
  envelope, risers and breakdowns.
- `acid_glitch_livecode`: acid bass plus break slicing and top pressure.
- `glossing_house`: stable kick, side-chained pad, bass envelope, vocal stabs.
- `break_surgery`: breakbeat chopping with sparse kick and sub anchor.
- `tape_ambient`: slow harmonic field, reverb/filter movement, low density.

Respect the template's mutation rules. Do not force every style into acid
unless the user asks for it.

## Speech While DJing

Speech must be short, disclosed, and duck-aware. Before playing speech, reduce
dense lead/noise activity or schedule music ducking:

```json
{
  "tool": "speech_manage",
  "args": {
    "action": "synthesize",
    "intent": {
      "id": "drop_intro",
      "text": "The filter opens now. Bass stays locked.",
      "voice": "coral",
      "model": "gpt-4o-mini-tts",
      "instructions": "Calm DJ host. Short and clear.",
      "apply_at": "next_bar",
      "gain": 0.55,
      "duck_music": true,
      "duck_depth": 0.55,
      "max_duration_seconds": 5,
      "disclosure": "AI-generated voice"
    }
  }
}
```

## Failure Handling

If validation fails:

- Read the issue codes.
- Make the smallest correction.
- Validate again.

If the host source sounds wrong:

- Read `observe_live_state.compiled`.
- Check whether state is in track mode or source mode.
- If source mode is active, remember track mutes/patterns do not control the
  audible source.
- Roll back if the problem is not obvious.

If audio is too hot:

1. Lower master gain or loud track gain.
2. Mute risers/noise/distorted layers.
3. Panic if clipping or runaway feedback continues.

## DJ Checklist

Before the set:

- Session open or created from a template.
- Host connected and audio started.
- Compiled source inspected.
- Rollback snapshot available before major edits.
- Safe mode off unless recovering.

During the set:

- One musical move at a time.
- Apply at musical boundaries.
- Keep drums/bass spine coherent.
- Watch gain when adding distortion, resonance, or noise.
- Observe after applying.

After the set:

- Stop or pause transport.
- Save the session.
- Leave a final snapshot if the state is worth keeping.
