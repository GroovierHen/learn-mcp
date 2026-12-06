import { describe, expect, it, vi } from "vitest";
import { createNotesHandler } from "../src/handler";
import { callTool, createNote, rpc, type Send } from "./mcp-client";

interface ResourceEntry {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  annotations?: { lastModified?: string };
}

interface ReadResult {
  contents: { uri: string; mimeType?: string; text?: string }[];
}

async function listResources(): Promise<ResourceEntry[]> {
  const reply = await rpc<{ resources: ResourceEntry[] }>("resources/list");
  expect(reply.error).toBeUndefined();
  return reply.result?.resources ?? [];
}

function readResource(uri: string) {
  return rpc<ReadResult>("resources/read", { uri });
}

describe("note resources", () => {
  it("offers the note://{id} template", async () => {
    const reply = await rpc<{ resourceTemplates: { name: string; uriTemplate: string; mimeType?: string }[] }>(
      "resources/templates/list",
    );
    expect(reply.error).toBeUndefined();
    expect(reply.result?.resourceTemplates).toContainEqual(
      expect.objectContaining({ name: "note", uriTemplate: "note://{id}", mimeType: "text/plain" }),
    );
  });

  it("lists a new note and reads back its text", async () => {
    const note = await createNote("Resource note", "The text a client reads.", ["acme"]);

    const entry = (await listResources()).find((resource) => resource.uri === `note://${note.id}`);
    expect(entry).toMatchObject({
      name: "Resource note",
      title: "Resource note",
      mimeType: "text/plain",
      annotations: { lastModified: note.createdAt },
    });
    expect(entry?.description).toContain("acme");

    const read = await readResource(`note://${note.id}`);
    expect(read.error).toBeUndefined();
    expect(read.result?.contents).toEqual([
      { uri: `note://${note.id}`, mimeType: "text/plain", text: "The text a client reads." },
    ]);
  });

  it("answers a missing note and a malformed ID with the same error, never empty contents", async () => {
    for (const uri of ["note://33333333-3333-4333-8333-333333333333", "note://not-a-note-id"]) {
      const read = await readResource(uri);
      expect(read.result).toBeUndefined();
      expect(read.error?.code).toBe(-32602);
    }
  });

  it("drops a deleted note from the list and from reads", async () => {
    const note = await createNote("Short-lived", "Deleted by the test.");
    expect((await callTool("delete_note", { id: note.id })).result?.isError).not.toBe(true);

    expect((await listResources()).map((resource) => resource.uri)).not.toContain(`note://${note.id}`);
    expect((await readResource(`note://${note.id}`)).error?.code).toBe(-32602);
  });
});

describe("list-changed notifications", () => {
  // Checks the wiring with a spy on the handler's notifier. Holding a real
  // subscriptions/listen stream open doesn't work in this test runtime: every
  // request here comes from one test context, and workerd won't let one
  // request read a stream another request writes. Real clients send separate
  // requests, so watch the stream end to end with curl against npm run dev.
  it("are published when a note is created or deleted, and not when nothing changed", async () => {
    const handler = createNotesHandler();
    const published = vi.spyOn(handler.notify, "resourcesChanged");
    const send: Send = (request) => handler.fetch(request);

    const note = await createNote("Watched note", "Creating me changes the list.", undefined, send);
    expect(published).toHaveBeenCalledTimes(1);

    await callTool("get_note", { id: note.id }, send);
    expect(published).toHaveBeenCalledTimes(1);

    expect((await callTool("delete_note", { id: note.id }, send)).result?.isError).not.toBe(true);
    expect(published).toHaveBeenCalledTimes(2);

    // Deleting it again changes nothing, so no notification is sent.
    expect((await callTool("delete_note", { id: note.id }, send)).result?.isError).toBe(true);
    expect(published).toHaveBeenCalledTimes(2);
  });
});
