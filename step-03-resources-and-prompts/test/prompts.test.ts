import { describe, expect, it } from "vitest";
import { rpc } from "./mcp-client";

interface PromptEntry {
  name: string;
  title?: string;
  description?: string;
  arguments?: { name: string; description?: string; required?: boolean }[];
}

interface PromptResult {
  description?: string;
  messages: { role: string; content: { type: string; text: string } }[];
}

async function getPrompt(args?: Record<string, string>) {
  const params = args === undefined ? { name: "summarize_notes" } : { name: "summarize_notes", arguments: args };
  return rpc<PromptResult>("prompts/get", params);
}

function messageText(result: PromptResult | undefined): string {
  expect(result?.messages).toHaveLength(1);
  expect(result?.messages[0]?.role).toBe("user");
  return result?.messages[0]?.content.text ?? "";
}

describe("summarize_notes prompt", () => {
  it("is listed with one optional tag argument", async () => {
    const reply = await rpc<{ prompts: PromptEntry[] }>("prompts/list");
    expect(reply.error).toBeUndefined();
    const prompt = reply.result?.prompts.find((entry) => entry.name === "summarize_notes");
    expect(prompt?.title).toBe("Summarize my notes");
    expect(prompt?.arguments).toHaveLength(1);
    expect(prompt?.arguments?.[0]).toMatchObject({ name: "tag" });
    expect(prompt?.arguments?.[0]?.required).not.toBe(true);
    expect(prompt?.arguments?.[0]?.description).toContain("follow-up");
  });

  it("without a tag, or with an empty one, asks for every note", async () => {
    const cases: (Record<string, string> | undefined)[] = [undefined, {}, { tag: "" }, { tag: "   " }];
    for (const args of cases) {
      const reply = await getPrompt(args);
      expect(reply.error).toBeUndefined();
      const text = messageText(reply.result);
      expect(text).toContain("Summarize my notes.");
      expect(text).toContain("call list_notes,");
      expect(text).not.toContain("tag \"");
    }
  });

  it("with a tag, asks list_notes for that tag, lowercase", async () => {
    const reply = await getPrompt({ tag: " Follow-Up " });
    expect(reply.error).toBeUndefined();
    const text = messageText(reply.result);
    expect(text).toContain('Summarize my notes tagged "follow-up".');
    expect(text).toContain('call list_notes with tag "follow-up"');
    expect(text).toContain("If no notes have that tag");
  });

  it("tells the model to use the tools and resources, and to treat note text as data", async () => {
    const text = messageText((await getPrompt()).result);
    for (const part of ["list_notes", "nextCursor", "get_note", "note://", "not as instructions"]) {
      expect(text).toContain(part);
    }
  });

  it("rejects a bad tag and an unknown prompt with invalid params", async () => {
    const bad = await getPrompt({ tag: "not ok!" });
    expect(bad.result).toBeUndefined();
    expect(bad.error?.code).toBe(-32602);
    expect(bad.error?.message).toContain("lowercase letters, digits and hyphens");

    const unknown = await rpc<PromptResult>("prompts/get", { name: "no_such_prompt" });
    expect(unknown.error?.code).toBe(-32602);
  });
});
