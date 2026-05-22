export interface RecordingManifest {
  session_id: string;
  take_id: string;
  duration_seconds: number;
  artifacts: Array<{
    kind: "master" | "stem" | "manifest" | "mux";
    path: string;
  }>;
}

export function createRecordingManifest(input: RecordingManifest): RecordingManifest {
  return structuredClone(input);
}

export function buildFfmpegMuxArgs(videoPath: string, audioPath: string, outputPath: string): string[] {
  return [
    "-y",
    "-i",
    videoPath,
    "-i",
    audioPath,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-shortest",
    outputPath,
  ];
}

