import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  type SpeechIntent,
  type SpeechManifest,
  speechIntentSchema,
  speechManifestSchema,
} from "@mnehmos/strudel-schemas";

export interface TtsSynthesisRequest {
  intent: SpeechIntent;
  sessionId: string;
  outputDir?: string;
  format?: SpeechManifest["format"];
}

export interface TtsClient {
  synthesize(input: {
    model: string;
    voice: string;
    text: string;
    instructions: string;
    format: SpeechManifest["format"];
  }): Promise<{ audio: Uint8Array; durationSecondsEstimate: number }>;
}

export interface SpeechSynthesisResult {
  manifest: SpeechManifest;
  bytesWritten: number;
}

export interface OpenAiClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class OpenAiTtsClient implements TtsClient {
  constructor(private readonly options: OpenAiClientOptions) {
    if (!options.apiKey || options.apiKey.trim().length === 0) {
      throw new Error("OpenAI API key is required.");
    }
  }

  async synthesize(input: {
    model: string;
    voice: string;
    text: string;
    instructions: string;
    format: SpeechManifest["format"];
  }): Promise<{ audio: Uint8Array; durationSecondsEstimate: number }> {
    const url = `${this.options.baseUrl ?? "https://api.openai.com/v1"}/audio/speech`;
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const body: Record<string, unknown> = {
      model: input.model,
      voice: input.voice,
      input: input.text,
      response_format: input.format,
    };
    if (input.instructions) {
      body.instructions = input.instructions;
    }

    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => response.statusText);
      throw new Error(`OpenAI TTS request failed (${response.status}): ${errorText}`);
    }

    const buffer = new Uint8Array(await response.arrayBuffer());
    const durationSecondsEstimate = estimateDurationSeconds(input.text);
    return { audio: buffer, durationSecondsEstimate };
  }
}

export async function synthesizeSpeechToFile(
  client: TtsClient,
  request: TtsSynthesisRequest,
): Promise<SpeechSynthesisResult> {
  const intent = speechIntentSchema.parse(request.intent);
  const format = request.format ?? "wav";

  const outputDir =
    request.outputDir ?? join(process.cwd(), "data", "recordings", "speech", request.sessionId);
  const absoluteDir = resolve(outputDir);
  const outputPath = join(absoluteDir, `${intent.id}.${format}`);

  mkdirSync(dirname(outputPath), { recursive: true });

  const { audio, durationSecondsEstimate } = await client.synthesize({
    model: intent.model,
    voice: intent.voice,
    text: intent.text,
    instructions: intent.instructions,
    format,
  });

  writeFileSync(outputPath, audio);

  const textHash = createHash("sha256").update(intent.text).digest("hex");
  const manifest: SpeechManifest = speechManifestSchema.parse({
    speech_id: intent.id,
    session_id: request.sessionId,
    model: intent.model,
    voice: intent.voice,
    text_hash: textHash,
    output_path: outputPath,
    format,
    duration_estimate_seconds: Math.min(intent.max_duration_seconds, durationSecondsEstimate),
    gain: intent.gain,
    duck_music: intent.duck_music,
    duck_depth: intent.duck_depth,
    disclosure: intent.disclosure,
    created_at: new Date().toISOString(),
  });

  return { manifest, bytesWritten: audio.byteLength };
}

export function estimateDurationSeconds(text: string): number {
  // Heuristic: ~155 words per minute of spoken English
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  const wordsPerSecond = 155 / 60;
  return Math.max(0.4, wordCount / wordsPerSecond);
}

export interface EnvConfig {
  OPENAI_API_KEY: string;
  OPENAI_TTS_MODEL: string;
  OPENAI_TTS_VOICE: string;
}

export function readEnvConfig(env: NodeJS.ProcessEnv = process.env): EnvConfig {
  return {
    OPENAI_API_KEY: env.OPENAI_API_KEY ?? "",
    OPENAI_TTS_MODEL: env.OPENAI_TTS_MODEL ?? "gpt-4o-mini-tts",
    OPENAI_TTS_VOICE: env.OPENAI_TTS_VOICE ?? "coral",
  };
}
