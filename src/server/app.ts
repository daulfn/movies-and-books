import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve, sep } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  type ConfirmableQuestion, EDITABLE_FIELDS, type EditableField, type NewItem, type Place, type Type, TYPES,
  type Updates,
} from "../shared/types.ts";
import { type BackupPlaces, Backups } from "./backups.ts";
import { freeBytesNextTo, isDiskFull, openDatabase } from "./database.ts";
import { type From, isWouldRecommend, MyList } from "./my-list.ts";

const SCREEN_FILES = resolve(import.meta.dirname, "../../dist");

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

export interface RunningApp {
  url: string;
  myList: MyList;
  database: DatabaseSync;
  backups: Backups;
  stop(): Promise<void>;
}

interface Options {
  databaseFile: string;
  backupPlaces: BackupPlaces;
  /** 0 picks any free port. */
  port: number;
  now?: () => Date;
}

/** Starts the background program: the only thing that reads or changes my list. */
export async function startApp({ databaseFile, backupPlaces, port, now }: Options): Promise<RunningApp> {
  const database = openDatabase(databaseFile);
  const myList = new MyList(database, now);
  const backups = new Backups(database, backupPlaces, now);
  const server = createServer((request, response) => {
    void respond({ myList, backups, freeBytes: () => freeBytesNextTo(databaseFile) }, request, response);
  });
  try {
    await new Promise<void>((started, failed) => {
      server.once("error", failed);
      server.listen(port, "127.0.0.1", started);
    });
  } catch (error) {
    database.close();
    throw error;
  }
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    myList,
    database,
    backups,
    async stop() {
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await closed;
      await backups.finished();
      database.close();
    },
  };
}

class BadRequest extends Error {}

/** The tab still shows the list from before a backup was restored. */
class Restored extends Error {}

interface Program {
  myList: MyList;
  backups: Backups;
  freeBytes(): number;
}

async function respond(program: Program, request: IncomingMessage, response: ServerResponse) {
  if (!isFromThisApp(request)) return sendJson(response, 403, { error: "only the app itself can use this" });
  const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
  if (!pathname.startsWith("/api/")) return sendScreenFile(pathname, response);
  try {
    const what = `${request.method} ${pathname}`;
    if (what === "GET /api/updates") return sendJson(response, 200, updates(program, searchParams));
    const answer = handle(program.myList, what, await readJson(request));
    // Checking for updates doesn't count as using my list. Everything else does.
    program.backups.useMyList();
    sendJson(response, 200, answer);
  } catch (error) {
    if (isDiskFull(error, program.freeBytes)) return sendJson(response, 507, { error: "disk full" });
    if (error instanceof Restored) return sendJson(response, 409, { error: "restored" });
    if (error instanceof BadRequest) return sendJson(response, 400, { error: error.message });
    console.error(error);
    sendJson(response, 500, { error: "something went wrong" });
  }
}

/**
 * CON-5: refuses other websites open in my browser. The browser says which site
 * a request comes from (Origin, Sec-Fetch-Site). Checking Host as well stops a
 * website that points its own name at this laptop.
 */
function isFromThisApp({ headers, socket }: IncomingMessage): boolean {
  const addresses = ["localhost", "127.0.0.1"].map((name) => `${name}:${socket.localPort}`);
  if (!addresses.includes(headers.host ?? "")) return false;
  if (headers.origin !== undefined && !addresses.some((address) => headers.origin === `http://${address}`)) {
    return false;
  }
  const site = headers["sec-fetch-site"];
  if (site === undefined || site === "same-origin" || site === "none") return true;
  // A link to the app on another page may open it, but nothing else.
  return headers["sec-fetch-mode"] === "navigate" && headers["sec-fetch-dest"] === "document";
}

function updates({ myList, backups }: Program, seen: URLSearchParams): Updates {
  const { listId, revision } = myList.state();
  const isUpToDate = seen.get("list") === listId && seen.get("revision") === String(revision);
  return { lists: isUpToDate ? null : myList.lists(), backupWarning: backups.warning };
}

function handle(myList: MyList, request: string, body: Record<string, unknown>) {
  if (request === "GET /api/lists") return myList.lists();

  const tab = text(body.tab);
  if (body.list !== myList.state().listId) throw new Restored();
  if (request === "POST /api/items") return myList.add(newItem(body.item), confirmed(body), { tab });
  if (request === "POST /api/undo") return myList.undo(numbers(body.changes), tab, body.isRedo === true);

  const [, method, idText, action] = /^([A-Z]+) \/api\/items\/(\d+)(?:\/([a-z-]+))?$/.exec(request) ?? [];
  const id = Number(idText);
  const from = (): From => ({ tab, version: number(body.version) });
  switch (action ? `${method} ${action}` : method) {
    case "PATCH":
      return myList.edit(id, ...editedField(body), confirmed(body), from(), partOf(body));
    case "DELETE":
      return myList.delete(id, from());
    case "POST done": {
      const { wouldRecommend } = body;
      if (!isWouldRecommend(wouldRecommend)) throw new BadRequest("wouldRecommend");
      return myList.markDone(id, {
        dateWatchedRead: text(body.dateWatchedRead), rating: text(body.rating), wouldRecommend,
      }, from());
    }
    case "POST move-back":
      return myList.moveBack(id, confirmed(body), from());
    case "POST move":
      return myList.move(id, place(body.place), from());
    default:
      throw new BadRequest(`unknown request: ${request}`);
  }
}

// --- Checking what the browser sent ---

function text(value: unknown): string {
  if (typeof value !== "string") throw new BadRequest("expected text");
  return value;
}

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new BadRequest("expected a number");
  return value;
}

function numbers(value: unknown): number[] {
  if (!Array.isArray(value)) throw new BadRequest("expected numbers");
  return value.map(number);
}

function partOf({ partOf }: Record<string, unknown>): number | undefined {
  return partOf === undefined ? undefined : number(partOf);
}

function type(value: unknown): Type {
  const found = TYPES.find((name) => name === value);
  if (!found) throw new BadRequest("unknown type");
  return found;
}

function place(value: unknown): Place {
  if (value === "top" || value === "bottom") return value;
  if (typeof value === "object" && value !== null && "side" in value && "of" in value) {
    const { side, of } = value;
    if ((side === "above" || side === "below") && typeof of === "number") return { side, of };
  }
  throw new BadRequest("unknown place");
}

function confirmed(body: Record<string, unknown>): ConfirmableQuestion[] {
  const answers = Array.isArray(body.confirmed) ? body.confirmed : [];
  return (["duplicate", "future year"] as const).filter((question) => answers.includes(question));
}

function newItem(value: unknown): NewItem {
  if (typeof value !== "object" || value === null) throw new BadRequest("expected an item");
  const fields = value as Record<string, unknown>;
  const optional = (field: string) => (fields[field] === undefined ? "" : text(fields[field]));
  return {
    title: text(fields.title),
    type: fields.type === undefined ? "Movie" : type(fields.type),
    year: optional("year"),
    genre: optional("genre"),
    recommender: optional("recommender"),
    link: optional("link"),
    notes: optional("notes"),
  };
}

function editedField(body: Record<string, unknown>): [EditableField, string] {
  const field = EDITABLE_FIELDS.find((name) => name === body.field);
  if (!field) throw new BadRequest("unknown field");
  const value = text(body.value);
  if (field === "type") type(value);
  if (field === "wouldRecommend" && !isWouldRecommend(value)) throw new BadRequest("wouldRecommend");
  return [field, value];
}

// --- Reading and sending ---

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadRequest("expected JSON");
  }
  if (typeof body !== "object" || body === null) throw new BadRequest("expected JSON");
  return body as Record<string, unknown>;
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

async function sendScreenFile(pathname: string, response: ServerResponse) {
  const file = join(SCREEN_FILES, pathname === "/" ? "index.html" : pathname);
  const contentType = CONTENT_TYPES[extname(file)];
  try {
    if (!contentType || !file.startsWith(SCREEN_FILES + sep)) throw new Error("not a screen file");
    const content = await readFile(file);
    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-cache",
      // No other website can show the app inside its own page (CON-5).
      "Content-Security-Policy": "frame-ancestors 'none'",
    });
    response.end(content);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
}
