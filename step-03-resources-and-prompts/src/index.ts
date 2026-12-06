import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// Built once, when this copy of the Worker starts. It holds no request data:
// for every request it calls createServer() to get a brand-new McpServer.
// It answers only at /mcp and returns 404 for any other path.
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request, env, ctx) {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
