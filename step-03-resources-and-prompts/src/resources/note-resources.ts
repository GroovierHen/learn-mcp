import {
  type McpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import { getNote, listAllNotes, noteIdSchema, type NoteSummary } from "../notes-store";
import { STORE_FAILURE_MESSAGE } from "../tool-errors";

// Each note is also a resource at note://<id>, so the user or the host app can
// attach it to a conversation. The model doesn't choose resources; it chooses
// tools, which is why the notes tools stay as a second way to the same data.

export function noteUri(id: string): string {
  return `note://${id}`;
}

function describeNote(note: NoteSummary): string {
  const tags = note.tags.length === 0 ? "no tags" : `tags: ${note.tags.join(", ")}`;
  return `A note created ${note.createdAt}, with ${tags}.`;
}

// For anything unexpected from KV. The real error goes to the Worker's logs;
// the client gets a JSON-RPC internal error with a fixed message.
function storeFailure(method: string, error: unknown): ProtocolError {
  console.error(`${method}: notes store failure`, error);
  return new ProtocolError(ProtocolErrorCode.InternalError, STORE_FAILURE_MESSAGE);
}

export function registerNoteResources(server: McpServer, kv: KVNamespace): void {
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      // Fills resources/list: one entry per note, newest first.
      list: async () => {
        try {
          const notes = await listAllNotes(kv);
          notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          return {
            resources: notes.map((note) => ({
              uri: noteUri(note.id),
              name: note.title,
              title: note.title,
              description: describeNote(note),
              mimeType: "text/plain",
              annotations: { lastModified: note.createdAt },
            })),
          };
        } catch (error) {
          throw storeFailure("resources/list", error);
        }
      },
    }),
    {
      title: "Note",
      description:
        "One saved note, by its ID. The content is the note's text; its title, tags and creation time are in " +
        "the resource list.",
      mimeType: "text/plain",
    },
    // resources/read. A URI is an address, not a permission: check the ID
    // before using it, and answer a bad ID and a missing note the same way.
    async (uri, { id }) => {
      const parsed = noteIdSchema.safeParse(id);
      if (!parsed.success) {
        throw new ResourceNotFoundError(uri.href);
      }
      let note;
      try {
        note = await getNote(kv, parsed.data);
      } catch (error) {
        throw storeFailure("resources/read", error);
      }
      if (note === null) {
        // The spec forbids an empty contents list here: a missing resource is
        // an error (-32602), never "a resource with no content".
        throw new ResourceNotFoundError(uri.href);
      }
      return { contents: [{ uri: uri.href, mimeType: "text/plain", text: note.body }] };
    },
  );
}
