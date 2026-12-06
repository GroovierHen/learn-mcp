import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { deleteNote, noteIdSchema, noteSummarySchema } from "../notes-store";
import { noteNotFound, storeFailure } from "../tool-errors";

const inputSchema = z.object({
  id: noteIdSchema.describe("The ID of the note to delete, as returned by list_notes or create_note."),
});

const outputSchema = z.object({
  deleted: noteSummarySchema.describe("The note that was deleted."),
});

// onNotesChanged runs after a note is deleted, so clients watching the
// resource list (subscriptions/listen) hear that it changed.
export function registerDeleteNote(server: McpServer, kv: KVNamespace, onNotesChanged: () => void): void {
  server.registerTool(
    "delete_note",
    {
      title: "Delete a note",
      description:
        "Permanently delete one note by its ID. A deleted note can't be recovered. Use it when the user asks to " +
        "delete or remove a specific note. If you don't have the note's ID, find it with list_notes first.",
      inputSchema,
      outputSchema,
      // Destructive, so hosts ask the user first. Idempotent: deleting the same
      // note twice leaves the store exactly as deleting it once.
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        const deleted = await deleteNote(kv, id);
        if (deleted === null) {
          return noteNotFound(id, "nothing was deleted");
        }
        onNotesChanged();
        return {
          content: [{ type: "text", text: `Deleted the note "${deleted.title}" (ID ${deleted.id}).` }],
          structuredContent: { deleted },
        };
      } catch (error) {
        return storeFailure("delete_note", error);
      }
    },
  );
}
