import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const inputSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'The user\'s IANA timezone, such as "Asia/Karachi" or "America/New_York", if known. ' +
        "Leave it out to get the time in UTC.",
    ),
});

const outputSchema = z.object({
  timezone: z.string().describe("The IANA timezone the local time is shown in."),
  utc: z.string().describe("The current moment in UTC, as an ISO 8601 timestamp."),
  local: z.string().describe("The current date and time in that timezone, written for people."),
  defaulted: z.boolean().describe("True when no timezone was given, so UTC was used."),
});

// Returns the timezone's canonical name (for example "asia/karachi" becomes
// "Asia/Karachi"), or undefined if it isn't a timezone the runtime knows.
function resolveTimeZone(timeZone: string): string | undefined {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export function registerGetTime(server: McpServer): void {
  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time. Returns the time in the given IANA timezone, plus the same " +
        "moment in UTC. With no timezone, the time is given in UTC. To greet someone, use greet.",
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ timezone }) => {
      const zone = resolveTimeZone(timezone ?? "UTC");
      if (zone === undefined) {
        // A recoverable error: the model can retry with a valid name or no timezone.
        return {
          isError: true,
          content: [
            {
              type: "text",
              text:
                `"${timezone}" is not a valid IANA timezone. Use a name such as "Asia/Karachi", ` +
                '"Europe/London" or "America/New_York", or leave timezone out to get UTC.',
            },
          ],
        };
      }

      // Read the clock inside the call, so every request gets the time it ran.
      const now = new Date();
      const local = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        dateStyle: "full",
        timeStyle: "long",
      }).format(now);
      const output = {
        timezone: zone,
        utc: now.toISOString(),
        local,
        defaulted: timezone === undefined,
      };
      const text = output.defaulted
        ? `No timezone was given, so this is UTC: ${local}.`
        : `The current time in ${zone} is ${local}.`;

      return {
        content: [{ type: "text", text }],
        structuredContent: output,
      };
    },
  );
}
