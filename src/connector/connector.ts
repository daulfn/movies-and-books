import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { ABOUT_MY_LIST, CLAUDE_ACTIONS, type ClaudeAction } from "../shared/claude-actions.ts";

/**
 * What the Claude desktop app talks to. It only passes Claude's actions on to
 * the background program, which is the only thing that reads or changes my list
 * (CON-1). Nothing about my list is kept here.
 */
export function createConnector(appUrl: string): McpServer {
  const connector = new McpServer(
    { name: "movies-and-books-ideas", title: "Movies and Books Ideas", version: "1.0.0" },
    { instructions: ABOUT_MY_LIST },
  );
  for (const [name, action] of Object.entries<ClaudeAction>(CLAUDE_ACTIONS)) {
    const { title, description, properties, required, isReading = false, isDeleting = false } = action;
    connector.registerTool(name, {
      title,
      description,
      inputSchema: fromJsonSchema<Record<string, unknown>>({ type: "object", properties, required }),
      annotations: { readOnlyHint: isReading, destructiveHint: isDeleting },
    }, async (request) => {
      const { text, isError } = await passOn(appUrl, name, request);
      return { content: [{ type: "text", text }], isError };
    });
  }
  return connector;
}

async function passOn(appUrl: string, action: string, request: object): Promise<{ text: string; isError: boolean }> {
  let response: Response;
  try {
    response = await fetch(`${appUrl}/api/claude/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const text = await response.text();
    if (response.ok) return { text, isError: false };
    if (response.status === 400) return { text, isError: true };
  } catch {
    return { text: "Couldn’t reach the list: the app isn’t running. The user can start it with: npm run start-app", isError: true };
  }
  const why = response.status === 507 ? "Couldn’t save: the disk is full." : "Couldn’t save: something went wrong.";
  return { text: why, isError: true };
}
