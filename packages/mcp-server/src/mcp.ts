import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { LiveToolRuntime } from "./runtime.js";
import { formatToolError, formatToolResult, invokeTool, responseMode, toolCatalog, type ToolName } from "./tools.js";

export interface McpServerInfo {
  name: string;
  version: string;
}

export async function startMcpStdioServer(
  runtime: LiveToolRuntime,
  info: McpServerInfo = { name: "mnehmos.strudel.live", version: "0.1.0" },
): Promise<Server> {
  const server = new Server(
    { name: info.name, version: info.version },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toolCatalog.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name as ToolName;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    if (!toolCatalog.some((t) => t.name === name)) {
      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(formatToolError(name, undefined, `Unknown tool: ${name}`)) }],
      };
    }
    try {
      const result = await invokeTool(runtime, { tool: name, args });
      return {
        content: [{ type: "text", text: JSON.stringify(formatToolResult(name, String(args.action ?? ""), result, responseMode(args))) }],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(formatToolError(name, String(args.action ?? ""), error)) }],
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}
