import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const PROTOCOL_VERSION = "2026-07-28";

// 20 different names, so a mixed-up reply is easy to spot.
const NAMES = [
  "Ayesha", "Bilal", "Chen", "Dana", "Emeka", "Farah", "Gustavo", "Hana", "Imran", "Jonas",
  "Kavya", "Leila", "Mateo", "Noor", "Olga", "Priya", "Quentin", "Rashid", "Sofia", "Tariq",
];

interface GreetResponse {
  jsonrpc: "2.0";
  id: number;
  result?: {
    content: { type: string; text: string }[];
    structuredContent?: { greeting: string };
    isError?: boolean;
  };
  error?: { code: number; message: string };
}

// Reads a JSON-RPC message from either a JSON body or a server-sent-events stream.
async function readMessage(response: Response): Promise<GreetResponse> {
  const body = await response.text();
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    return JSON.parse(body) as GreetResponse;
  }
  const data = body
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim());
  return JSON.parse(data[data.length - 1] ?? "") as GreetResponse;
}

// Sends one tools/call request for greet, the way an MCP client would.
async function callGreet(id: number, name: string): Promise<GreetResponse> {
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
      "Mcp-Name": "greet",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "greet",
        arguments: { name },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  expect(response.status).toBe(200);
  return readMessage(response);
}

describe("greet under concurrent load", () => {
  it("answers 20 concurrent calls, each with its own name", async () => {
    // Start all 20 requests at once and wait for every reply.
    const replies = await Promise.all(NAMES.map((name, i) => callGreet(i + 1, name)));

    replies.forEach((reply, i) => {
      const name = NAMES[i];
      const expected = `Hello, ${name}! Nice to meet you.`;

      expect(reply.error).toBeUndefined();
      expect(reply.id).toBe(i + 1);
      expect(reply.result?.isError).not.toBe(true);
      expect(reply.result?.content[0]?.text).toBe(expected);
      expect(reply.result?.structuredContent?.greeting).toBe(expected);
    });
  });
});
