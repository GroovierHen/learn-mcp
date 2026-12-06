import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// Builds the MCP handler. It holds no request data: for every request it calls
// createServer() to get a brand-new McpServer, and it answers only at /mcp.
//
// When a note is created or deleted, notify.resourcesChanged() sends
// notifications/resources/list_changed to every subscriptions/listen stream
// open on this handler. Its event bus lives in this copy of the Worker's
// memory, so streams held open by other copies of the Worker don't hear it.
export function createNotesHandler() {
  const handler = createMcpHandler(
    () => createServer({ onNotesChanged: () => handler.notify.resourcesChanged() }),
    { route: "/mcp" },
  );
  return handler;
}
