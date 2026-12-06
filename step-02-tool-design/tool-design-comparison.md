# Bad tool vs good tool: `get` vs `get_note`

Both tools read one note from Workers KV. The code that does the reading is almost the same. What differs is everything the model and the host see before and after the call.

- Bad: [`src/tools/bad-get-note.ts`](src/tools/bad-get-note.ts) (not registered on the server)
- Good: [`src/tools/get-note.ts`](src/tools/get-note.ts)

## Side by side

| | Bad: `get` | Good: `get_note` |
| --- | --- | --- |
| Name | `get`: could mean any record, file or web page | `get_note`: the verb and the thing users ask about |
| Title | none | "Get a note" |
| Description | none | "Get one note's full text by its ID: title, text and creation time. Use it when the user wants to read or quote a note. If you don't have the note's ID, find it with list_notes first." |
| Input | `q: string`: any length, any format, no hint what it is | `id`: must be a UUID, described as "The note's ID, as returned by list_notes or create_note" |
| Annotations | none, so hosts assume it may write and destroy | `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false` |
| Output | the raw stored JSON string | `structuredContent` matching an `outputSchema`, plus a short text version |
| Note not found | the text `null`, which looks like a success | `isError: true` with "No note has the ID … Use list_notes to find valid IDs." |
| Bad input | accepted, then looks up a key that can't exist | rejected before the handler runs: "Must be a note ID from list_notes or create_note, such as 0b6f3c2e-…" |

## Why the good version gets called correctly more often

1. **It gets found.** Some clients, claude.ai among them, don't show the model every tool. They search the connector's tools for words from the user's request and show only the matches. "Show me my note about Hamid Traders" shares the word *note* with `get_note` and its description. With `get`, there is nothing to match, so the model may never see the tool.
2. **It gets picked at the right moment.** The description says what the tool returns, when to use it and what to do first ("find it with list_notes"). With no description, the model has only the name `get` to go on, so it may call it for things it can't do, or skip it when it's the right tool.
3. **It gets the right argument.** A parameter called `q` invites a guess, and the likeliest guess is the note's title. `get` then looks up `note:Hamid Traders`, finds nothing, and returns `null`. With `get_note`, the schema says the input is an ID from `list_notes` or `create_note`. If the model still passes a title, it gets an error that says where a valid ID comes from, so its next call is `list_notes`.
4. **Hosts let it run.** Without annotations, a host has to assume the tool may change or delete data. ChatGPT treats any tool without `readOnlyHint` as a write action and asks the user to confirm it, and Claude only lets tools marked read-only run without asking each time. `get_note` is marked read-only, so both can run it straight away. A tool that asks permission for every read gets denied or avoided.
5. **The model can tell success from failure.** `null` with no `isError` reads as "the note is empty" or "it worked", so the model may tell the user something false. `get_note` returns a clear error with a next step, and on success a typed result the model and any code can rely on.

## How to check it yourself

- In prompt 7, ask Claude and ChatGPT for a note in your own words (for example "what did I write about the late order?") and watch which tool they pick and with what arguments.
- To see the bad version live, register it for a local run only: add `registerBadGetNote(server, notes);` in `src/server.ts`, run `npm run dev`, and compare the two tools in the MCP Inspector. Remove the line again before you deploy.

## References

- [17.2 How does the model pick the right tool?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/a-tool-is-its-description/)
- This step's README, "Key concepts": names are search keys
- [Claude connector review criteria](https://claude.com/docs/connectors/building/review-criteria): `readOnlyHint` and `destructiveHint` decide automatic permissions in Claude
- [ChatGPT developer mode](https://developers.openai.com/api/docs/guides/developer-mode): tools without `readOnlyHint` are treated as write actions
