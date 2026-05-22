import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { advanceClock, buildLiveStatePacket, compilePerformanceState } from "@mnehmos/strudel-live-engine";
import { SqliteSessionStore } from "@mnehmos/strudel-storage";
import { loadDotEnv } from "./env.js";
import { startMcpStdioServer } from "./mcp.js";
import { LiveToolRuntime } from "./runtime.js";
import { formatToolError, formatToolResult, invokeTool, responseMode, toolCatalog, type ToolName } from "./tools.js";
import { HostWebSocketBus, type IncomingControlFrame } from "./websocket-bus.js";

// Project root computed from this file's location so the server works regardless
// of the cwd assigned by Claude Desktop, Claude Code, or any other MCP launcher.
// File: <root>/packages/mcp-server/dist/index.js  ->  three levels up
const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = process.env.MNEHMOS_STRUDEL_ROOT
  ? resolve(process.env.MNEHMOS_STRUDEL_ROOT)
  : resolve(scriptDir, "..", "..", "..");

const args = process.argv.slice(2);
const isStdio = args.includes("--stdio") || process.env.MNEHMOS_MCP_TRANSPORT === "stdio";
const isQuiet = args.includes("--quiet") || isStdio;
const busEnableFlag = process.env.MNEHMOS_BUS_ENABLE;
// Default: bus enabled in dev (non-stdio); disabled in stdio mode so Claude Code/Desktop spawns are pure stdio.
const busEnabled = busEnableFlag === undefined ? !isStdio : busEnableFlag === "1" || busEnableFlag === "true";

const diagLogPath = resolve(projectRoot, "data", "mcp-stdio.log");
try {
  mkdirSync(resolve(projectRoot, "data"), { recursive: true });
} catch {
  /* best-effort */
}

const singletonPath = resolve(projectRoot, "data", "mcp-singleton.json");

interface SingletonMarker {
  pid: number;
  bus_port: number;
  bus_enabled: boolean;
  started_at: string;
  node_version: string;
}

function readSingletonMarker(): SingletonMarker | null {
  try {
    if (!existsSync(singletonPath)) return null;
    return JSON.parse(readFileSync(singletonPath, "utf8")) as SingletonMarker;
  } catch {
    return null;
  }
}

function writeSingletonMarker(port: number, busEnabledNow: boolean): void {
  try {
    const marker: SingletonMarker = {
      pid: process.pid,
      bus_port: port,
      bus_enabled: busEnabledNow,
      started_at: new Date().toISOString(),
      node_version: process.version,
    };
    writeFileSync(singletonPath, JSON.stringify(marker, null, 2));
  } catch {
    /* ignore */
  }
}

function clearSingletonMarker(): void {
  try {
    if (!existsSync(singletonPath)) return;
    const current = readSingletonMarker();
    if (current && current.pid === process.pid) {
      unlinkSync(singletonPath);
    }
  } catch {
    /* ignore */
  }
}

function isProcessAlive(pid: number): boolean {
  if (!pid || pid === process.pid) return false;
  try {
    // process.kill(pid, 0) signals nothing but throws if the pid is gone.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function takeoverIfStale(port: number): Promise<void> {
  const prior = readSingletonMarker();
  if (!prior) return;
  if (prior.pid === process.pid) return;
  if (!isProcessAlive(prior.pid)) {
    // Stale file from a crashed run — just clear it.
    try {
      unlinkSync(singletonPath);
    } catch {
      /* ignore */
    }
    return;
  }
  logStderr(`prior MCP server alive (pid=${prior.pid}, port=${prior.bus_port}); sending SIGTERM to take over.`);
  try {
    process.kill(prior.pid, "SIGTERM");
  } catch (error) {
    logStderr(`SIGTERM failed (${error instanceof Error ? error.message : String(error)}); will try SIGKILL.`);
    try {
      process.kill(prior.pid, "SIGKILL");
    } catch {
      /* ignore — may already be gone */
    }
  }
  // Wait up to ~3s for the prior process to die and release the port.
  for (let i = 0; i < 30; i += 1) {
    if (!isProcessAlive(prior.pid)) break;
    await wait(100);
  }
  // Extra grace for socket TIME_WAIT release on Windows.
  await wait(200);
  if (isProcessAlive(prior.pid)) {
    logStderr(`prior pid ${prior.pid} did not exit; SIGKILL.`);
    try {
      process.kill(prior.pid, "SIGKILL");
    } catch {
      /* ignore */
    }
    await wait(300);
  }
  try {
    if (existsSync(singletonPath)) {
      const after = readSingletonMarker();
      if (after && after.pid === prior.pid) unlinkSync(singletonPath);
    }
  } catch {
    /* ignore */
  }
  void port;
}

function logStderr(message: string): void {
  const line = `[strudel-live] ${new Date().toISOString()} ${message}\n`;
  try {
    process.stderr.write(line);
  } catch {
    /* ignore */
  }
  try {
    appendFileSync(diagLogPath, line);
  } catch {
    /* ignore */
  }
}

async function main(): Promise<void> {
  logStderr(`boot start. isStdio=${isStdio} pid=${process.pid} node=${process.version} projectRoot=${projectRoot}`);
  loadDotEnv(resolve(projectRoot, ".env"));
  logStderr(`dotenv loaded; api_key_present=${Boolean(process.env.OPENAI_API_KEY)}`);

  const port = parsePort(process.env.MNEHMOS_BUS_PORT, 8787);

  const bus = new HostWebSocketBus({
    onIncoming: (frame, reply) => handleIncomingFrame(frame, reply),
  });

  let busStarted = false;
  if (busEnabled) {
    await takeoverIfStale(port);
    // One retry: some Windows hosts hold the socket briefly after the prior PID dies.
    busStarted = bus.start(port);
    if (!busStarted) {
      logStderr(`WebSocket bus bind on ${port} failed; waiting 500ms and retrying.`);
      await wait(500);
      busStarted = bus.start(port);
    }
    if (!busStarted) {
      logStderr(`WebSocket bus could not start on port ${port}; continuing without bus.`);
    } else {
      writeSingletonMarker(port, true);
    }
  }

  const sqlitePath = resolve(projectRoot, "data", "mnehmos-strudel-live.sqlite");
  logStderr(`opening sqlite at ${sqlitePath}`);
  const store = new SqliteSessionStore(sqlitePath);
  logStderr("sqlite open");
  const runtime = new LiveToolRuntime({
    store,
    host: busStarted ? bus : undefined,
    templatesDir: resolve(projectRoot, "templates"),
    examplesDir: resolve(projectRoot, "examples"),
    speechOutputDir: resolve(projectRoot, "data", "recordings", "speech"),
  });

  const clock = busStarted ? startInternalClock(runtime, bus) : null;

  if (!isStdio) {
    console.log(
      JSON.stringify(
        {
          service: "mnehmos.strudel.live",
          status: "ready",
          websocket: busStarted ? `ws://127.0.0.1:${port}` : "disabled",
          sqlite: store.path,
          env_file: ".env (server-only)",
          openai_tts_model: process.env.OPENAI_TTS_MODEL ?? "gpt-4o-mini-tts",
          openai_tts_voice: process.env.OPENAI_TTS_VOICE ?? "coral",
          openai_api_key_loaded: Boolean(process.env.OPENAI_API_KEY),
          tools: toolCatalog.map((tool) => ({ name: tool.name, actions: tool.actions })),
          hint: "Pass --stdio to start the MCP transport over stdio. Set MNEHMOS_BUS_ENABLE=1 to force the bus on in stdio mode.",
        },
        null,
        2,
      ),
    );
  } else {
    logStderr(
      `stdio MCP transport ready. bus=${busStarted ? `ws://127.0.0.1:${port}` : "off"} sqlite=${store.path} project_root=${projectRoot}`,
    );
  }

  if (isStdio) {
    logStderr("starting MCP stdio transport");
    try {
      await startMcpStdioServer(runtime);
      logStderr("MCP stdio transport started");
    } catch (error) {
      logStderr(`MCP stdio server failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      process.exit(1);
    }
    // Keep stdin flowing so Node's event loop survives until the MCP client disconnects.
    process.stdin.resume();
    process.stdin.on("end", () => {
      logStderr("stdin end received; exiting");
      process.exit(0);
    });
    process.stdin.on("close", () => {
      logStderr("stdin close received; exiting");
      process.exit(0);
    });
  }

  const shutdown = () => {
    if (clock) clearInterval(clock);
    bus.close();
    try {
      store.close();
    } catch {
      /* ignore */
    }
    clearSingletonMarker();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("exit", () => clearSingletonMarker());

  async function handleIncomingFrame(
    frame: IncomingControlFrame,
    reply: (response: unknown) => void,
  ): Promise<void> {
    if (frame.kind === "transport_tick") {
      const updated = runtime.updateTransportFromHost({
        bar: frame.bar,
        beat: frame.beat,
        phrase: frame.phrase,
      });
      if (updated && busStarted) {
        bus.emit({ kind: "state_packet", packet: buildLiveStatePacket(updated) });
      }
      runtime.flushReadyPatches();
      return;
    }

    if (frame.kind === "request_state") {
      const state = runtime.getStateOrNull();
      if (state && busStarted) {
        // Replay the full_sync host command (carries the compiled Strudel
        // source) so a freshly-connected host can evaluate immediately. Then
        // emit state_packet + full_state for the HUD.
        bus.broadcast(compilePerformanceState(state));
        bus.emitState(state, buildLiveStatePacket(state));
      }
      return;
    }

    if (frame.kind === "host_status") {
      if (!isQuiet) {
        console.log("host status:", frame.status);
      }
      return;
    }

    if (frame.kind === "tool_call") {
      if (!toolCatalog.some((t) => t.name === frame.tool)) {
        reply({ kind: "tool_result", id: frame.id, ok: false, error: formatToolError(frame.tool, frame.action, `unknown tool ${frame.tool}`) });
        return;
      }
      try {
        const args = { action: frame.action, ...(frame.args ?? {}) };
        const result = await invokeTool(runtime, {
          tool: frame.tool as ToolName,
          args,
        });
        reply({
          kind: "tool_result",
          id: frame.id,
          ok: true,
          result: formatToolResult(frame.tool as ToolName, frame.action, result, responseMode(args)),
        });
      } catch (error) {
        reply({
          kind: "tool_result",
          id: frame.id,
          ok: false,
          error: formatToolError(frame.tool, frame.action, error),
        });
      }
    }
  }
}

function startInternalClock(
  runtime: LiveToolRuntime,
  bus: HostWebSocketBus,
): ReturnType<typeof setInterval> {
  let lastTick = Date.now();
  return setInterval(() => {
    const state = runtime.getStateOrNull();
    if (!state || state.transport.status !== "playing") {
      lastTick = Date.now();
      return;
    }
    const now = Date.now();
    const elapsedSeconds = (now - lastTick) / 1000;
    const beats = Math.floor(elapsedSeconds * (state.bpm / 60));
    if (beats <= 0) return;
    lastTick = now;
    const next = advanceClock(state, beats);
    runtime.updateTransportFromHost(next);
    bus.emit({ kind: "state_packet", packet: buildLiveStatePacket(state) });
    runtime.flushReadyPatches();
  }, 250);
}

function parsePort(input: string | undefined, fallback: number): number {
  if (!input) return fallback;
  const parsed = Number(input);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

process.on("uncaughtException", (error) => {
  logStderr(`uncaughtException: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
});
process.on("unhandledRejection", (reason) => {
  logStderr(`unhandledRejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`);
});

main().catch((error) => {
  logStderr(`fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
