import { WebSocketServer, type WebSocket } from "ws";
import type { HostCommand, LiveStatePacket } from "@mnehmos/strudel-live-engine";
import type { PerformanceState } from "@mnehmos/strudel-schemas";

export type ControlBusFrame =
  | { kind: "host_command"; command: HostCommand }
  | { kind: "state_packet"; packet: LiveStatePacket }
  | { kind: "full_state"; state: PerformanceState }
  | { kind: "transport_tick"; bar: number; beat: number; phrase: number }
  | { kind: "speech_status"; speech_id: string; status: "playing" | "stopped" | "ended" }
  | { kind: "info"; message: string }
  | { kind: "error"; message: string; code?: string };

export type IncomingControlFrame =
  | { kind: "transport_tick"; bar: number; beat: number; phrase: number }
  | { kind: "tool_call"; id: string; tool: string; action: string; args: Record<string, unknown> }
  | { kind: "request_state" }
  | { kind: "host_status"; status: string };

export interface ControlBusOptions {
  port?: number;
  host?: string;
  onIncoming?: (
    frame: IncomingControlFrame,
    reply: (response: unknown) => void,
  ) => void | Promise<void>;
}

export class HostWebSocketBus {
  private server: WebSocketServer | null = null;
  private readonly clients = new Set<WebSocket>();
  private readonly onIncoming?: ControlBusOptions["onIncoming"];

  constructor(options: ControlBusOptions = {}) {
    this.onIncoming = options.onIncoming;
  }

  start(port = 8787, host = "127.0.0.1"): boolean {
    if (this.server) {
      return true;
    }

    try {
      this.server = new WebSocketServer({ host, port });
    } catch (error) {
      process.stderr.write(`[strudel-live] WebSocket bus disabled (could not bind ${host}:${port}): ${error instanceof Error ? error.message : String(error)}\n`);
      this.server = null;
      return false;
    }

    this.server.on("error", (error) => {
      process.stderr.write(`[strudel-live] WebSocket bus error: ${error.message}\n`);
      this.server = null;
    });

    this.server.on("connection", (client) => {
      this.clients.add(client);
      client.on("close", () => this.clients.delete(client));
      client.on("message", async (raw) => {
        let frame: IncomingControlFrame | null = null;
        try {
          const parsed = JSON.parse(raw.toString());
          frame = parsed as IncomingControlFrame;
        } catch {
          client.send(JSON.stringify({ kind: "error", message: "invalid_json" }));
          return;
        }
        if (!frame || typeof frame !== "object" || !("kind" in frame)) {
          client.send(JSON.stringify({ kind: "error", message: "invalid_frame" }));
          return;
        }
        if (this.onIncoming) {
          await this.onIncoming(frame, (response) => {
            try {
              client.send(JSON.stringify(response));
            } catch {
              // best effort
            }
          });
        }
      });
    });

    return true;
  }

  broadcast(command: HostCommand): void {
    this.sendFrame({ kind: "host_command", command });
  }

  emitState(state: PerformanceState, packet: LiveStatePacket): void {
    this.sendFrame({ kind: "full_state", state });
    this.sendFrame({ kind: "state_packet", packet });
  }

  emit(frame: ControlBusFrame): void {
    this.sendFrame(frame);
  }

  close(): void {
    for (const client of this.clients) {
      client.close();
    }
    this.clients.clear();
    this.server?.close();
    this.server = null;
  }

  get clientCount(): number {
    return this.clients.size;
  }

  private sendFrame(frame: ControlBusFrame): void {
    const payload = JSON.stringify(frame);
    for (const client of this.clients) {
      if (client.readyState === client.OPEN) {
        client.send(payload);
      }
    }
  }
}
