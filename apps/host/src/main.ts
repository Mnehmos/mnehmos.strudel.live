import type { HostCommand, LiveStatePacket } from "@mnehmos/strudel-live-engine";
import type { PerformanceState } from "@mnehmos/strudel-schemas";
import { SpeechRouter } from "./speech-router.js";
import { ensureStrudelStarted, evaluateStrudelSource, panicStrudel, getLastSource } from "./strudel-runtime.js";
import "./styles.css";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("Missing app root.");
}

const events: string[] = [];
let lastSource = "// Waiting for full_sync from mnehmos.strudel.live.";
let lastPacket: LiveStatePacket | null = null;
let lastState: PerformanceState | null = null;
let socket: WebSocket | null = null;
let lastFrameAt = Date.now();
let staleTimer: number | null = null;
let audioStarted = false;

const speech = new SpeechRouter({
  onSpeechStatus: (id, status) => pushEvent(`speech ${id} ${status}`),
});

function startStaleWatch(): void {
  if (staleTimer !== null) return;
  staleTimer = window.setInterval(() => {
    if (!socket || socket.readyState !== socket.OPEN) return;
    const silence = Date.now() - lastFrameAt;
    if (silence > 8000) {
      setStatus("stale (no state)");
      try {
        socket.close();
      } catch {
        /* ignore */
      }
    }
  }, 1500);
}

renderShell();
connect();

document
  .querySelector<HTMLButtonElement>("[data-action=enable-audio]")
  ?.addEventListener("click", async () => {
    if (audioStarted) {
      pushEvent("audio engine already started");
      return;
    }
    try {
      await ensureStrudelStarted();
      await speech.ensureStarted();
      audioStarted = true;
      pushEvent("strudel runtime + speech router started");
      // If we have a pending full_sync source, evaluate it now.
      const cached = getLastSource();
      if (!cached && lastSource && !lastSource.startsWith("//")) {
        await evaluateStrudelSource(lastSource);
        pushEvent("evaluated cached strudel source");
      }
      render();
    } catch (error) {
      pushEvent(`audio start failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

document.querySelector<HTMLButtonElement>("[data-action=panic]")?.addEventListener("click", () => {
  panicStrudel();
  speech.muteSpeech("*");
  socket?.send(
    JSON.stringify({
      kind: "tool_call",
      id: `panic-${Date.now()}`,
      tool: "performance_manage",
      action: "panic",
      args: { reason: "host panic" },
    }),
  );
  pushEvent("local panic + strudel hush");
});

function connect(): void {
  socket = new WebSocket("ws://127.0.0.1:8787");

  socket.addEventListener("open", () => {
    setStatus("connected");
    lastFrameAt = Date.now();
    startStaleWatch();
    socket?.send(JSON.stringify({ kind: "request_state" }));
    socket?.send(JSON.stringify({ kind: "host_status", status: "online" }));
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
      pushEvent("ignored malformed frame");
      return;
    }
    handleFrame(payload);
  });
}

function handleFrame(payload: { kind: string } & Record<string, unknown>): void {
  lastFrameAt = Date.now();
  if (payload.kind === "host_command") {
    applyHostCommand(payload.command as HostCommand);
  } else if (payload.kind === "state_packet") {
    lastPacket = payload.packet as LiveStatePacket;
    render();
  } else if (payload.kind === "full_state") {
    lastState = payload.state as PerformanceState;
    if (lastState.speech_manifests?.length) {
      speech.rememberManifests(lastState.speech_manifests);
    }
    render();
  } else if (payload.kind === "error") {
    pushEvent(`server error: ${String(payload.message)}`);
  }
}

function applyHostCommand(command: HostCommand): void {
  // Speech / scheduling commands go to the speech router.
  if (
    command.type === "schedule_speech" ||
    command.type === "play_speech" ||
    command.type === "mute_speech"
  ) {
    speech.handleCommand(command);
    if (command.type === "play_speech") pushEvent(`speech requested: ${command.speech_id}`);
    if (command.type === "schedule_speech") pushEvent(`speech prepared: ${command.manifest.speech_id}`);
    return;
  }

  // All music-affecting commands re-evaluate the full source. The compiler
  // already emits a complete Strudel program in `full_sync.source`; track-level
  // commands (set_pattern, set_gain, mute, set_bpm, etc.) update the server
  // state which then broadcasts a fresh full_sync. We just listen for that.
  if (command.type === "full_sync") {
    lastSource = command.source;
    pushEvent(`full_sync rev ${command.revision} (${command.tracks.length} tracks)`);
    if (audioStarted) {
      void evaluateStrudelSource(command.source).catch((error) => {
        pushEvent(`strudel eval error: ${error instanceof Error ? error.message : String(error)}`);
      });
    } else {
      pushEvent("audio not started yet — click Start audio");
    }
    render();
    return;
  }

  if (command.type === "panic") {
    panicStrudel();
    pushEvent(`panic: ${command.reason}`);
    return;
  }

  if (command.type === "transport") {
    pushEvent(`transport ${command.action}`);
    // Strudel's REPL handles play/pause via repl.stop()/setPattern.
    if (command.action === "stop" || command.action === "pause") {
      panicStrudel();
    }
    return;
  }

  if (command.type === "set_safe_mode") {
    pushEvent(`safe mode ${command.enabled ? "on" : "off"}: ${command.reason}`);
    return;
  }

  // For granular commands (set_pattern, set_gain, mute, etc.) we wait for the
  // follow-up full_sync. Just log them.
  if ("apply_at" in command) {
    pushEvent(`${command.type} queued at ${command.apply_at}`);
  }
}

function renderShell(): void {
  if (!app) return;
  app.innerHTML = `
    <section class="shell">
      <header>
        <div>
          <p class="eyebrow">Live Strudel Runtime</p>
          <h1>Mnehmos Strudel Live Host</h1>
        </div>
        <div class="header-right">
          <div class="status" id="status" data-state="connecting">connecting</div>
          <button class="btn primary" type="button" data-action="enable-audio">Start audio</button>
          <button class="btn danger" type="button" data-action="panic">Panic</button>
        </div>
      </header>
      <section class="hud" id="hud"></section>
      <section class="grid">
        <article>
          <h2>Live Strudel source (evaluated)</h2>
          <pre id="source"></pre>
        </article>
        <article>
          <h2>Live state</h2>
          <div id="live-state"></div>
        </article>
        <article class="span">
          <h2>Host events</h2>
          <ol id="events"></ol>
        </article>
      </section>
    </section>
  `;
}

function render(): void {
  const source = document.querySelector<HTMLPreElement>("#source");
  if (source) source.textContent = lastSource;

  const eventList = document.querySelector<HTMLOListElement>("#events");
  if (eventList) {
    eventList.innerHTML = events.map((event) => `<li>${escapeHtml(event)}</li>`).join("");
  }

  const hud = document.querySelector<HTMLDivElement>("#hud");
  if (hud && lastPacket) {
    hud.innerHTML = `
      <div class="hud-cell"><span>Transport</span><strong>${lastPacket.transport}</strong></div>
      <div class="hud-cell"><span>BPM</span><strong>${lastPacket.bpm.toFixed(1)}</strong></div>
      <div class="hud-cell"><span>Bar</span><strong>${lastPacket.bar}</strong></div>
      <div class="hud-cell"><span>Beat</span><strong>${lastPacket.beat}</strong></div>
      <div class="hud-cell"><span>Phrase</span><strong>${lastPacket.phrase}</strong></div>
      <div class="hud-cell"><span>Scene</span><strong>${escapeHtml(lastPacket.current_scene)}</strong></div>
      <div class="hud-cell"><span>Energy</span><strong>${lastPacket.energy.toFixed(2)}</strong></div>
      <div class="hud-cell"><span>Master</span><strong>${lastPacket.master_gain.toFixed(2)}</strong></div>
      <div class="hud-cell ${lastPacket.safe_mode ? "warn" : ""}"><span>Safe mode</span><strong>${lastPacket.safe_mode ? "ON" : "off"}</strong></div>
      <div class="hud-cell ${audioStarted ? "" : "warn"}"><span>Audio</span><strong>${audioStarted ? "live" : "click Start"}</strong></div>
    `;
  }

  const live = document.querySelector<HTMLDivElement>("#live-state");
  if (live && lastPacket) {
    const tracks = lastPacket.active_tracks.length
      ? lastPacket.active_tracks.map((id) => `<li>${escapeHtml(id)}</li>`).join("")
      : `<li class="dim">no active tracks</li>`;
    const queued = lastPacket.queued_patches.length
      ? lastPacket.queued_patches
          .map(
            (qp) =>
              `<li><code>${escapeHtml(qp.patch_id)}</code> @ ${escapeHtml(qp.apply_at)} → bar ${qp.target_bar ?? "?"}<br/><span class="dim">${escapeHtml(qp.intent)}</span></li>`,
          )
          .join("")
      : `<li class="dim">no queued patches</li>`;
    const rollbacks = lastPacket.recent_rollback_points.length
      ? lastPacket.recent_rollback_points
          .map(
            (r) =>
              `<li><code>${escapeHtml(r.id)}</code> rev ${r.revision}<br/><span class="dim">${escapeHtml(r.reason)}</span></li>`,
          )
          .join("")
      : `<li class="dim">no rollback points</li>`;

    live.innerHTML = `
      <h3>Active tracks (${lastPacket.active_tracks.length})</h3>
      <ol>${tracks}</ol>
      <h3>Queued patches</h3>
      <ol>${queued}</ol>
      <h3>Rollback points</h3>
      <ol>${rollbacks}</ol>
      <h3>Recent intents</h3>
      <ol>${events
        .slice(0, 5)
        .map((e) => `<li class="dim">${escapeHtml(e)}</li>`)
        .join("")}</ol>
    `;
  }

  void lastState;
}

function setStatus(value: string): void {
  const status = document.querySelector<HTMLDivElement>("#status");
  if (status) {
    status.textContent = value;
    status.dataset.state = value;
  }
}

function pushEvent(event: string): void {
  events.unshift(`${new Date().toLocaleTimeString()} ${event}`);
  events.splice(20);
  render();
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
