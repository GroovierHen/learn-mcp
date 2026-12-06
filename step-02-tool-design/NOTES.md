# Step 02: Tool design

**Live MCP URL:** https://learn-mcp-step-02.groovierhen.workers.dev/mcp

## What I built

The step 1 server turned into a small notes server for Stockroom (Worker name `learn-mcp-step-02`). The demo tools are gone, and there are four notes tools instead, stored in Workers KV:

- `list_notes` (read-only): one page of notes, with each note's ID, title and creation time but not its text. `limit` is 1 to 50 (default 20), and `nextCursor` gets the next page.
- `get_note` (read-only): one note's full title, text and creation time, by ID.
- `create_note`: saves a new note (title 1 to 100 characters, text 1 to 4,000) and returns its ID.
- `delete_note` (destructive): permanently deletes one note by ID.

Every tool has a title, a description that says when to use it (and which tool to use first when you don't have an ID), annotations, an `outputSchema`, and returns `structuredContent` plus a short text summary.

## Choices I made

- **Notes live in KV, never in memory.** Cloudflare runs many copies of the Worker, and each request already gets a new `McpServer`, so anything kept in memory would vanish between calls. The notes are in the KV namespace `learn-mcp-step-02-notes`, bound as `NOTES`, its own namespace so step 1 is untouched.
- **One file knows the KV layout.** `src/notes-store.ts` stores each note under `note:<uuid>`, with its title and creation time also in the key's metadata, so `list_notes` reads titles without opening every note.
- **IDs are UUIDs, and the schema checks them.** A title passed as an ID is rejected before the handler runs, with a message saying where a valid ID comes from.
- **No edit tool.** `create_note` says it can't change an existing note. Claude worked around this in testing by creating a new note and deleting the old one.
- **No enum.** Nothing in a plain note is a fixed set of choices, so the schemas use required fields, length limits and the UUID format instead.
- **Annotations match what each tool does.** The read tools are `readOnlyHint: true`. `create_note` writes but isn't destructive (`destructiveHint: false`, set on purpose because it defaults to true). `delete_note` is `destructiveHint: true` and `idempotentHint: true`.
- **Errors are returned, never thrown.** Unknown IDs, bad input and a rejected cursor come back as `isError` with a next step ("Use list_notes to find valid IDs"). A not-found message also says a new note can take up to a minute to appear everywhere, because KV is eventually consistent. Anything unexpected from KV is logged for me (`wrangler tail`) and the model gets a fixed message with no internal details.
- **A bad tool for comparison.** `src/tools/bad-get-note.ts` is a deliberately badly designed `get` tool (vague name, loose `q` input, no description or annotations, returns `"null"`). It is not registered. [`tool-design-comparison.md`](tool-design-comparison.md) explains why `get_note` gets called correctly more often.

## Files

- `src/index.ts`: Worker entry point; builds the handler once and passes every request to it.
- `src/server.ts`: `createServer()`, the per-request factory; registers the four tools with `env.NOTES`.
- `src/notes-store.ts`: the KV layout, the note schemas and the read/write functions.
- `src/tool-errors.ts`: shared error results (`toolError`, `noteNotFound`, `storeFailure`).
- `src/tools/list-notes.ts`, `get-note.ts`, `create-note.ts`, `delete-note.ts`: one file per tool.
- `src/tools/bad-get-note.ts`: the bad example (not registered).
- `test/notes.test.ts`: the tests.
- `tool-design-comparison.md`: the bad vs good comparison.
- `wrangler.jsonc`, `tsconfig.json`, `vitest.config.ts`, `package.json`: configuration.

## Run it locally

```bash
cd step-02-tool-design
npm install
npm run dev        # serves http://localhost:8787/mcp, with a local copy of KV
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

Eight tests run inside the Workers runtime:

- 20 notes created at the same time, each read back in a separate request. Every request gets a new server, so the notes can only come from KV.
- Paging through `list_notes` two at a time with no repeats.
- Deleting a note, then getting a not-found error that points to `list_notes`.
- Invalid input: an empty or too-long title, an ID that isn't a UUID and a `limit` of 500 each get a message that says how to fix it.
- Store failures: a damaged note and damaged metadata give the store-failure message, with no raw JSON text and no false blame on the cursor.

The two store-failure tests print `notes store failure` logs on purpose.

## Deploy it

```bash
npx wrangler kv namespace create learn-mcp-step-02-notes   # once; local resource for dev
npm run deploy       # prints https://learn-mcp-step-02.groovierhen.workers.dev
```

The MCP URL is the printed URL plus `/mcp`. To see what's stored in the deployed namespace:

```bash
npx wrangler kv key list --binding NOTES --remote
```

## Connect it

- **Claude:** a new custom connector with the step 2 `/mcp` URL, "No sign-in". Screenshot: `claude.png`.
- **ChatGPT (web):** a new developer-mode plugin with the same URL, "No authentication", picked with `@` in a chat. Screenshot: `chatgpt.png`.

The step 1 connectors stay as they are, so step 1 can still be graded.

## Testing tool selection

I used five everyday prompts, without naming any tool: "Jot this down for me…", "What have I got saved so far?", "What did I write about Hamid Traders?", "Can you change that note to say Friday instead?" and "The Hamid Traders note is out of date now, get rid of it."

- **Claude (second run):** "jot this down" called `create_note`; "what have I got saved" called `list_notes` and then `get_note`; "change it to Friday" said there is no edit tool and called `create_note`; "get rid of it" called `delete_note`; and deleting by a given ID called `delete_note` directly. "What did I write" used no tool, because the note was already in the chat.
- **Claude (first run):** Claude saved the note in its own memory and only used my connector when I asked for it by name.
- **ChatGPT:** "jot this down" shows "Saved Hamid Traders' delivery change" with the server-made note ID, and "what have I got saved" shows "Listed saved notes". ChatGPT describes each call in its own words instead of showing the tool name.

Every notes tool was picked from everyday wording at least once, so no names or descriptions needed changing.

Things I noticed:

- Step 2 has one notes store for everyone, so my Claude and ChatGPT test chats saw and changed each other's notes. Notes become per user in step 4.
- A shared Claude chat hides connector inputs and results ("Connector data hidden when shared"), and a shared ChatGPT chat hides the tool calls, so the screenshots come from the live chats.

## Practice questions

Practice: 1 B, 2 B, 3 C, 4 D, 5 D, 6 C, 7 D, 8 A, 9 C, 10 D (score 7/10; missed 2, 5 and 6)

## Reflection

- What I learned: At first Claude saved my notes in its own memory and only used my connector when I asked for it specifically. In the same chat, it answered about a note it had just saved from the chat instead of calling the connector, but it used the connector for notes it didn't have in the chat. Next time I will make the tool clearly for business and give the server an appropriate name, so Claude knows what it is for.
- What was hard and how I got past it: Claude was not picking my tool and was saving the notes in its memory. I noticed because I couldn't find any tool call in the chat and the reply said it was saved in memory. I got past it by telling Claude specifically to use my connector, and I now know that a clearer, business-specific description and server name make my tool easier to find, though the model still decides.
- What I will learn next on my own: I will learn more about how Claude chooses a tool over its memory, by reading the Agent Factory book this week.
