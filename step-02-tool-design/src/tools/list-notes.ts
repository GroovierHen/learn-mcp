import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { InvalidCursorError, listNotes, noteSummarySchema, type NotesPage } from "../notes-store";
import { storeFailure, toolError } from "../tool-errors";

const LIMIT_ERROR = "limit must be a whole number from 1 to 50.";
const CURSOR_ERROR = "cursor must be the nextCursor value from a previous list_notes result.";

const inputSchema = z.object({
  limit: z
    .number({ error: LIMIT_ERROR })
    .int({ error: LIMIT_ERROR })
    .min(1, { error: LIMIT_ERROR })
    .max(50, { error: LIMIT_ERROR })
    .default(20)
    .describe("How many notes to return in this page, from 1 to 50. Defaults to 20."),
  cursor: z
    .string({ error: CURSOR_ERROR })
    .min(1, { error: CURSOR_ERROR })
    .max(1024, { error: CURSOR_ERROR })
    .optional()
    .describe(
      "The nextCursor value from the previous list_notes result, to get the next page. " +
        "Leave it out to start at the first page.",
    ),
});

const outputSchema = z.object({
  notes: z.array(noteSummarySchema).describe("The notes on this page: ID, title and creation time."),
  nextCursor: z
    .string()
    .nullable()
    .describe("Pass this as cursor to get the next page. Null when there are no more notes."),
});

function summarize(page: NotesPage): string {
  if (page.notes.length === 0) {
    return "There are no notes on this page.";
  }
  const lines = page.notes.map((note) => `- ${note.title} (ID ${note.id})`);
  const more = page.nextCursor === null ? "" : "\nThere are more notes; pass nextCursor to see the next page.";
  return `${page.notes.length} note(s):\n${lines.join("\n")}${more}`;
}

export function registerListNotes(server: McpServer, kv: KVNamespace): void {
  server.registerTool(
    "list_notes",
    {
      title: "List notes",
      description:
        "List the saved notes, a page at a time: each note's ID, title and creation time, but not its text. " +
        "Use it to see what notes exist or to find a note's ID. To read a note's text, use get_note with its ID. " +
        "Notes are listed in ID order, not by date. When nextCursor is not null, more notes follow.",
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ limit, cursor }) => {
      try {
        const page = await listNotes(kv, { limit, cursor });
        return {
          content: [{ type: "text", text: summarize(page) }],
          structuredContent: { ...page },
        };
      } catch (error) {
        if (error instanceof InvalidCursorError) {
          return toolError(
            "That cursor isn't valid. Call list_notes without a cursor to start again from the first page.",
          );
        }
        return storeFailure("list_notes", error);
      }
    },
  );
}
