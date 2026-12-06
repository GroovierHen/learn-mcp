import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getNote, noteIdSchema, noteSchema } from "../notes-store";
import { noteNotFound, storeFailure } from "../tool-errors";

const inputSchema = z.object({
  id: noteIdSchema.describe(
    "The note's ID, as returned by list_notes or create_note, for example 0b6f3c2e-8f1a-4c7d-9e2b-5a4d3c2b1a09.",
  ),
});

export function registerGetNote(server: McpServer, kv: KVNamespace): void {
  server.registerTool(
    "get_note",
    {
      title: "Get a note",
      description:
        "Get one note's full text by its ID: title, text, tags and creation time. Use it when the user wants to read " +
        "or quote a note. If you don't have the note's ID, find it with list_notes first.",
      inputSchema,
      outputSchema: noteSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        const note = await getNote(kv, id);
        if (note === null) {
          return noteNotFound(id);
        }
        const tags = note.tags.length === 0 ? "" : `\nTags: ${note.tags.join(", ")}`;
        return {
          content: [{ type: "text", text: `${note.title} (created ${note.createdAt})${tags}\n\n${note.body}` }],
          structuredContent: { ...note },
        };
      } catch (error) {
        return storeFailure("get_note", error);
      }
    },
  );
}
