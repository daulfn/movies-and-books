import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, resolve, sep } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Outcome, Updates } from "../shared/types.ts";
import { type BackupPlaces, Backups } from "./backups.ts";
import { Checks } from "./checks.ts";
import { ClaudeActions } from "./claude.ts";
import { freeBytesNextTo, isDiskFull, openDatabase } from "./database.ts";
import {
  BadRequest, confirmed, country, editedField, match, newItem, number, numbers, partOf, place, text,
} from "./input.ts";
import { type From, MyList } from "./my-list.ts";
import { Posters } from "./posters.ts";
import { Stopped, type Tmdb } from "./tmdb.ts";

const SCREEN_FILES = resolve(import.meta.dirname, "../../dist");

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

const PICTURE_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export interface RunningApp {
  url: string;
  myList: MyList;
  database: DatabaseSync;
  backups: Backups;
  checks: Checks;
  stop(): Promise<void>;
}

interface Options {
  databaseFile: string;
  backupPlaces: BackupPlaces;
  /** 0 picks any free port. */
  port: number;
  tmdb: Tmdb;
  now?: () => Date;
}

/** Starts the background program: the only thing that reads or changes my list. */
export async function startApp({ databaseFile, backupPlaces, port, tmdb, now }: Options): Promise<RunningApp> {
  const database = openDatabase(databaseFile);
  const posters = new Posters(join(dirname(databaseFile), "Posters"));
  const myList = new MyList(database, now, (poster) => posters.isSaved(poster));
  const backups = new Backups(database, backupPlaces, now);
  const checks = new Checks(myList, tmdb, posters, now);
  const claude = new ClaudeActions(myList, checks, backups);
  const server = createServer((request, response) => {
    void respond({ myList, backups, checks, claude, posters, freeBytes: () => freeBytesNextTo(databaseFile) }, request, response);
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
    checks,
    async stop() {
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await closed;
      await checks.stop();
      await backups.finished();
      database.close();
    },
  };
}

/** The tab still shows the list from before a backup was restored. */
class Restored extends Error {}

interface Program {
  myList: MyList;
  backups: Backups;
  checks: Checks;
  claude: ClaudeActions;
  posters: Posters;
  freeBytes(): number;
}

async function respond(program: Program, request: IncomingMessage, response: ServerResponse) {
  if (!isFromThisApp(request)) return sendJson(response, 403, { error: "only the app itself can use this" });
  const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
  if (pathname.startsWith("/posters/")) return sendPoster(program.posters, pathname.slice("/posters".length), response);
  if (!pathname.startsWith("/api/")) return sendScreenFile(pathname, response);
  try {
    const what = `${request.method} ${pathname}`;
    if (what === "GET /api/updates") return sendJson(response, 200, updates(program, searchParams));
    const answer = await handle(program, what, await readJson(request));
    // Checking for updates doesn't count as using my list. Everything else does.
    program.backups.useMyList();
    program.checks.useMyList();
    sendJson(response, 200, answer);
  } catch (error) {
    if (error instanceof Stopped) return void response.destroy();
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

function updates({ myList, backups, checks }: Program, seen: URLSearchParams): Updates {
  const { listId, revision } = myList.state();
  const isUpToDate = seen.get("list") === listId && seen.get("revision") === String(revision);
  return {
    lists: isUpToDate ? null : myList.lists(),
    backupWarning: backups.warning,
    tmdbWarning: checks.warning,
    stillChecking: checks.stillChecking,
  };
}

function handle({ myList, checks, claude }: Program, request: string, body: Record<string, unknown>) {
  const [, claudeAction] = /^POST \/api\/claude\/([a-z_]+)$/.exec(request) ?? [];
  if (claudeAction) return claude.answer(claudeAction, body);

  /** The check goes on by itself, even if the tab closes before asking for the answer. */
  const startCheck = (outcome: Outcome) => {
    if (outcome.result === "saved" && outcome.checkTitle) checks.start(outcome.itemId);
    return outcome;
  };

  if (request === "GET /api/lists") return myList.lists();

  const tab = text(body.tab);
  if (body.list !== myList.state().listId) throw new Restored();
  if (request === "POST /api/items") return startCheck(myList.add(newItem(body.item), confirmed(body), { tab }));
  if (request === "POST /api/undo") return myList.undo(numbers(body.changes), tab, body.isRedo === true);

  const [, method, idText, action] = /^([A-Z]+) \/api\/items\/(\d+)(?:\/([a-z-]+))?$/.exec(request) ?? [];
  const id = Number(idText);
  const from = (): From => ({ tab, version: number(body.version) });
  switch (action ? `${method} ${action}` : method) {
    case "PATCH": {
      const [field, value] = editedField(body);
      if (field === "year" && body.partOf === undefined) {
        const picked = body.match === undefined ? undefined : match(body.match);
        return checks.changeYear(id, { text: value, isSuggested: false }, confirmed(body), from(), picked);
      }
      return startCheck(myList.edit(
        id, field, value, confirmed(body), { ...from(), isClosing: body.isClosing === true }, partOf(body),
      ));
    }
    case "DELETE":
      return myList.delete(id, from());
    case "POST done":
      return myList.markDone(id, {}, from());
    case "POST move-back":
      return myList.moveBack(id, confirmed(body), from());
    case "POST move":
      return myList.move(id, place(body.place), from());
    case "POST check":
      return checks.check(id, body.isFresh === true, { tab }, partOf(body));
    case "POST match": {
      const replaceYear = typeof body.replaceYear === "boolean" ? body.replaceYear : undefined;
      const answers = { confirmed: confirmed(body), replaceYear, isSure: body.isSure === true };
      return checks.pick(id, match(body.match), answers, from(), partOf(body));
    }
    case "POST look-up":
      return checks.lookUp(id, body.country === undefined ? undefined : country(body.country));
    default:
      throw new BadRequest(`unknown request: ${request}`);
  }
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
    sendNotFound(response);
  }
}

async function sendPoster(posters: Posters, poster: string, response: ServerResponse) {
  const picture = await posters.read(poster);
  if (!picture) return sendNotFound(response);
  response.writeHead(200, {
    "Content-Type": PICTURE_TYPES[extname(poster)],
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(picture);
}

function sendNotFound(response: ServerResponse) {
  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Not found");
}
