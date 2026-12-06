# Step 03: Resources and prompts

**Live MCP URL:** https://learn-mcp-step-03.groovierhen.workers.dev/mcp

## What I built

The step 2 notes server, now reachable three ways:

- **Tools** (the model picks): `list_notes` (now with a `tag` filter), `get_note`, `create_note` (now with up to 5 optional tags), `delete_note`.
- **Resources** (the app or user picks): every note at `note://{id}`, listed by `resources/list` and read with `resources/read`, which returns the note's text.
- **Prompt** (the user picks): `summarize_notes`, with an optional `tag`.

## The list-changed notification

When a note is created or deleted, the server calls `notify.resourcesChanged()`, which sends `notifications/resources/list_changed` to every open `subscriptions/listen` stream on the same handler.

It only reaches those streams because the handler's event bus lives in the memory of one copy (isolate) of the Worker. A client hears it only if it opened a listen stream and is holding it open on that same copy. Cloudflare runs many copies of the Worker in many places, and a stream on another copy never sees the event.

That is fine for this step. The notification is only a hint to refresh: a client that misses it still gets the current list the next time it calls `resources/list`, because the list is never cached (`ttlMs: 0`). Locally, `npm run dev` runs one copy, so the notification always arrives. I watched it with two curl commands: one holding a `subscriptions/listen` stream open, one calling `create_note`. A bus shared by every copy would need something like a Durable Object (step 11).

## Why MCP prompts are rarely used today

- Only a person can start a prompt. The model never chooses one, so the know-how in it does nothing unless the user remembers it exists.
- Each client decides whether and where to show prompts, so the same prompt can be easy to find in one app and missing in another.
- A prompt is a fixed template with string-only arguments. All of it lands in the chat when picked, and it can't change what it says to fit the situation.

## A prompt compared with a skill over MCP (step 10)

| | MCP prompt | Skill over MCP |
|---|---|---|
| **Who picks it** | The user, from the client's prompt menu | The model, from the skill's name and description, or the user. The host may ask the user to approve it first. |
| **When it loads** | All of it, the moment the user picks it | In stages: only the name and description up front, `SKILL.md` when the skill is used, supporting files only when they're needed |
| **Across clients** | Depends on each client's prompt menu | Doesn't depend on a menu: any host that supports the extension offers it to the model the same way. It is versioned next to the tools it describes, and the host checks each file against its digest. |

Skills over MCP is still a beta extension (Claude's public beta started on 24 November 2026; ChatGPT's support is partial), so check the client support matrix before relying on it.

## Tool, resource or prompt?

| Feature | Primitive | Why |
|---|---|---|
| `create_note` | Tool | It changes data. Only tools can have side effects: a resource is read-only, and a prompt only builds a message. |
| `delete_note` | Tool | It changes data and can't be undone, so it's marked `destructiveHint: true` and hosts ask the user before it runs. |
| `list_notes` | Tool | The model needs to find notes and their IDs on its own, with inputs it chooses (`tag`, `limit`, `cursor`). The host calls `resources/list`; the model can't call it. |
| `get_note` | Tool | The model decides when it needs a note's text, for example halfway through a summary. |
| `note://{id}` | Resource (template) | A note is read-only data with a stable address. The user, or the host app, chooses to attach it, instead of waiting for the model to fetch it. |
| `summarize_notes` | Prompt | It's a task the user starts on purpose, with one argument they fill in. The prompt does nothing itself; the model does the work with the tools. |
| List-changed notification | None of the three | It's a protocol message telling clients that the resource list changed, so they can fetch it again. |

**Why the overlap stays.** `list_notes`/`get_note` and the note resources reach the same data. I'm keeping both because they serve different deciders: the model picks tools, and the user or host picks resources. Clients also differ in how they show resources. Notes offered only as resources would be unreachable in a client that doesn't show them, and notes offered only as tools would give the user no way to attach one on purpose.

**What I'd move or change**

1. **Move `summarize_notes` to a skill in step 10.** As a prompt, it only runs if the user finds it in the client's menu. As a skill, the model can load it when someone asks "summarize this week's notes" in plain words. I'm keeping the prompt for now because this step asks for one.
2. **Link tool results to resources.** `create_note` and `get_note` could return a `resource_link` to `note://<id>`. A client could then show the note as something the user can open or attach. It's a small change that ties the two routes together.
3. **Autocomplete the prompt's `tag`.** The server could answer `completion/complete` with the tags that exist, so the user picks a real tag instead of guessing one.
4. **Don't move anything else.** `create_note` and `delete_note` must stay tools. Making `get_note` resource-only would hide note text from the model in clients that don't show resources.

**Known limits**

- **`resources/list` returns every note in one reply,** because the SDK doesn't page it. That's fine for a notes store, but not for thousands of records.
- **KV is eventually consistent.** A client can receive `list_changed` and call `resources/list` before a new note has reached KV at its location (it can take up to a minute). The note shows up on the next list.

## Practice questions

Practice: 1 B, 2 C, 3 B, 4 C, 5 D, 6 A, 7 B, 8 C, 9 C, 10 C

Marked: 6/10. Missed 1 (answer D), 2 (A), 9 (D) and 10 (B).

## Reflection

- **What I learned:** Tools are controlled by the model, resources by the app and prompts by the user. The app decides whether to show resources, so I keep `get_note` as a tool, because some apps might not show the resource option.
- **What was hard:** When I tested resources in Claude, hovering over the connector showed nothing. I tested the same server in the MCP Inspector and the resources and the prompt showed there, and the tools worked in Claude, so my server was fine and the gap was in Claude's app.
- **What I'll learn next:** Next week I'll test HTML served as an MCP resource by building a small HTML page that shows the weather.
