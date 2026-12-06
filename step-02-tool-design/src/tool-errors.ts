import type { CallToolResult } from "@modelcontextprotocol/server";

// Tool errors are returned, never thrown: the call still completes, and the
// model reads the message and can try something else.

export function toolError(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

// For an ID that has no note. KV is eventually consistent, so a note created
// moments ago at another location may not be visible here yet.
export function noteNotFound(id: string, consequence?: string): CallToolResult {
  const what = consequence === undefined ? "" : `, so ${consequence}`;
  return toolError(
    `No note has the ID ${id}${what}. It may have been deleted. If it was created in the last minute, ` +
      "try again shortly, because a new note can take up to a minute to appear everywhere. " +
      "Use list_notes to find valid IDs.",
  );
}

export const STORE_FAILURE_MESSAGE =
  "The notes store couldn't complete this request. Try again in a moment; if it keeps failing, " +
  "tell the user the notes are unavailable right now.";

// For anything unexpected from KV (an outage, a damaged record). The real error
// goes to the Worker's logs (see it with `wrangler tail`); the model gets a
// fixed message with no internal details.
export function storeFailure(tool: string, error: unknown): CallToolResult {
  console.error(`${tool}: notes store failure`, error);
  return toolError(STORE_FAILURE_MESSAGE);
}
