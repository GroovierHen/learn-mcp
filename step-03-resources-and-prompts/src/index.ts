import { createNotesHandler } from "./handler";

// Built once, when this copy of the Worker starts, and shared by every request
// it serves (see handler.ts).
const mcpHandler = createNotesHandler();

export default {
  fetch(request, env, ctx) {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
