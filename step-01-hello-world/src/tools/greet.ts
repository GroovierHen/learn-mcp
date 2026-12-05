import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const inputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe('The name of the person to greet, for example "Ayesha".'),
});

const outputSchema = z.object({
  greeting: z.string().describe("The greeting, ready to show to the user."),
});

export function registerGreet(server: McpServer): void {
  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Greet a person by name. Returns a short, friendly greeting for that name. " +
        "It does not know the time or look anything up; for the current time, use get_time.",
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ name }) => {
      const output = { greeting: `Hello, ${name}! Nice to meet you.` };
      return {
        content: [{ type: "text", text: output.greeting }],
        structuredContent: output,
      };
    },
  );
}
