import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createNote, noteSummarySchema } from "../notes-store";
import { storeFailure } from "../tool-errors";

const inputSchema = z.object({
  title: z
    .string({ error: "A title is required, as text." })
    .trim()
    .min(1, { error: "The title can't be empty. Give the note a short title." })
    .max(100, { error: "The title can be at most 100 characters. Shorten it, and put the detail in body." })
    .describe('A short title for the note, up to 100 characters, for example "Call Hamid Traders about the late order".'),
  body: z
    .string({ error: "The note's text (body) is required, as text." })
    .trim()
    .min(1, { error: "The note's text (body) can't be empty." })
    .max(4000, { error: "The note's text (body) can be at most 4,000 characters. Shorten it, or split it into several notes." })
    .describe("The note's text, up to 4,000 characters."),
});

export function registerCreateNote(server: McpServer, kv: KVNamespace): void {
  server.registerTool(
    "create_note",
    {
      title: "Create a note",
      description:
        "Save a new note with a title and text, and get back its ID. Use it when the user asks to write down, " +
        "note or save something. It always creates a new note and cannot change an existing one.",
      inputSchema,
      outputSchema: noteSummarySchema,
      // Writes data, but only adds: nothing existing is changed or removed.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ title, body }) => {
      try {
        const note = await createNote(kv, { title, body });
        const output = { id: note.id, title: note.title, createdAt: note.createdAt };
        return {
          content: [{ type: "text", text: `Saved the note "${note.title}" with ID ${note.id}.` }],
          structuredContent: output,
        };
      } catch (error) {
        return storeFailure("create_note", error);
      }
    },
  );
}
