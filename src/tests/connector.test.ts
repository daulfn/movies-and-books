import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildConnector } from "../server/install.ts";
import type { Answer } from "../server/claude.ts";
import { CLAUDE_ACTIONS } from "../shared/claude-actions.ts";
import { EDITABLE_FIELDS } from "../shared/types.ts";
import { readPort } from "../shared/port.ts";
import { app, claudeSees, given, TO_WATCH_READ } from "./harness.tsx";

// The connector as it's installed: one file, in a folder without node_modules,
// started and spoken to just as the Claude desktop app does it.

let connectorFolder: string;
let connector: string;

beforeAll(async () => {
  connectorFolder = mkdtempSync(join(tmpdir(), "movies-and-books-connector-"));
  connector = await buildConnector(connectorFolder);
}, 60_000);

afterAll(() => rmSync(connectorFolder, { recursive: true, force: true }));

/** Each chat can be another connection. */
async function openClaude() {
  const client = new Client({ name: "pretend Claude", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [connector], cwd: "/", stderr: "inherit",
    env: { PATH: "/usr/bin:/bin", MOVIES_AND_BOOKS_PORT: new URL(app.url).port },
  }));
  const use = async (name: string, request: Record<string, unknown> = {}) => {
    const { content, isError } = await client.callTool({ name, arguments: request });
    const [{ text } = { text: "" }] = content as { text: string }[];
    return { text, isError: isError === true, answer: isError ? {} : JSON.parse(text) as Answer };
  };
  return { client, use };
}

// Covers REQ-CHAT-12, CON-1
test("Claude reaches my list through the installed connector", async () => {
  given({ title: "A", type: "Book", recommender: "Anna" });
  const { client, use } = await openClaude();
  expect(client.getInstructions()).toContain("Always read the list again");
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name)).toEqual(Object.keys(CLAUDE_ACTIONS));

  const added = await use("add_item", { title: "Piranesi", type: "Book", recommender: "Anna" });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "Piranesi"]);
  const listed = await use("see_list", { list: TO_WATCH_READ });
  expect(listed.answer.items!.map(({ title }) => title)).toEqual(["A", "Piranesi"]);

  // The number works in another connection too, because the app keeps it, not the connector.
  await client.close();
  const again = await openClaude();
  expect((await again.use("undo", { change: added.answer.change })).answer.tell).toEqual(["Undid: added Piranesi"]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A"]);
  await again.client.close();
}, 30_000);

// Covers REQ-CHAT-12
test("Claude is told when something is wrong with what it sent, or the app isn't running", async () => {
  const { client, use } = await openClaude();
  const id = given({ title: "A", type: "Book" });
  const wrong = await use("edit_item", { id, version: "7", field: "notes", value: "x" });
  expect(wrong).toMatchObject({ isError: true, text: expect.stringContaining("exactly as you last got it") });
  const port = Number(new URL(app.url).port);
  await app.stop();
  const stopped = await use("see_list", { list: TO_WATCH_READ });
  expect(stopped).toMatchObject({ isError: true, text: expect.stringContaining("the app isn’t running") });
  // It works again by itself, once the app does.
  await app.start(port);
  expect((await use("see_list", { list: TO_WATCH_READ })).answer.count).toBe(1);
  await client.close();
}, 30_000);

test("Claude can edit exactly the fields I fill in", () => {
  expect(CLAUDE_ACTIONS.edit_item.properties.field.enum).toEqual([...EDITABLE_FIELDS]);
});

test("the connector uses my real list unless it's told another port", () => {
  expect(readPort({})).toBe(5377);
  expect(readPort({ MOVIES_AND_BOOKS_PORT: "5388" })).toBe(5388);
});
