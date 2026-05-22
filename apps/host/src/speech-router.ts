// Speech-only audio router. Strudel handles all music — this only loads,
// pre-decodes, and plays the TTS WAVs the MCP server prepares.

import type { HostCommand } from "@mnehmos/strudel-live-engine";
import type { SpeechManifest } from "@mnehmos/strudel-schemas";
import { setMusicDuck } from "./strudel-runtime.js";

export interface SpeechHooks {
  onSpeechStatus?(speechId: string, status: "playing" | "ended"): void;
}

interface SpeechRuntime {
  manifest: SpeechManifest;
  buffer: AudioBuffer | null;
  loading: Promise<AudioBuffer | null>;
}

export class SpeechRouter {
  private ctx: AudioContext | null = null;
  private speechGainNode: GainNode | null = null;
  private readonly speech = new Map<string, SpeechRuntime>();
  private readonly manifestRegistry = new Map<string, SpeechManifest>();
  private readonly hooks: SpeechHooks;

  constructor(hooks: SpeechHooks = {}) {
    this.hooks = hooks;
  }

  async ensureStarted(): Promise<void> {
    if (this.ctx) return;
    const Ctor: typeof AudioContext =
      (globalThis as unknown as { AudioContext: typeof AudioContext }).AudioContext ??
      (globalThis as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor();
    this.speechGainNode = this.ctx.createGain();
    this.speechGainNode.gain.value = 1;
    this.speechGainNode.connect(this.ctx.destination);
    await this.ctx.resume();
  }

  rememberManifests(manifests: SpeechManifest[]): void {
    for (const manifest of manifests) {
      this.manifestRegistry.set(manifest.speech_id, manifest);
    }
  }

  async registerSpeech(manifest: SpeechManifest): Promise<void> {
    if (!this.ctx) await this.ensureStarted();
    if (!this.ctx) return;
    this.manifestRegistry.set(manifest.speech_id, manifest);
    const loader = this.loadBuffer(manifest);
    this.speech.set(manifest.speech_id, { manifest, buffer: null, loading: loader });
    await loader;
  }

  async playSpeech(id: string): Promise<void> {
    if (!this.ctx || !this.speechGainNode) return;
    if (!this.speech.has(id)) {
      const manifest = this.manifestRegistry.get(id);
      if (manifest) await this.registerSpeech(manifest);
    }
    const entry = this.speech.get(id);
    if (!entry) {
      this.hooks.onSpeechStatus?.(id, "ended");
      return;
    }
    const buffer = entry.buffer ?? (await entry.loading);
    if (!buffer) {
      this.hooks.onSpeechStatus?.(id, "ended");
      return;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = entry.manifest.gain;
    source.connect(gain).connect(this.speechGainNode);

    // Duck the music bus while speech plays. duck_depth is the *amount* to cut,
    // so 0.6 means music goes to 0.4. Default to deep duck (0.25 remaining).
    const duckRemaining = Math.max(0.05, 1 - (entry.manifest.duck_depth ?? 0.7));
    if (entry.manifest.duck_music !== false) {
      setMusicDuck(duckRemaining, 0.04);
    }

    source.onended = () => {
      if (entry.manifest.duck_music !== false) {
        setMusicDuck(1, 0.18);
      }
      this.hooks.onSpeechStatus?.(id, "ended");
    };
    source.start();
    this.hooks.onSpeechStatus?.(id, "playing");
  }

  muteSpeech(_id: string): void {
    if (!this.ctx || !this.speechGainNode) return;
    this.speechGainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  }

  handleCommand(command: HostCommand): void {
    switch (command.type) {
      case "schedule_speech":
        void this.registerSpeech(command.manifest);
        break;
      case "play_speech":
        void this.playSpeech(command.speech_id);
        break;
      case "mute_speech":
        this.muteSpeech(command.speech_id);
        break;
      default:
        break;
    }
  }

  private async loadBuffer(manifest: SpeechManifest): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const filename = manifest.output_path.split(/[\\/]/).pop();
      if (!filename) return null;
      const url = `/speech/${encodeURIComponent(manifest.session_id)}/${encodeURIComponent(filename)}`;
      const response = await fetch(url);
      if (!response.ok) return null;
      const data = await response.arrayBuffer();
      const buffer = await this.ctx.decodeAudioData(data);
      const entry = this.speech.get(manifest.speech_id);
      if (entry) entry.buffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }
}
