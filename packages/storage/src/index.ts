import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database, { type Database as DatabaseInstance } from "better-sqlite3";
import {
  type MusicPlan,
  type PerformancePatch,
  type PerformanceState,
  type SpeechManifest,
  musicPlanSchema,
  performanceStateSchema,
  speechManifestSchema,
} from "@mnehmos/strudel-schemas";

export interface SessionSummary {
  id: string;
  style: string;
  bpm: number;
  created_at: string;
  updated_at: string;
}

export interface PatchLogEntry {
  session_id: string;
  patch: PerformancePatch;
  accepted: boolean;
  issues: unknown[];
}

export interface StoredRollbackSnapshot {
  id: string;
  session_id: string;
  revision: number;
  reason: string;
  state: PerformanceState;
  created_at: string;
}

export interface PatchLogRow {
  id: number;
  session_id: string;
  patch: PerformancePatch;
  accepted: boolean;
  issues: unknown[];
  created_at: string;
}

export class SqliteSessionStore {
  readonly path: string;
  private readonly db: DatabaseInstance;

  constructor(path = "data/mnehmos-strudel-live.sqlite") {
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  createSession(stateInput: unknown): SessionSummary {
    const state = performanceStateSchema.parse(stateInput);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO sessions (id, style, bpm, state_json, created_at, updated_at)
         VALUES (?, ?, ?, ?,
           COALESCE((SELECT created_at FROM sessions WHERE id = ?), ?),
           ?)`,
      )
      .run(state.session_id, state.style, state.bpm, JSON.stringify(state), state.session_id, now, now);

    return {
      id: state.session_id,
      style: state.style,
      bpm: state.bpm,
      created_at: now,
      updated_at: now,
    };
  }

  saveState(stateInput: unknown): void {
    const state = performanceStateSchema.parse(stateInput);
    const now = new Date().toISOString();
    const updated = this.db
      .prepare(
        `UPDATE sessions
         SET style = ?, bpm = ?, state_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(state.style, state.bpm, JSON.stringify(state), now, state.session_id);

    if (updated.changes === 0) {
      this.createSession(state);
    }
  }

  loadState(sessionId: string): PerformanceState | null {
    const row = this.db.prepare("SELECT state_json FROM sessions WHERE id = ?").get(sessionId) as
      | { state_json: string }
      | undefined;

    return row ? performanceStateSchema.parse(JSON.parse(row.state_json)) : null;
  }

  listSessions(): SessionSummary[] {
    const rows = this.db
      .prepare("SELECT id, style, bpm, created_at, updated_at FROM sessions ORDER BY updated_at DESC")
      .all() as unknown[];

    return rows.map((row) => row as SessionSummary);
  }

  deleteSession(sessionId: string): void {
    this.db.prepare("DELETE FROM patch_log WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM rollback_snapshots WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM speech_manifests WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM music_plans WHERE session_id = ?").run(sessionId);
    this.db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
  }

  appendPatchLog(entry: PatchLogEntry): number {
    const result = this.db
      .prepare(
        `INSERT INTO patch_log (session_id, patch_json, accepted, issues_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        entry.session_id,
        JSON.stringify(entry.patch),
        entry.accepted ? 1 : 0,
        JSON.stringify(entry.issues),
        new Date().toISOString(),
      );
    return Number(result.lastInsertRowid);
  }

  listPatchLog(sessionId: string, limit = 100): PatchLogRow[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, patch_json, accepted, issues_json, created_at
         FROM patch_log WHERE session_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(sessionId, limit) as Array<{
      id: number;
      session_id: string;
      patch_json: string;
      accepted: number;
      issues_json: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      session_id: row.session_id,
      patch: JSON.parse(row.patch_json) as PerformancePatch,
      accepted: row.accepted === 1,
      issues: JSON.parse(row.issues_json) as unknown[],
      created_at: row.created_at,
    }));
  }

  saveRollbackSnapshot(snapshot: StoredRollbackSnapshot): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO rollback_snapshots
         (id, session_id, revision, reason, state_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        snapshot.id,
        snapshot.session_id,
        snapshot.revision,
        snapshot.reason,
        JSON.stringify(snapshot.state),
        snapshot.created_at,
      );
  }

  loadRollbackSnapshot(snapshotId: string): StoredRollbackSnapshot | null {
    const row = this.db
      .prepare(
        `SELECT id, session_id, revision, reason, state_json, created_at
         FROM rollback_snapshots WHERE id = ?`,
      )
      .get(snapshotId) as
      | {
          id: string;
          session_id: string;
          revision: number;
          reason: string;
          state_json: string;
          created_at: string;
        }
      | undefined;

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      session_id: row.session_id,
      revision: row.revision,
      reason: row.reason,
      state: performanceStateSchema.parse(JSON.parse(row.state_json)),
      created_at: row.created_at,
    };
  }

  listRollbackSnapshots(sessionId: string, limit = 20): StoredRollbackSnapshot[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, revision, reason, state_json, created_at
         FROM rollback_snapshots WHERE session_id = ? ORDER BY revision DESC LIMIT ?`,
      )
      .all(sessionId, limit) as Array<{
      id: string;
      session_id: string;
      revision: number;
      reason: string;
      state_json: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      session_id: row.session_id,
      revision: row.revision,
      reason: row.reason,
      state: performanceStateSchema.parse(JSON.parse(row.state_json)),
      created_at: row.created_at,
    }));
  }

  saveSpeechManifest(manifest: SpeechManifest): void {
    const parsed = speechManifestSchema.parse(manifest);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO speech_manifests
         (id, session_id, model, voice, text_hash, output_path, format, duration_estimate, gain, duck_music, duck_depth, disclosure, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        parsed.speech_id,
        parsed.session_id,
        parsed.model,
        parsed.voice,
        parsed.text_hash,
        parsed.output_path,
        parsed.format,
        parsed.duration_estimate_seconds,
        parsed.gain,
        parsed.duck_music ? 1 : 0,
        parsed.duck_depth,
        parsed.disclosure,
        parsed.created_at,
      );
  }

  listSpeechManifests(sessionId: string): SpeechManifest[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, model, voice, text_hash, output_path, format, duration_estimate, gain, duck_music, duck_depth, disclosure, created_at
         FROM speech_manifests WHERE session_id = ? ORDER BY created_at DESC`,
      )
      .all(sessionId) as Array<{
      id: string;
      session_id: string;
      model: string;
      voice: string;
      text_hash: string;
      output_path: string;
      format: string;
      duration_estimate: number;
      gain: number;
      duck_music: number;
      duck_depth: number;
      disclosure: string;
      created_at: string;
    }>;

    return rows.map((row) =>
      speechManifestSchema.parse({
        speech_id: row.id,
        session_id: row.session_id,
        model: row.model,
        voice: row.voice,
        text_hash: row.text_hash,
        output_path: row.output_path,
        format: row.format,
        duration_estimate_seconds: row.duration_estimate,
        gain: row.gain,
        duck_music: row.duck_music === 1,
        duck_depth: row.duck_depth,
        disclosure: row.disclosure,
        created_at: row.created_at,
      }),
    );
  }

  saveMusicPlan(sessionId: string, plan: MusicPlan): void {
    const parsed = musicPlanSchema.parse(plan);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO music_plans (session_id, video_id, plan_json, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(sessionId, parsed.video_id, JSON.stringify(parsed), new Date().toISOString());
  }

  loadMusicPlan(sessionId: string): MusicPlan | null {
    const row = this.db
      .prepare("SELECT plan_json FROM music_plans WHERE session_id = ?")
      .get(sessionId) as { plan_json: string } | undefined;
    if (!row) {
      return null;
    }
    return musicPlanSchema.parse(JSON.parse(row.plan_json));
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        style TEXT NOT NULL,
        bpm REAL NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS patch_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        patch_json TEXT NOT NULL,
        accepted INTEGER NOT NULL,
        issues_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );

      CREATE TABLE IF NOT EXISTS rollback_snapshots (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        reason TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );

      CREATE TABLE IF NOT EXISTS speech_manifests (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        model TEXT NOT NULL,
        voice TEXT NOT NULL,
        text_hash TEXT NOT NULL,
        output_path TEXT NOT NULL,
        format TEXT NOT NULL,
        duration_estimate REAL NOT NULL,
        gain REAL NOT NULL,
        duck_music INTEGER NOT NULL,
        duck_depth REAL NOT NULL,
        disclosure TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );

      CREATE TABLE IF NOT EXISTS music_plans (
        session_id TEXT PRIMARY KEY,
        video_id TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );
    `);
  }
}
