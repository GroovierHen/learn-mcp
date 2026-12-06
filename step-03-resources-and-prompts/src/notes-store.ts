import { z } from "zod";

// The only file that knows how notes are laid out in Workers KV. The tools call
// these functions and never touch KV keys themselves.

// Every tool that takes a note ID uses this schema, so a bad ID gets the same
// message everywhere, one that says where a valid ID comes from.
export const noteIdSchema = z.uuid({
  error: "Must be a note ID from list_notes or create_note, such as 0b6f3c2e-8f1a-4c7d-9e2b-5a4d3c2b1a09.",
});

// A tag labels a note so related notes can be found together. Tags are saved
// lowercase, so "Follow-Up" and "follow-up" are the same tag.
export const TAG_ERROR =
  'Each tag must be 1 to 30 characters of lowercase letters, digits and hyphens, such as "follow-up" or "hamid-traders".';
export const tagSchema = z
  .string({ error: TAG_ERROR })
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{1,30}$/, { error: TAG_ERROR });
export const MAX_TAGS = 5;

// A note as it is saved in KV.
export const noteSchema = z.object({
  id: noteIdSchema.describe("The note's ID."),
  title: z.string().describe("The note's title."),
  body: z.string().describe("The note's text."),
  // Defaults to no tags, so a note saved without the field still reads back.
  tags: z.array(tagSchema).max(MAX_TAGS).default([]).describe("The note's tags, lowercase. Empty when it has none."),
  createdAt: z.iso.datetime().describe("When the note was created, as an ISO 8601 timestamp in UTC."),
});
export type Note = z.infer<typeof noteSchema>;

// The short form of a note. It is also saved as each key's KV metadata, so
// list_notes can show titles and filter by tag without reading every note.
// Metadata is capped at 1,024 bytes: a 100-character title (at most 400 bytes
// in UTF-8), five 30-character tags and the ID and date fit with room to spare.
export const noteSummarySchema = noteSchema.pick({ id: true, title: true, tags: true, createdAt: true });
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
  return { id: note.id, title: note.title, tags: note.tags, createdAt: note.createdAt };
}

export async function createNote(
  kv: KVNamespace,
  input: { title: string; body: string; tags?: string[] },
): Promise<Note> {
  const note: Note = {
    id: crypto.randomUUID(),
    title: input.title,
    body: input.body,
    // The same tag given twice is kept once.
    tags: [...new Set(input.tags ?? [])],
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
// random, so this is not date order). With a tag, only that page's notes with
// the tag are returned, so a page can be short, or empty, while more follow.
export async function listNotes(
  kv: KVNamespace,
  options: { limit: number; cursor?: string; tag?: string },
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
  const notes = page.keys.map((key) => noteSummarySchema.parse(key.metadata));
  const { tag } = options;
  return {
    notes: tag === undefined ? notes : notes.filter((note) => note.tags.includes(tag)),
    nextCursor: page.list_complete ? null : page.cursor,
  };
}

// Every note's summary, walking all of KV's pages (up to 1,000 keys each).
// resources/list uses it: the SDK doesn't page that list, so it must hold
// every note in one reply. Fine for a notes server; a large store would need
// a limit or real paging.
export async function listAllNotes(kv: KVNamespace): Promise<NoteSummary[]> {
  const notes: NoteSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix: KEY_PREFIX, cursor });
    notes.push(...page.keys.map((key) => noteSummarySchema.parse(key.metadata)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);
  return notes;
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
