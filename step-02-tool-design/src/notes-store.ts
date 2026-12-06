import { z } from "zod";

// The only file that knows how notes are laid out in Workers KV. The tools call
// these functions and never touch KV keys themselves.

// Every tool that takes a note ID uses this schema, so a bad ID gets the same
// message everywhere, one that says where a valid ID comes from.
export const noteIdSchema = z.uuid({
  error: "Must be a note ID from list_notes or create_note, such as 0b6f3c2e-8f1a-4c7d-9e2b-5a4d3c2b1a09.",
});

// A note as it is saved in KV.
export const noteSchema = z.object({
  id: noteIdSchema.describe("The note's ID."),
  title: z.string().describe("The note's title."),
  body: z.string().describe("The note's text."),
  createdAt: z.iso.datetime().describe("When the note was created, as an ISO 8601 timestamp in UTC."),
});
export type Note = z.infer<typeof noteSchema>;

// The short form of a note. It is also saved as each key's KV metadata, so
// list_notes can show titles without reading every note (metadata is capped
// at 1,024 bytes, which a 100-character title fits in easily).
export const noteSummarySchema = noteSchema.pick({ id: true, title: true, createdAt: true });
export type NoteSummary = z.infer<typeof noteSummarySchema>;

export interface NotesPage {
  notes: NoteSummary[];
  nextCursor: string | null;
}

// Thrown when KV refuses a list cursor, so list_notes can tell the model to
// start again instead of reporting a store failure.
export class InvalidCursorError extends Error {
  constructor() {
    super("KV rejected the list cursor");
    this.name = "InvalidCursorError";
  }
}

const KEY_PREFIX = "note:";

function keyFor(id: string): string {
  return `${KEY_PREFIX}${id}`;
}

function summaryOf(note: Note): NoteSummary {
  return { id: note.id, title: note.title, createdAt: note.createdAt };
}

export async function createNote(
  kv: KVNamespace,
  input: { title: string; body: string },
): Promise<Note> {
  const note: Note = {
    id: crypto.randomUUID(),
    title: input.title,
    body: input.body,
    createdAt: new Date().toISOString(),
  };
  await kv.put(keyFor(note.id), JSON.stringify(note), { metadata: summaryOf(note) });
  return note;
}

// Returns null when there is no note with this ID.
export async function getNote(kv: KVNamespace, id: string): Promise<Note | null> {
  const stored: unknown = await kv.get(keyFor(id), "json");
  if (stored === null) {
    return null;
  }
  // KV gives back whatever was stored, so check the shape before trusting it.
  return noteSchema.parse(stored);
}

// One page of notes, in key order (KV lists keys alphabetically, and IDs are
// random, so this is not date order).
export async function listNotes(
  kv: KVNamespace,
  options: { limit: number; cursor?: string },
): Promise<NotesPage> {
  const page = await kv
    .list({ prefix: KEY_PREFIX, limit: options.limit, cursor: options.cursor })
    .catch((error: unknown) => {
      // With a cursor, the likeliest cause is a cursor KV didn't issue. Without
      // one, it's a store problem, so pass the error on unchanged.
      if (options.cursor !== undefined) {
        throw new InvalidCursorError();
      }
      throw error;
    });
  return {
    notes: page.keys.map((key) => noteSummarySchema.parse(key.metadata)),
    nextCursor: page.list_complete ? null : page.cursor,
  };
}

// Returns the deleted note's summary, or null when there was no such note.
// KV's delete doesn't say whether the key existed, so we read it first.
export async function deleteNote(kv: KVNamespace, id: string): Promise<NoteSummary | null> {
  const note = await getNote(kv, id);
  if (note === null) {
    return null;
  }
  await kv.delete(keyFor(id));
  return summaryOf(note);
}
