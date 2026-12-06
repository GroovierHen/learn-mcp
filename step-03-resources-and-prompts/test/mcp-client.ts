import { exports } from "cloudflare:workers";
import { expect } from "vitest";

// Sends MCP requests to the Worker the way a client does, one HTTP request per
// call, so each call gets a brand-new server.

export const PROTOCOL_VERSION = "2026-07-28";

export interface RpcReply<Result> {
  jsonrpc: "2.0";
  id: number;
  result?: Result;
  error?: { code: number; message: string; data?: unknown };
}

export interface ToolResult {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export type ToolReply = RpcReply<ToolResult>;

// The methods whose Mcp-Name header must mirror a field of the request body.
const NAME_FIELD: Record<string, string> = { "tools/call": "name", "prompts/get": "name", "resources/read": "uri" };

function mcpHeaders(method: string, params: Record<string, unknown>): Record<string, string> {
  const headers: Record<string, string> = {
    // Real clients always send Host. The handler checks it on localhost to
    // block DNS-rebinding attacks, and the test runtime doesn't add it for us.
    host: "localhost",
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": PROTOCOL_VERSION,
    "Mcp-Method": method,
  };
  const nameField = NAME_FIELD[method];
  if (nameField !== undefined) {
    headers["Mcp-Name"] = String(params[nameField]);
  }
  return headers;
}

function mcpBody(id: number, method: string, params: Record<string, unknown>): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id,
    method,
    params: {
      ...params,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
  });
}

// Reads a JSON-RPC message from either a JSON body or a server-sent-events stream.
async function readMessage<Result>(response: Response): Promise<RpcReply<Result>> {
  const body = await response.text();
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    return JSON.parse(body) as RpcReply<Result>;
  }
  const data = body
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim());
  return JSON.parse(data[data.length - 1] ?? "") as RpcReply<Result>;
}

// How a request reaches a handler. By default it goes to the Worker itself;
// a test can pass its own handler's fetch instead.
export type Send = (request: Request) => Promise<Response>;
const toWorker: Send = (request) => exports.default.fetch(request);

let nextRequestId = 1;

function newRequestId(): number {
  return nextRequestId++;
}

export async function rpc<Result>(
  method: string,
  params: Record<string, unknown> = {},
  send: Send = toWorker,
): Promise<RpcReply<Result>> {
  const id = newRequestId();
  const response = await send(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: mcpHeaders(method, params),
      body: mcpBody(id, method, params),
    }),
  );
  expect(response.status).toBe(200);
  const reply = await readMessage<Result>(response);
  expect(reply.id).toBe(id);
  return reply;
}

export function callTool(name: string, args: Record<string, unknown>, send?: Send): Promise<ToolReply> {
  return rpc<ToolResult>("tools/call", { name, arguments: args }, send);
}

export interface NoteSummary {
  id: string;
  title: string;
  tags: string[];
  createdAt: string;
}

export async function createNote(title: string, body: string, tags?: string[], send?: Send): Promise<NoteSummary> {
  const reply = await callTool("create_note", tags === undefined ? { title, body } : { title, body, tags }, send);
  expect(reply.error).toBeUndefined();
  expect(reply.result?.isError).not.toBe(true);
  return reply.result?.structuredContent as unknown as NoteSummary;
}

// The text of a reply that must be a tool error (isError), not a JSON-RPC error.
export function errorText(reply: ToolReply): string {
  expect(reply.error).toBeUndefined();
  expect(reply.result?.isError).toBe(true);
  return reply.result?.content[0]?.text ?? "";
}
