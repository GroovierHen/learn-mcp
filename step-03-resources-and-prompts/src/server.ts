import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note";
import { registerDeleteNote } from "./tools/delete-note";
import { registerGetNote } from "./tools/get-note";
import { registerListNotes } from "./tools/list-notes";
import { registerNoteResources } from "./resources/note-resources";
import { registerSummarizeNotes } from "./prompts/summarize-notes";

export interface ServerOptions {
  // Called after a note is created or deleted, so the handler can tell clients
  // that the resource list changed.
  onNotesChanged: () => void;
}

// The factory the handler calls on every request. Everything about a request
// lives inside the server built here and is thrown away when the request ends.
export function createServer({ onNotesChanged }: ServerOptions): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-03", version: "0.1.0" });

  // The notes live in Workers KV (the NOTES binding), which every copy of the
  // Worker can read. Nothing about a note is kept in this server or in memory.
  const notes = env.NOTES;

  registerListNotes(server, notes);
  registerGetNote(server, notes);
  registerCreateNote(server, notes, onNotesChanged);
  registerDeleteNote(server, notes, onNotesChanged);

  // Every note is also a resource at note://<id>.
  registerNoteResources(server, notes);

  // One prompt the user can pick: a summary of their notes, optionally by tag.
  registerSummarizeNotes(server);

  return server;
}
