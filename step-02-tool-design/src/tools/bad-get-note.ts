import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately badly designed, for comparison with get-note.ts (see
// tool-design-comparison.md). Not registered on the server, so it is never
// deployed or offered to a model. Don't copy this pattern.
//
// What's wrong on purpose: a vague name, no title or description, a loose
// schema with a meaningless parameter name, no annotations, no output schema,
// raw stored JSON as the result, and "null" instead of an error when nothing
// is found.
export function registerBadGetNote(server: McpServer, kv: KVNamespace): void {
  server.registerTool("get", { inputSchema: z.object({ q: z.string() }) }, async ({ q }) => {
    const value = await kv.get(`note:${q}`);
    return { content: [{ type: "text", text: value ?? "null" }] };
  });
}
