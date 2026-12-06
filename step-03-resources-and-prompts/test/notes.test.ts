import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callTool, createNote, errorText, type NoteSummary } from "./mcp-client";

describe("notes live in KV, not in the Worker's memory", () => {
  it("reads back 20 notes created at the same time, each in a later request", async () => {
    const titles = Array.from({ length: 20 }, (_, i) => `Concurrent note ${i + 1}`);
    const created = await Promise.all(titles.map((title) => createNote(title, `Body of ${title}`)));

    // Every get_note call is a new request with a new server, so the only place
    // the notes can come from is KV.
    const replies = await Promise.all(created.map((note) => callTool("get_note", { id: note.id })));
    replies.forEach((reply, i) => {
      expect(reply.result?.isError).not.toBe(true);
      expect(reply.result?.structuredContent).toMatchObject({
        id: created[i]?.id,
        title: titles[i],
        body: `Body of ${titles[i]}`,
      });
    });
  });
});

describe("list_notes", () => {
  it("pages through every note without repeats", async () => {
    const created = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => createNote(`Paging note ${n}`, "Used by the paging test.")),
    );

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const reply = await callTool("list_notes", cursor === undefined ? { limit: 2 } : { limit: 2, cursor });
      expect(reply.result?.isError).not.toBe(true);
      const page = reply.result?.structuredContent as { notes: NoteSummary[]; nextCursor: string | null };
      expect(page.notes.length).toBeLessThanOrEqual(2);
      seen.push(...page.notes.map((note) => note.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(new Set(seen).size).toBe(seen.length);
    for (const note of created) {
      expect(seen).toContain(note.id);
    }
  });
});

describe("delete_note", () => {
  it("deletes a note, then reports it missing with a way to recover", async () => {
    const note = await createNote("Delete me", "This note is deleted by the test.");

    const deleted = await callTool("delete_note", { id: note.id });
    expect(deleted.result?.isError).not.toBe(true);
    expect(deleted.result?.structuredContent).toMatchObject({ deleted: { id: note.id, title: "Delete me" } });

    const read = await callTool("get_note", { id: note.id });
    expect(read.result?.isError).toBe(true);
    expect(read.result?.content[0]?.text).toContain("list_notes");

    const again = await callTool("delete_note", { id: note.id });
    expect(again.result?.isError).toBe(true);
  });
});

describe("invalid input", () => {
  it("says how to fix an empty or over-long title", async () => {
    const empty = errorText(await callTool("create_note", { title: "   ", body: "Some text" }));
    expect(empty).toContain("title can't be empty");

    const long = errorText(await callTool("create_note", { title: "a".repeat(101), body: "Some text" }));
    expect(long).toContain("at most 100 characters");
  });

  it("says where a valid note ID comes from", async () => {
    for (const tool of ["get_note", "delete_note"]) {
      expect(errorText(await callTool(tool, { id: "note-1" }))).toContain("list_notes");
    }
  });

  it("gives the allowed range for limit", async () => {
    expect(errorText(await callTool("list_notes", { limit: 500 }))).toContain("from 1 to 50");
  });
});

describe("store failures", () => {
  it("hides a damaged note behind a clear message", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    await env.NOTES.put(`note:${id}`, "{not json");
    try {
      const text = errorText(await callTool("get_note", { id }));
      expect(text).toContain("notes store couldn't complete");
      expect(text).not.toContain("JSON");
    } finally {
      await env.NOTES.delete(`note:${id}`);
    }
  });

  it("doesn't blame the cursor when listing fails for another reason", async () => {
    const key = "note:22222222-2222-4222-8222-222222222222";
    await env.NOTES.put(key, "{}", { metadata: { broken: true } });
    try {
      const text = errorText(await callTool("list_notes", {}));
      expect(text).toContain("notes store couldn't complete");
      expect(text).not.toContain("cursor");
    } finally {
      await env.NOTES.delete(key);
    }
  });
});

describe("tags", () => {
  it("saves tags lowercase, once each, and shows them in get_note", async () => {
    const note = await createNote("Tagged note", "Has tags.", ["Follow-Up", "hamid-traders", "follow-up"]);
    expect(note.tags).toEqual(["follow-up", "hamid-traders"]);

    const read = await callTool("get_note", { id: note.id });
    expect(read.result?.structuredContent).toMatchObject({ tags: ["follow-up", "hamid-traders"] });
    expect(read.result?.content[0]?.text).toContain("Tags: follow-up, hamid-traders");
  });

  it("saves a note with no tags as an empty list", async () => {
    const note = await createNote("Untagged note", "No tags.");
    expect(note.tags).toEqual([]);
  });

  it("says how to fix a bad tag or too many tags", async () => {
    const bad = errorText(await callTool("create_note", { title: "T", body: "B", tags: ["not ok!"] }));
    expect(bad).toContain("lowercase letters, digits and hyphens");

    const many = errorText(
      await callTool("create_note", { title: "T", body: "B", tags: ["a", "b", "c", "d", "e", "f"] }),
    );
    expect(many).toContain("at most 5 tags");
  });

  it("list_notes with a tag returns only notes with that tag, across every page", async () => {
    const tag = `t-${crypto.randomUUID().slice(0, 8)}`;
    const tagged = await Promise.all([1, 2, 3].map((n) => createNote(`Tagged ${n}`, "Has the tag.", [tag])));
    const untagged = await createNote("Not tagged", "Lacks the tag.", ["other"]);

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const args: Record<string, unknown> = { limit: 2, tag: tag.toUpperCase() };
      if (cursor !== undefined) {
        args.cursor = cursor;
      }
      const reply = await callTool("list_notes", args);
      expect(reply.result?.isError).not.toBe(true);
      const page = reply.result?.structuredContent as { notes: NoteSummary[]; nextCursor: string | null };
      for (const note of page.notes) {
        expect(note.tags).toContain(tag);
      }
      seen.push(...page.notes.map((note) => note.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(seen.sort()).toEqual(tagged.map((note) => note.id).sort());
    expect(seen).not.toContain(untagged.id);
  });
});
