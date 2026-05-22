import type { LiveStatePacket } from "@mnehmos/strudel-live-engine";
import "./styles.css";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("Missing app root.");
}

interface ToolResult {
  kind: "tool_result";
  id: string;
  ok: boolean;
  result?: unknown;
  error?: unknown;
}

const TEMPLATES = [
  "cold_briefing",
  "war_room_escalation",
  "market_panic",
  "imperial_decay",
  "acid_glitch_livecode",
];

let socket: WebSocket | null = null;
let lastPacket: LiveStatePacket | null = null;
const pendingCalls = new Map<string, (result: ToolResult) => void>();
const log: string[] = [];

renderShell();
connect();

function renderShell(): void {
  if (!app) return;
  app.innerHTML = `
    <section class="controller">
      <header>
        <div>
          <p class="eyebrow">Human Override</p>
          <h1>Mnehmos Strudel Controller</h1>
        </div>
        <div class="status" id="status" data-state="connecting">connecting</div>
      </header>

      <section class="grid">
        <article>
          <h2>Transport</h2>
          <div class="row">
            <button class="btn primary" data-action="play">▶ Play</button>
            <button class="btn" data-action="pause">⏸ Pause</button>
            <button class="btn" data-action="stop">⏹ Stop</button>
            <button class="btn danger" data-action="panic">⛔ Panic</button>
          </div>
          <div class="row">
            <label>BPM <input type="number" id="bpm-input" min="40" max="180" step="1" value="92" /></label>
            <button class="btn" data-action="set-bpm">Set BPM</button>
            <label class="toggle"><input type="checkbox" id="safe-mode"/> Safe mode</label>
          </div>
        </article>

        <article>
          <h2>Sessions</h2>
          <div class="row">
            <select id="template-select">
              ${TEMPLATES.map((t) => `<option value="${t}">${t}</option>`).join("")}
            </select>
            <button class="btn" data-action="load-template">Load template</button>
            <button class="btn" data-action="snapshot">Snapshot</button>
            <button class="btn" data-action="rollback">Rollback</button>
          </div>
          <div class="row">
            <button class="btn" data-action="import-plan">Import myanmar_junta_21 plan</button>
            <button class="btn" data-action="flush-queue">Flush ready patches</button>
          </div>
        </article>

        <article>
          <h2>Live state</h2>
          <div class="hud" id="hud"></div>
          <h3>Active tracks</h3>
          <ol id="tracks"></ol>
          <h3>Queued patches</h3>
          <ol id="queued"></ol>
        </article>

        <article>
          <h2>Track ops</h2>
          <div class="row">
            <input type="text" id="track-id" placeholder="track id (e.g. kick)" />
            <input type="text" id="track-pattern" placeholder="pattern (e.g. bd*2)" />
            <button class="btn" data-action="set-pattern">Set pattern</button>
          </div>
          <div class="row">
            <button class="btn" data-action="track-mute">Mute</button>
            <button class="btn" data-action="track-unmute">Unmute</button>
            <button class="btn" data-action="track-solo">Solo</button>
            <button class="btn" data-action="track-unsolo">Unsolo</button>
            <label>Gain <input type="number" id="track-gain" min="0" max="1" step="0.01" value="0.5" /></label>
            <button class="btn" data-action="track-gain">Set gain</button>
          </div>
        </article>

        <article>
          <h2>Speech</h2>
          <textarea id="speech-text" placeholder="Speech text..."></textarea>
          <div class="row">
            <input type="text" id="speech-id" placeholder="speech id" value="cue_intro" />
            <select id="speech-voice">
              <option value="coral">coral</option>
              <option value="alloy">alloy</option>
              <option value="echo">echo</option>
              <option value="onyx">onyx</option>
              <option value="nova">nova</option>
              <option value="sage">sage</option>
              <option value="shimmer">shimmer</option>
              <option value="verse">verse</option>
            </select>
            <label>Gain <input type="number" id="speech-gain" min="0" max="0.85" step="0.01" value="0.55"/></label>
            <label class="toggle"><input type="checkbox" id="speech-duck" checked /> Duck music</label>
          </div>
          <div class="row">
            <button class="btn" data-action="speech-validate">Validate</button>
            <button class="btn primary" data-action="speech-synthesize">Synthesize</button>
            <button class="btn" data-action="speech-schedule">Schedule</button>
            <button class="btn" data-action="speech-play">Play</button>
            <button class="btn" data-action="speech-mute">Mute</button>
          </div>
        </article>

        <article class="span">
          <h2>Validation / log</h2>
          <pre id="log"></pre>
        </article>
      </section>
    </section>
  `;

  app.addEventListener("click", handleClick);
}

function handleClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  const action = target.dataset.action;
  if (!action) return;

  switch (action) {
    case "play":
    case "pause":
    case "stop":
      callTool("performance_manage", action, {});
      break;
    case "panic":
      callTool("performance_manage", "panic", { reason: "controller panic" });
      break;
    case "set-bpm": {
      const bpm = Number(queryValue("#bpm-input"));
      if (!Number.isFinite(bpm)) return;
      const cur = lastPacket?.bpm ?? bpm;
      const clamped = Math.max(cur - 18, Math.min(cur + 18, bpm));
      const patch = {
        type: "performance_patch",
        intent: `set bpm to ${clamped}`,
        apply_at: "next_bar",
        requested_by: "human",
        changes: [{ op: "set_bpm", bpm: clamped }],
      };
      callTool("patch_manage", "apply", { patch });
      break;
    }
    case "load-template":
      callTool("session_manage", "create", { template: queryValue("#template-select") });
      break;
    case "snapshot":
      callTool("session_manage", "snapshot", { reason: "controller snapshot" });
      break;
    case "rollback":
      callTool("patch_manage", "rollback", {});
      break;
    case "import-plan":
      callTool("cue_manage", "import_music_plan", { example: "myanmar_junta_21" });
      break;
    case "flush-queue":
      callTool("patch_manage", "flush_queue", {});
      break;
    case "set-pattern": {
      const trackId = queryValue("#track-id");
      const pattern = queryValue("#track-pattern");
      const patch = {
        type: "performance_patch",
        intent: `set pattern on ${trackId}`,
        apply_at: "next_bar",
        requested_by: "human",
        changes: [{ op: "set_pattern", track_id: trackId, pattern }],
      };
      callTool("patch_manage", "apply", { patch });
      break;
    }
    case "track-mute":
    case "track-unmute":
    case "track-solo":
    case "track-unsolo":
      callTool("track_manage", action.replace("track-", ""), { track_id: queryValue("#track-id") });
      break;
    case "track-gain": {
      const trackId = queryValue("#track-id");
      const gain = Number(queryValue("#track-gain"));
      callTool("track_manage", "set_gain", { track_id: trackId, gain });
      break;
    }
    case "speech-validate":
    case "speech-synthesize": {
      const intent = buildSpeechIntent();
      callTool("speech_manage", action === "speech-validate" ? "validate" : "synthesize", { intent });
      break;
    }
    case "speech-schedule":
      callTool("speech_manage", "schedule", {
        speech_id: queryValue("#speech-id"),
        apply_at: "next_bar",
      });
      break;
    case "speech-play":
      callTool("speech_manage", "play", { speech_id: queryValue("#speech-id") });
      break;
    case "speech-mute":
      callTool("speech_manage", "mute", { speech_id: queryValue("#speech-id") });
      break;
  }

  const safeModeEl = document.querySelector<HTMLInputElement>("#safe-mode");
  if (safeModeEl && action !== "panic" && action !== "rollback") {
    const desired = safeModeEl.checked;
    if (lastPacket && desired !== lastPacket.safe_mode) {
      callTool("performance_manage", "set_safe_mode", { enabled: desired, reason: "operator toggle" });
    }
  }
}

function buildSpeechIntent() {
  return {
    id: queryValue("#speech-id") || "cue_intro",
    text: (document.querySelector<HTMLTextAreaElement>("#speech-text")?.value ?? "").trim(),
    voice: queryValue("#speech-voice"),
    model: "gpt-4o-mini-tts",
    instructions: "Energetic UK bass-music tutorial narrator. Short, clear, excited, not shouty.",
    apply_at: "next_bar",
    gain: Number(queryValue("#speech-gain") || "0.55"),
    duck_music: document.querySelector<HTMLInputElement>("#speech-duck")?.checked ?? true,
    duck_depth: 0.55,
    max_duration_seconds: 8,
    disclosure: "AI-generated voice",
    requested_by: "human",
  };
}

function queryValue(selector: string): string {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector);
  return el?.value ?? "";
}

function connect(): void {
  socket = new WebSocket("ws://127.0.0.1:8787");

  socket.addEventListener("open", () => {
    setStatus("connected");
    socket?.send(JSON.stringify({ kind: "request_state" }));
  });

  socket.addEventListener("close", () => {
    setStatus("disconnected");
    window.setTimeout(connect, 1500);
  });

  socket.addEventListener("error", () => setStatus("error"));

  socket.addEventListener("message", (message) => {
    let payload: { kind: string } & Record<string, unknown>;
    try {
      payload = JSON.parse(String(message.data));
    } catch {
      return;
    }
    handleFrame(payload);
  });
}

function handleFrame(payload: { kind: string } & Record<string, unknown>): void {
  if (payload.kind === "state_packet") {
    lastPacket = payload.packet as LiveStatePacket;
    renderHud();
  } else if (payload.kind === "tool_result") {
    const result = payload as unknown as ToolResult;
    const cb = pendingCalls.get(result.id);
    if (cb) {
      pendingCalls.delete(result.id);
      cb(result);
    }
    pushLog(`← ${result.ok ? "ok" : "err"} ${result.id}: ${truncate(JSON.stringify(result.result ?? result.error))}`);
  } else if (payload.kind === "error") {
    pushLog(`error: ${payload.message}`);
  }
}

function callTool(tool: string, action: string, args: Record<string, unknown>): Promise<ToolResult> {
  return new Promise((resolve) => {
    if (!socket || socket.readyState !== socket.OPEN) {
      resolve({ kind: "tool_result", id: "offline", ok: false, error: "socket offline" });
      return;
    }
    const id = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    pendingCalls.set(id, resolve);
    socket.send(JSON.stringify({ kind: "tool_call", id, tool, action, args }));
    pushLog(`→ ${tool}.${action} ${truncate(JSON.stringify(args))}`);
  });
}

function setStatus(value: string): void {
  const status = document.querySelector<HTMLDivElement>("#status");
  if (status) {
    status.textContent = value;
    status.dataset.state = value;
  }
}

function renderHud(): void {
  if (!lastPacket) return;
  const hud = document.querySelector<HTMLDivElement>("#hud");
  if (hud) {
    hud.innerHTML = `
      <div class="cell"><span>Transport</span><strong>${lastPacket.transport}</strong></div>
      <div class="cell"><span>BPM</span><strong>${lastPacket.bpm.toFixed(1)}</strong></div>
      <div class="cell"><span>Bar/Beat</span><strong>${lastPacket.bar}.${lastPacket.beat}</strong></div>
      <div class="cell"><span>Phrase</span><strong>${lastPacket.phrase}</strong></div>
      <div class="cell"><span>Scene</span><strong>${escapeHtml(lastPacket.current_scene)}</strong></div>
      <div class="cell ${lastPacket.safe_mode ? "warn" : ""}"><span>Safe mode</span><strong>${lastPacket.safe_mode ? "ON" : "off"}</strong></div>
    `;
  }
  const tracks = document.querySelector<HTMLOListElement>("#tracks");
  if (tracks) {
    tracks.innerHTML = lastPacket.active_tracks.length
      ? lastPacket.active_tracks.map((id) => `<li>${escapeHtml(id)}</li>`).join("")
      : `<li class="dim">no active tracks</li>`;
  }
  const queued = document.querySelector<HTMLOListElement>("#queued");
  if (queued) {
    queued.innerHTML = lastPacket.queued_patches.length
      ? lastPacket.queued_patches
          .map((q) => `<li><code>${escapeHtml(q.patch_id)}</code> @ ${escapeHtml(q.apply_at)}<br/><span class="dim">${escapeHtml(q.intent)}</span></li>`)
          .join("")
      : `<li class="dim">no queued patches</li>`;
  }
  const safe = document.querySelector<HTMLInputElement>("#safe-mode");
  if (safe) safe.checked = lastPacket.safe_mode;
}

function pushLog(line: string): void {
  log.unshift(`${new Date().toLocaleTimeString()} ${line}`);
  log.splice(40);
  const el = document.querySelector<HTMLPreElement>("#log");
  if (el) el.textContent = log.join("\n");
}

function truncate(value: string): string {
  return value.length > 220 ? `${value.slice(0, 220)}…` : value;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
