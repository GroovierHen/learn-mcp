# Step 01: Hello World MCP server

**Live MCP URL:** https://learn-mcp-step-01.groovierhen.workers.dev/mcp

## What I built

A remote MCP server on Cloudflare Workers (Worker name `learn-mcp-step-01`). It speaks Streamable HTTP at `/mcp` and has no auth yet. It has two read-only tools:

- `greet`: takes a required `name` (1 to 100 characters) and returns a friendly greeting.
- `get_time`: takes an optional IANA `timezone` (such as `Asia/Karachi`) and returns the current time there plus the same moment in UTC. With no timezone it uses UTC and sets `defaulted: true`. An invalid name returns a recoverable error (`isError`) with examples of valid names.

Both tools return a short text reply plus `structuredContent` that matches an `outputSchema`.

## Choices I made

- **Stateless handler.** `/mcp` is served by Cloudflare's `createMcpHandler` from `agents` (0.34.1) with MCP SDK v2, `@modelcontextprotocol/server` 2.4.0, the exact version `agents` lists as its peer dependency. I didn't use the deprecated `McpAgent` class.
- **One handler, a new server per request.** The handler is created once at module level and holds no request data. For every request it calls `createServer()` (in `src/server.ts`), which builds a new `McpServer` and registers the tools. Nothing about a request is kept in module scope.
- **Older clients still work.** The handler's default `legacy: "stateless"` lane answers clients that still send `initialize`. The MCP Inspector connected that way.
- **Timezone comes from the model.** The server doesn't try to detect it: `request.cf.timezone` would give the location of Anthropic's or OpenAI's servers, not the user's. The model passes the user's timezone when it knows it, otherwise the tool uses UTC.
- **TypeScript only checks types.** TypeScript 7 runs with `noEmit`, and Wrangler bundles the code. `compatibility_date` is `2026-12-04` with no `nodejs_compat` flag, because Node.js compatibility is on by default for dates from 2026-08-04.

## Files

- `src/index.ts`: Worker entry point; builds the handler once and passes every request to it.
- `src/server.ts`: `createServer()`, the per-request factory.
- `src/tools/greet.ts`, `src/tools/get-time.ts`: one file per tool, with its schemas, description and annotations.
- `test/stateless.test.ts`: the concurrency test.
- `wrangler.jsonc`, `tsconfig.json`, `vitest.config.ts`, `package.json`: configuration.

## Run it locally

```bash
cd step-01-hello-world
npm install
npm run dev        # serves http://localhost:8787/mcp
```

In a second terminal, open the MCP Inspector against it:

```bash
npx @modelcontextprotocol/inspector@2.17.0 --server-url http://localhost:8787/mcp --transport http
```

## Test it

```bash
npm run typecheck  # wrangler types && tsc
npm test           # vitest run
```

The test runs inside the Workers runtime with `@cloudflare/vitest-plugin`. It sends 20 concurrent `tools/call` requests to `greet`, each with a different name, and checks that every reply carries its own name and request ID. It becomes a stronger guard once tools wait on I/O: in a trial run, a shared module-level `McpServer` passed while `greet` was instant, but failed with HTTP 500 once the tool waited 50 ms.

## Deploy it

```bash
npx wrangler login   # once, in the browser
npm run deploy       # prints https://learn-mcp-step-01.groovierhen.workers.dev
```

The MCP URL is the printed URL plus `/mcp`. The bare URL returns 404 on purpose.

## Connect it

- **Claude:** Customize → Connectors → + Add → Add custom connector, paste the `/mcp` URL, sign-in method "No sign-in". Turn it on in a chat from + → Connectors. Screenshot: `claude.png`.
- **ChatGPT (web):** turn on Developer mode (Settings → Security and login), then Plugins → + → Add custom MCP server, paste the `/mcp` URL, "No authentication", create and install the plugin, then pick it with `@` in a chat. Screenshot: `chatgpt.png`.

## Practice questions

Practice: 1 B, 2 D, 3 A, 4 A, 5 A, 6 (blank), 7 B, 8 C, 9 B, 10 C (score 7/10; missed 4, 6 and 8)

## Reflection

- What I learned: I learned about the ModelContextProtocol. and building it
- What was hard and how I got past it: At first the ChatGPT didn't show the tool being called, and the new workers.dev address took a minute to start working.
- What I will learn next on my own: I will learn more about the MCP and more about the cloudflare workers. and how to deploy some more stuff on them.
