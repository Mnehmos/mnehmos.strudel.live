# Strudel Practice Profiles

Five distinct schools-of-thought derived from how the Strudel community actually
teaches and performs, mapped onto our engine's vocabulary so the LLM can
"play in the style of …". Each profile pairs a `templates/<profile>.json`
performance_state with a `style_recipes.json` entry that captures its idioms,
mutation rules, and safety guidance.

Sources:

- [Strudel workshop — Getting Started](https://strudel.cc/workshop/getting-started/)
- [Strudel learn — Samples](https://strudel.cc/learn/samples/)
- [Strudel learn — Audio effects](https://strudel.cc/learn/effects/)
- [Strudel recipes](https://strudel.cc/recipes/recipes/)
- [Mirakl Tech — Beats, Bytes, and Basslines (Strudel intro)](https://mirakl.tech/beats-bytes-and-basslines-an-introduction-to-live-coding-with-strudel-cc-4d378e86d5b7)
- [Universe of Tracks — Strudel live coding guide](https://universeoftracks.com/guide-strudel-live-coding/)
- [Lee Tusman — Strudel course module](https://leetusman.com/dmsc_spring2025/music-pattern-language/)
- [Strudel Learning Course — community gist](https://gist.github.com/therebelrobot/fe161e21a8bffc5325891d7ad62ec49b)
- [tidalcycles/Dirt-Samples](https://github.com/tidalcycles/Dirt-Samples) — canonical sample inventory (218 banks)
- "STRUDEL FOR BEGINNERS" by Glossing — house-music tutorial video
- "Coding Trance Music from Scratch (Again)" — trance live-coding tutorial

## How to read a profile

Each profile has three layers:

1. **Who teaches/plays this way** — the community archetype the profile reflects.
2. **What they believe** — opinionated idioms (which knobs matter, how patterns
   evolve, how a set is structured).
3. **What the engine does for them** — the `style_recipes` entry's
   `core_layers`, `primary_fx`, `mutation_rules`, and `safety_rules` constrain
   our validator and scheduler so LLM proposals stay in style.

The starter `templates/<profile>.json` is a playable seed — a minimal first
state that already sounds like the school. The LLM mutates from there using
`patch_manage` calls within the recipe's `safety_rules`.

The engine has two Strudel surfaces:

- **Track mode:** structured MCP controls compile each track to `$:` Strudel
  lines. `track_manage.set_pattern` remains mini-notation only, while
  `track_manage.set_strudel` can install the full expression for one track.
- **Program mode:** `performance_manage.set_strudel_program` can install a
  complete Strudel source when a style needs top-level `register`, `const`,
  `all(...)`, reusable voices, or other live-coded structure. Track-mode
  `strudel.prelude` provides helpers while preserving structured track control.

---

## 1. `techno_workshop` — Pattern Club / "Getting Started" school

**Who:** Pattern Club's [Strudel Basics](https://strudel.patternclub.org/workshop/strudel-basics/)
workshop attendees, students working through the official [Getting Started](https://strudel.cc/workshop/getting-started/)
page. The default "first beat" any beginner makes after the first hour.

**What they believe:**

- Kick on every quarter (`bd*4`) is the bedrock. Everything else is decoration.
- Hats lock the swing (`hh*8` or `hh*16`). Always lower-gain than the kick.
- `stack(...)` is the canonical structural primitive — lanes mix at parity.
- Move fast: hot-swap the pattern string, see if it grooves, hot-swap again.
- Tempo is set with `setcpm(bpm/4)`; 120–140 BPM is the natural neighborhood.
- A first set is "minimal → busier → minimal again" within ~16 bars.

**What the engine does for them:**

- Allows quick lane swaps via `track_manage.set_pattern` quantized to `next_bar`.
- Keeps `set_bpm` deltas within ±18 so the BPM Pattern Club calls "live tempo"
  isn't a stomp.
- Treats every pattern as mini-notation (no JS) — matches the workshop's
  "double-quoted string" boundary.

## 2. `euclidean_explorer` — Toussaint's rhythm geometry

**Who:** Live coders who internalised Godfried Toussaint's 2004 paper and the
[Strudel recipes for Euclidean rhythms](https://strudel.cc/recipes/recipes/).
Common among musicians coming from Tidal or Sonic Pi.

**What they believe:**

- `euclid(k, n)` expresses any traditional rhythm as two numbers.
- Polymeter (`<a b, c d e>`) over a steady kick is the cheapest way to make a
  pattern feel "alive without a fill".
- Effects are sparse — let the rhythmic structure do the work.
- Phasing (same line at slightly different cycle lengths) is the killer trick:
  `pattern*[6,6.1]` creates inevitable drift.

**What the engine does for them:**

- Accepts mini-notation tokens including `euclid` shapes
  (`hh(3,8)`, `cp(5,8)`) — our validator strips function-call-looking tokens
  for the safety check but doesn't ban Euclidean syntax.
- Limits ornament: caps active voices at 12 so polymetric stacks don't
  drown the kick.

## 3. `break_surgery` — Amen break / jungle chopping

**Who:** Anyone who has run through Strudel's [Chopping Breaks](https://strudel.cc/recipes/recipes/)
recipe, or comes from a Tidal / jungle / DnB background. Heavy use of
`s("amen/4").fit().chop(32)` style work.

**What they believe:**

- The break IS the song. Everything else is dressing.
- `chop`, `slice`, `splice`, `striate` are the four chisels — pick one per
  bar.
- A "fill" is a probabilistic re-chop, not an extra hit.
- Add a duck-controller on the kick so the break can shoulder the low-end.
- `clip`, `begin`, `scrub` build texture by re-cutting on the fly.

**What the engine does for them:**

- The compiler maps `texture.noise` and `drums.percussion` tracks to sample
  playback, so `break`, `jbreak`, `tbd`, `jsd` samples (in the allowlist)
  trigger correctly.
- The duck-controller role (`control.duck`) is a gain-zero spine that
  sidechains the break without needing the LLM to wire orbits manually.

## 4. `tape_ambient` — Perlin warble, drone, glacial pace

**Who:** Practitioners of Strudel's [Tape Warble recipe](https://strudel.cc/recipes/recipes/)
and players who pair `perlin` modulation with long `room` + `delay`. Closer to
Eno's `Music for Airports` than to a club set.

**What they believe:**

- BPM is decorative; what matters is the slow-moving harmonic field.
- Modulate pitch with `perlin.range(0,.5)` — never with a square LFO.
- `room(0.8).roomsize(4)` is the default reverb shelf, never less.
- Filters are slow (`lpattack(0.5).lprelease(2)`) so transitions feel like
  weather, not edits.
- Density caps at ~4 voices. Silence is a voice.

**What the engine does for them:**

- BPM still respects the ±18 delta but starts low (60–75) so phrase boundaries
  feel like minutes, not bars.
- Caps gain ceiling tighter (0.6 master, 0.7 per-track) to preserve dynamic
  range against the reverb.

## 5. `arp_chamber` — Recipe-style arpeggios + voicings

**Who:** Players who internalised Strudel's [Arpeggios](https://strudel.cc/recipes/recipes/)
and [Layering Sounds](https://strudel.cc/recipes/recipes/) recipes. Often a
keyboardist's path into live coding.

**What they believe:**

- Chord-as-list is the unit: `note("c eb g c4").clip(2)`.
- Layer at least two voices (sawtooth + square, or two detuned saws via the
  Oscillator Detune recipe).
- `off(1/8, x => x.add(7))` adds a delayed fifth — instant counterpoint.
- ADSR shapes characterize the voice more than the wave does. `attack(.01)`
  for plucks, `attack(.4)` for pads.
- Drums are optional. A walking arp + pad will fill 4 minutes alone.

**What the engine does for them:**

- The `melody.lead` and `harmony.pad` roles map to oscillator-based voices
  in the compiler, so chord arpeggios sound out-of-the-box.
- `bass.pulse` (sawtooth) + `bass.sub` (sine) layered is the engine's default
  bass voicing — matches the Layering Sounds recipe shape.

## 6. `glossing_house` — Glossing's "STRUDEL FOR BEGINNERS" house

**Who:** Producers following Glossing's "STRUDEL FOR BEGINNERS" tutorial. Pulls
samples from a local folder into the user's bank, builds a pumping 4-on-floor
out of `bd`/`sd`/`cp`/`hh`/`pad`/`vox`/`tops` lanes.

**What they believe:**

- `bd*4` kick, `~ cp ~ cp` clap, `~ hh ~ hh` offbeat, `decay(0.05)` on hats
  is the bedrock — earn every variation from there.
- `clip(1)` on long samples (pads, tops, vocals) so they never overlap with
  themselves.
- `postgain(0.7)` is for level, `gain` is for sends — Glossing prefers
  postgain because distortion in the chain can't override it.
- Side-chain is the soul: put the pad on `orbit(5)`, then `s("bd*4").duck(5).duckattack(.3)`
  on the kick. The pad pumps; the kick stays untouched.
- Bass is a sawtooth voice: `s("saw").note("g#1").lpf(200).lpenv(4).lpq(1.5)`.
  Envelope on the filter, not the pattern.
- Variation rides probability functions: `sometimes(x => x.ply(2))`,
  `rarely`, `almost never` — not constant scattering.
- Long top-loops use `s("tops").n(4).fit().slow(4).clip(1)` to lock to a
  4-bar phrase.
- `setDefaultJoin(mix)` removes the "first pattern wins" footgun so chord
  changes actually propagate.
- Master gets a `compressor()` before final gain.
- The lead is a saw pluck with `delay(.8).delayfeedback(.6)` plus
  `add(note("0, 0.3"))` for instant detune chorus.

**What the engine does for them:**

- `control.duck` role IS the sidechain spine — gain stays 0, it controls
  the duck envelope across deck B.
- Long-loop "fit + clip" intent is captured in `mutation.knobs` so the LLM
  knows which dials apply when proposing a patch.

## 7. `trance_acid_drop` — Festival-trance, breakdown→riser→drop

**Who:** Live coders following the "Coding Trance Music from Scratch" tutorial
series. The signature is a multi-orbit duck across lead + bass + tops, plus
the slider-controlled acid envelope.

**What they believe:**

- The 5-note hook lives in scale-degree space, not literal notes:
  `n("<0 4 0 9 7>*16").scale("g:minor").trans(-12)`.
- Bass is the same scale's degree 0 in 16ths, transposed down 24 semitones:
  `n("<0>*16").scale("g:minor").trans(-24).s("supr")`.
- Lead goes on **orbit 3**, bass on **orbit 4**. Tops and old-trans pad take
  **5** and **6**. The kick ducks the whole chain: `.duck("3:4:5:6")`.
- The pump is opinionated: `.duckdepth(.8).duckattack(.16)`.
- The acid envelope is a slider chain: `.acidenv(slider(0.546))` driving
  `.lpenv(x*9).lps(.2).lpd(.12)` — one knob shapes the entire filter sweep.
- Visualize the lead and bass with `._pianoroll()`, the kick with
  `._scope()`.
- Breakdown structure: isolate the lead, bring up the old-trans pad with the
  `7-hold-6-5-hold-6` half-note motif, ramp the white-noise riser, then
  drop everything back in on the bar.

**What the engine does for them:**

- The `control.duck` role mirrors the multi-orbit duck without making the
  LLM wire orbits manually — the engine assigns deck-wide pump.
- Patterns can be written either as literal note names (host audio engine
  plays them directly) or as Strudel-style scale-degree strings (translated
  on the LLM proposal layer).
- The `next_4_bars` default quantize honours the trance grammar where
  builds and drops are 4-bar units.

## 8. `deep_acid_minimal` — "2 Minute Deep Acid", random-walk acid

**Who:** Live coders following the "2 Minute Deep Acid in Strudel (from scratch)"
tutorial. The signature is the smallest possible track: one kick, one
ribbon-seeded saw bass, optional fog horn, optional riser. C minor and
slider-as-instrument.

**What they believe:**

- The bass is the song. A saw running `n(irand(10).sub(7).seg(16))` —
  random integers 0–9 shifted to −7…+2, sixteen per cycle — gives a
  walking line that always sits in scale.
- `rib(seed, length)` freezes the random so the listener perceives a
  pattern, not noise. Mutate the seed (46 → 47) to refresh the line.
- `lpenv` is exposed on a `slider` so a single knob shapes the whole
  acid sweep. `lpq(12)` is mandatory — the resonance is the timbre.
- `distort("2.2:.3")` is the fog-horn smear: two-param distortion (drive
  and tone), never single.
- The kick ducks orbits **2** (bass), **3** (fog horn), and **4** (riser).
  `.duckattack(.2).duckdepth(.8)`.
- The fog horn is a **supersaw** with `.detune(1).rel(5).beat(2,32).slow(2)` —
  one hit every 32 beats, very long release, `.fm("2").fmh(2.04)` for
  inharmonic chaos.
- The riser is a `pulse` synth on orbit 4, `.seg(16).dec(.1)`, with both
  `fm(time)` and `fmh(time)` — modulating by the engine's time signal so
  it self-builds across the bar.

**What the engine does for them:**

- The validator allow-lists Strudel synth names (`sbd`, `supersaw`,
  `pulse`, etc.) so kick/duck/lead patterns can reference synthesised
  voices without tripping the unknown-sample check.
- The `control.duck` role still represents the multi-orbit pump even though
  the original code wires it manually with `.duck("2:3:4")`.
- `strudel.prelude` can register `acidenv(...)` once, and full source mode can
  preserve `const bass`, `const ld`, `pk(...)`, and `all(...)` exactly when the
  set needs those top-level Strudel idioms.

### Reference code (deep acid — early version, simple walk)

```strudel
$: s("sbd!4")._scope()
  .duck("2:3:4").duckattack(.2).duckdepth(.8)

$bass: n(irand(10).sub(7).seg(16)).scale("c:minor")
  .rib(46, 1)
  .s("sawtooth").lpf(200).lpenv(slider(0, 0.8)).lpq(12)
  .distort("2.2:.3")
  .orbit(2)._pianoroll()

$: s("supersaw").detune(1).rel(5).beat(2, 32).slow(2).orbit(3)
  .fm("2").fmh(2.04)

$: s("pulse").orbit(4).seg(16).dec(.1).fm(time).fmh(time)
```

### Reference code (deep acid — full evolution, "Coding Music for Cold Machines")

```strudel
setCpm(132/4)

register('acidenv', (x, pat) => pat.lpf(100)
  .lpenv(x * 9).lps(0.1).lpd(.1).lpq(2)
)

// — bass voice, hold as variable —
const bass = s("[wt_comp:2, sawtooth] !16")
  .wt(.3).wtenv(.3).unison(2)
  .dec(.16).diode("4:.4")
  .fm(time.mod("<1 _ _ 2>"))
  .note("f1")
  .acidenv(slider(0.524)).o(3)._scope()

// — two-step kick + snare —
$: s("dbd dsd:1".fast(2))
  .duck("3:4").duckdepth(.8).o(2)._scope()

// — lead voice, hold as variable, full electro chain —
const ld = note(irando(54).add(30).grab("c:c#:f").fast(16))
  .rib(4, 2)
  .acidenv(slider(0.485)).lpq(7).lps(.5).unison(4)
  .dist("4.5:.4").detune(rand).wt(rand)
  .o(4).s("wt_comp")._scope()

// — pk selector composes bass + lead via an index pattern —
$: pk(bass, ld, "<[0 _ _ 1]!3 [0 1]>")

// — riser as triangle-modulated white noise —
$: s("white!16").dec(tri.fast(4).mul(.22)).o(6)._scope()

all(x => x.mul(postgain(1.3)))
```

The signature moves here:

- `register('acidenv', ...)` — define a reusable filter chain once, reuse on
  every lane.
- `const bass = ...` / `const ld = ...` — hold a fully-composed voice as a
  JS-side variable. Reuse it without re-writing the chain.
- `s("[wt_comp:2, sawtooth] !16")` — stack a wavetable voice with a saw
  inside a single `s()` call.
- `.wt(.3).wtenv(.3).unison(2).dec(.16).diode("4:.4")` — wavetable position,
  wavetable envelope, unison voices, decay, diode filter with two params.
- `.detune(rand).wt(rand)` — randomize detune AND wavetable position per
  step. The "electro lead" sweetener.
- `.fm(time.mod("<1 _ _ 2>"))` — FM amount cycles through `1, _, _, 2`.
- `note(irando(54).add(30).grab("c:c#:f")).fast(16)` — seeded random
  ("irando") picks from a fixed chord with `grab` and runs at 16ths;
  `.rib(4, 2)` freezes the random into a 2-cycle ribbon.
- `s("dbd dsd:1".fast(2))` — two-step kick+snare on the kick lane via
  `fast(2)` doubling.
- **`pk(bass, ld, "<[0 _ _ 1]!3 [0 1]>")`** — the killer move: a pattern
  of indexes picks which voice plays each step. Pattern-as-selector,
  variable composition.
- `s("white!16").dec(tri.fast(4).mul(.22))` — decay envelope is itself
  a triangle wave scaled down.
- `all(x => x.mul(postgain(1.3)))` — global mastering trim.

The signature moves here:

- `register('acidenv', ...)` — define a reusable filter chain once, reuse on
  every lane.
- `s("[wt_comp:2, sawtooth] !16")` — stack a wavetable voice with a saw
  inside a single `s()` call.
- `.wt(.3).wtenv(.3).unison(2).dec(.16).diode("4:.4")` — wavetable position,
  wavetable envelope, unison voices, decay, diode filter with two params.
- `.fm(time.mod("<1 _ _ 2>"))` — FM amount cycles through `1, _, _, 2`.
- `note(irando(54).add(30).grab("c:c#:f")).fast(16)` — seeded random
  ("irando") picks from a fixed chord with `grab` and runs at 16ths.
- `s("white!16").dec(tri.fast(4).mul(.22))` — decay envelope is itself
  a triangle wave scaled down.
- `all(x => x.mul(postgain(1.3)))` — global mastering trim.

---

### Reference code (from the trance tutorial)

```strudel
$: n("<0 4 0 9 7>*16").scale("g:minor").trans(-12)
  .o(3).s("sawtooth").acidenv(slider(0.546))
  ._pianoroll()

$: n("<0>*16").scale("g:minor").trans(-24)
  .o(4).s("supr").acidenv(slider(0.546))
  ._pianoroll()

$: s("tbd:2*4")
  .duck("3:4:5:6")
  .duckdepth(.8)
  .duckattack(.16)
  ._scope()
```

---

## Notes on the source material

- Strudel's repo recently moved to [Codeberg](https://codeberg.org/uzu/strudel);
  GitHub paths under `tidalcycles/strudel` 404.
- The community course-module's most repeated assignment is "build a set with
  dramatic arc from minimal to complex" — that arc shape is encoded in our
  scheduler's `next_bar` / `next_4_bars` / `next_phrase` boundaries.
- Several tutorials emphasize that Strudel is best learned by hot-swapping a
  single track's pattern many times — which lines up with our
  `patch_manage.apply` + `next_bar` quantize default.
