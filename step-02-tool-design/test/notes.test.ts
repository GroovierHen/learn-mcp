import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const PROTOCOL_VERSION = "2026-07-28";

interface NoteSummary {
  id: string;
  title: string;
  createdAt: string;
}

interface ToolReply {
  jsonrpc: "2.0";
  id: number;
  result?: {
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
}

// Reads a JSON-RPC message from either a JSON body or a server-sent-events stream.
async function readMessage(response: Response): Promise<ToolReply> {
  const body = await response.text();
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    return JSON.parse(body) as ToolReply;
  }
  const data = body
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim());
  return JSON.parse(data[data.length - 1] ?? "") as ToolReply;
}

let nextRequestId = 1;

// Sends one tools/call request, the way an MCP client would. Each call is a
// separate HTTP request, so the Worker builds a brand-new server for it.
async function callTool(name: string, args: Record<string, unknown>): Promise<ToolReply> {
  const id = nextRequestId++;
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers: {
      // Real clients always send Host. The handler checks it on localhost to
      // block DNS-rebinding attacks, and the test runtime doesn't add it for us.
      host: "localhost",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL_VERSION,
      "Mcp-Method": "tools/call",
      "Mcp-Name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  expect(response.status).toBe(200);
  const reply = await readMessage(response);
  expect(reply.id).toBe(id);
  return reply;
}

async function createNote(title: string, body: string): Promise<NoteSummary> {
  const reply = await callTool("create_note", { title, body });
  expect(reply.error).toBeUndefined();
  expect(reply.result?.isError).not.toBe(true);
  return reply.result?.structuredContent as unknown as NoteSummary;
}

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

// The text of a reply that must be a tool error (isError), not a JSON-RPC error.
function errorText(reply: ToolReply): string {
  expect(reply.error).toBeUndefined();
  expect(reply.result?.isError).toBe(true);
  return reply.result?.content[0]?.text ?? "";
}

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
