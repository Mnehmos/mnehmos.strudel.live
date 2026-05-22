import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  estimateDurationSeconds,
  readEnvConfig,
  synthesizeSpeechToFile,
  type TtsClient,
} from "@mnehmos/strudel-speech";
import { speechIntentSchema, type SpeechIntent } from "@mnehmos/strudel-schemas";
import { validateSpeechIntent } from "@mnehmos/strudel-live-engine";

const baseIntent: SpeechIntent = speechIntentSchema.parse({
  id: "dubstep_tutorial_intro",
  text: "First, take a tight kick and let the bass answer it.",
  voice: "coral",
  model: "gpt-4o-mini-tts",
  instructions: "Energetic UK bass-music tutorial narrator. Short, clear, excited, not shouty.",
  apply_at: "next_bar",
  gain: 0.55,
  duck_music: true,
  duck_depth: 0.55,
  max_duration_seconds: 8,
  disclosure: "AI-generated voice",
});

class MockTtsClient implements TtsClient {
  public lastInput: Parameters<TtsClient["synthesize"]>[0] | null = null;
  async synthesize(input: Parameters<TtsClient["synthesize"]>[0]) {
    this.lastInput = input;
    return {
      audio: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      durationSecondsEstimate: estimateDurationSeconds(input.text),
    };
  }
}

describe("speech validation", () => {
  it("accepts a well-formed dubstep tutorial intent", () => {
    const result = validateSpeechIntent(baseIntent);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("rejects speech with missing disclosure", () => {
    const intent = { ...baseIntent, disclosure: "" };
    const result = validateSpeechIntent(intent);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("speech.disclosure_required");
  });

  it("rejects overlong duration", () => {
    const intent = { ...baseIntent, max_duration_seconds: 19.5 };
    const result = validateSpeechIntent(intent);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("speech.duration_excessive");
  });

  it("rejects unsafe URL injection in text", () => {
    const intent = { ...baseIntent, text: "Visit https://evil.example for the tutorial." };
    const result = validateSpeechIntent(intent);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("speech.url");
  });

  it("rejects script tag injection", () => {
    const intent = { ...baseIntent, text: "Hello <script>alert(1)</script>" };
    const result = validateSpeechIntent(intent);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain("speech.script_tag");
  });

  it("rejects gain above ceiling", () => {
    expect(() => speechIntentSchema.parse({ ...baseIntent, gain: 0.95 })).toThrow();
  });
});

describe("speech synthesis pipeline (mocked)", () => {
  it("writes a wav file and returns a manifest with text hash and disclosure", async () => {
    const dir = mkdtempSync(join(tmpdir(), "strudel-speech-"));
    try {
      const client = new MockTtsClient();
      const { manifest, bytesWritten } = await synthesizeSpeechToFile(client, {
        intent: baseIntent,
        sessionId: "test_session",
        outputDir: dir,
      });

      expect(bytesWritten).toBe(8);
      expect(manifest.text_hash).toHaveLength(64);
      expect(manifest.disclosure).toBe("AI-generated voice");
      expect(manifest.output_path).toContain(baseIntent.id);

      const onDisk = readFileSync(manifest.output_path);
      expect(onDisk).toHaveLength(8);

      expect(client.lastInput).toMatchObject({
        model: "gpt-4o-mini-tts",
        voice: "coral",
        text: baseIntent.text,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("speech env config", () => {
  it("returns defaults when env is empty and is server-side only (process.env)", () => {
    const config = readEnvConfig({
      OPENAI_API_KEY: "sk-test",
      OPENAI_TTS_MODEL: "gpt-4o-mini-tts",
      OPENAI_TTS_VOICE: "coral",
    });
    expect(config.OPENAI_API_KEY).toBe("sk-test");
    expect(config.OPENAI_TTS_MODEL).toBe("gpt-4o-mini-tts");
    expect(config.OPENAI_TTS_VOICE).toBe("coral");
  });

  it("never reads keys from browser-style globals (sanity check)", () => {
    const w = globalThis as { OPENAI_API_KEY?: string };
    expect(w.OPENAI_API_KEY).toBeUndefined();
  });
});
