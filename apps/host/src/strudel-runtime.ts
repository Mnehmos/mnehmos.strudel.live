// Thin wrapper around @strudel/web — the real Strudel runtime.
// We feed it the `source` field from every full_sync host command. That string
// is produced by packages/live-engine/src/strudel-compiler.ts and is plain
// Strudel mini-notation + standard methods, so all wavetables, diode filters,
// acid envelopes, FM, sidechain (.duck), .acidenv, etc. work natively.

import { initStrudel, evaluate, hush, samples, getAudioContext } from "@strudel/web";

let ready: Promise<void> | null = null;
let lastSource: string | null = null;
let musicGainNode: GainNode | null = null;

/**
 * Install a music-bus GainNode between every Strudel-spawned AudioNode and
 * the AudioContext destination. We monkey-patch AudioNode.prototype.connect
 * once: any connect(destination) call from a non-bus node is rewritten to
 * connect through musicGainNode, which routes to destination.
 *
 * The speech router can then call setMusicDuck(level) to duck all music
 * during voice-over without re-evaluating the Strudel program.
 */
function installMusicBus(ctx: AudioContext): GainNode {
  if (musicGainNode) return musicGainNode;
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(ctx.destination);
  musicGainNode = bus;

  const originalConnect = AudioNode.prototype.connect as (...a: unknown[]) => unknown;
  (AudioNode.prototype as { connect: unknown }).connect = function patchedConnect(
    this: AudioNode,
    target: AudioNode | AudioParam,
    ...rest: unknown[]
  ) {
    if (target === ctx.destination && this !== bus) {
      return originalConnect.apply(this, [bus, ...rest]);
    }
    return originalConnect.apply(this, [target, ...rest]);
  };

  return bus;
}

export function setMusicDuck(targetLevel: number, timeConstantSeconds = 0.06): void {
  if (!musicGainNode) return;
  const ctx = getAudioContext();
  musicGainNode.gain.setTargetAtTime(
    Math.max(0, Math.min(1, targetLevel)),
    ctx.currentTime,
    timeConstantSeconds,
  );
}

export function getMusicBus(): GainNode | null {
  return musicGainNode;
}

export async function ensureStrudelStarted(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    await initStrudel({
      prebake: async () => {
        try {
          // Install the music bus first so anything Strudel spawns during
          // prebake (e.g., sample loaders that create buffers) is routed
          // through it.
          installMusicBus(getAudioContext());
          await samples("github:tidalcycles/dirt-samples");
        } catch (error) {
          // eslint-disable-next-line no-console
          console.warn("[strudel-runtime] prebake failed", error);
        }
      },
    });
    // Belt-and-suspenders: also install after init in case initStrudel
    // creates the audio context lazily.
    installMusicBus(getAudioContext());
  })();
  return ready;
}

export async function evaluateStrudelSource(source: string): Promise<void> {
  await ensureStrudelStarted();
  if (!source || source === lastSource) return;
  lastSource = source;
  try {
    await evaluate(source, true);
  } catch (error) {
    // Surface evaluation errors so the host UI can show them.
    throw error instanceof Error ? error : new Error(String(error));
  }
}

export function panicStrudel(): void {
  try {
    hush();
  } catch {
    /* runtime not yet initialized — nothing to stop */
  }
  lastSource = null;
}

export function getLastSource(): string | null {
  return lastSource;
}
