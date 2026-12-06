import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note";
import { registerDeleteNote } from "./tools/delete-note";
import { registerGetNote } from "./tools/get-note";
import { registerListNotes } from "./tools/list-notes";

// The factory the handler calls on every request. Everything about a request
// lives inside the server built here and is thrown away when the request ends.
export function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-03", version: "0.1.0" });

  // The notes live in Workers KV (the NOTES binding), which every copy of the
  // Worker can read. Nothing about a note is kept in this server or in memory.
  const notes = env.NOTES;

  registerListNotes(server, notes);
  registerGetNote(server, notes);
  registerCreateNote(server, notes);
  registerDeleteNote(server, notes);

  return server;
}
