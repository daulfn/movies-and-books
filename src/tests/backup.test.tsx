import { spawn } from "node:child_process";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync,
  writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { defaultBackupPlaces, listBackups } from "../server/backups.ts";
import { defaultDatabaseFile, openDatabase } from "../server/database.ts";
import { install, installedPlaces, type Mac, start, stop, uninstall } from "../server/install.ts";
import { MyList } from "../server/my-list.ts";
import { restore } from "../server/restore.ts";
import { readSettings } from "../server/settings.ts";
import {
  add, app, click, clock, drive, expectMessage, expectNoMessages, expectTitles, folder, given, openTab, places, read,
  reopenTab, settled, titles, TO_WATCH_READ, undoBar,
} from "./harness.tsx";

const driveFolder = () => join(drive.folder ?? "", "Movies and Books Ideas backups");
const copiesIn = (where: string) => (existsSync(where) ? readdirSync(where).sort() : []);

function titlesIn(file: string): string[] {
  const database = new DatabaseSync(file, { readOnly: true });
  const rows = database.prepare("SELECT title FROM items ORDER BY position").all();
  database.close();
  return rows.map(({ title }) => String(title));
}

/** Uses my list without a tab, as another change would. */
async function useMyList() {
  app.backups.useMyList();
  await app.backups.finished();
}

// Covers CON-6
test("DATA-2: One backup a day", async () => {
  mkdirSync(driveFolder());
  given({ title: "A" });
  const tab = await openTab();
  await app.backups.finished();
  expect(copiesIn(driveFolder())).toEqual(["list 2026-12-18.sqlite"]);
  expect(titlesIn(join(driveFolder(), "list 2026-12-18.sqlite"))).toEqual(["A"]);

  await add({ Title: "B", "Recommended by": "Anna" });
  await settled();
  await app.backups.finished();
  expect(copiesIn(driveFolder())).toEqual(["list 2026-12-18.sqlite"]);
  expect(titlesIn(join(driveFolder(), "list 2026-12-18.sqlite"))).toEqual(["A"]);

  // Not after a restart either.
  await app.restart();
  await reopenTab();
  await app.backups.finished();
  expect(titlesIn(join(driveFolder(), "list 2026-12-18.sqlite"))).toEqual(["A"]);

  // The next day, a tab left open does nothing on its own. My first change does.
  clock.now = new Date("2026-12-19T12:00:00Z");
  await tab.catchUp();
  await app.backups.finished();
  expect(copiesIn(driveFolder())).toHaveLength(1);
  await click("B", "Move to top");
  await settled();
  await app.backups.finished();
  expect(copiesIn(driveFolder())).toEqual(["list 2026-12-18.sqlite", "list 2026-12-19.sqlite"]);
});

// Covers CON-6
test("DATA-3: Only the last 10 backups are kept", async () => {
  mkdirSync(driveFolder());
  const days = Array.from({ length: 10 }, (_, index) => `list 2026-12-${String(index + 8).padStart(2, "0")}.sqlite`);
  for (const name of days) writeFileSync(join(driveFolder(), name), "");
  writeFileSync(join(driveFolder(), "something of mine.txt"), "");
  await useMyList();
  expect(copiesIn(driveFolder())).toEqual([...days.slice(1), "list 2026-12-18.sqlite", "something of mine.txt"]);
});

// Covers CON-6, CON-7
test("the folder on this laptop keeps the last 10 backups too", async () => {
  drive.folder = null;
  mkdirSync(places.laptopFolder);
  const days = Array.from({ length: 10 }, (_, index) => `list 2026-12-${String(index + 8).padStart(2, "0")}.sqlite`);
  for (const name of days) writeFileSync(join(places.laptopFolder, name), "");
  await useMyList();
  expect(copiesIn(places.laptopFolder)).toEqual([...days.slice(1), "list 2026-12-18.sqlite"]);
});

// Covers CON-7
test("DATA-5: Missing backup folder is created", async () => {
  expect(existsSync(driveFolder())).toBe(false);
  const tab = await openTab();
  await app.backups.finished();
  await tab.catchUp();
  expect(copiesIn(driveFolder())).toEqual(["list 2026-12-18.sqlite"]);
  expectNoMessages();
});

// Covers CON-7
test("DATA-6: Google Drive unavailable", async () => {
  const missing = join(folder, "Not there", "My Drive");
  for (const unavailable of [null, missing]) {
    drive.folder = unavailable;
    const tab = await openTab();
    await app.backups.finished();
    await tab.catchUp();
    await expectMessage("Backed up on this laptop only: Google Drive isn't available.");
    expect(copiesIn(places.laptopFolder)).toEqual(["list 2026-12-18.sqlite"]);
  }
  expect(existsSync(join(folder, "Not there"))).toBe(false);
  await add({ Title: "A", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["A"]);
});

// Covers CON-7
test.skipIf(process.getuid?.() === 0)("the warning says when the app isn't allowed to use Google Drive", async () => {
  mkdirSync(driveFolder());
  chmodSync(driveFolder(), 0o500);
  await useMyList();
  chmodSync(driveFolder(), 0o700);
  expect(app.backups.warning).toBe("Backed up on this laptop only: the app isn't allowed to use Google Drive.");
  expect(copiesIn(places.laptopFolder)).toEqual(["list 2026-12-18.sqlite"]);
});

// Covers CON-7
test("DATA-8: Google Drive comes back", async () => {
  const available = drive.folder;
  drive.folder = null;
  const tab = await openTab();
  await app.backups.finished();
  await tab.catchUp();
  await expectMessage("Backed up on this laptop only");
  drive.folder = available;
  await add({ Title: "A", Type: "Book", "Recommended by": "Anna" });
  await settled();
  await app.backups.finished();
  await tab.catchUp();
  expect(copiesIn(driveFolder())).toEqual(["list 2026-12-18.sqlite"]);
  expectNoMessages();
});

// Covers CON-7
test("DATA-14: No backup possible", async () => {
  const available = drive.folder;
  drive.folder = null;
  // A file where the backup folder should be, so it can't be made.
  writeFileSync(places.laptopFolder, "");
  const tab = await openTab();
  await app.backups.finished();
  await tab.catchUp();
  await expectMessage(
    "Couldn't back up today: Google Drive isn't available, and the backup folder on this laptop can't be used.",
  );
  drive.folder = available;
  await add({ Title: "A", Type: "Book", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["A"]);
  await settled();
  await app.backups.finished();
  await tab.catchUp();
  expect(copiesIn(driveFolder())).toEqual(["list 2026-12-18.sqlite"]);
  expectNoMessages();
});

// Covers CON-8
test("DATA-9: Restore a backup", async () => {
  clock.now = new Date("2026-12-17T12:00:00Z");
  given({ title: "A", recommender: "Anna" });
  given({ title: "B", recommender: "Anna" });
  await useMyList();
  clock.now = new Date("2026-12-18T12:00:00Z");
  given({ title: "C", recommender: "Anna" });
  await openTab();
  await click("A", "Move to bottom");
  await settled();
  expect(titles(TO_WATCH_READ)).toEqual(["B", "C", "A"]);

  const port = Number(new URL(app.url).port);
  await app.stop();
  const yesterday = listBackups(places).find(({ day }) => day === "2026-12-17")!;
  expect(yesterday.place).toBe("Google Drive");
  const replaced = restore(yesterday.file, places.databaseFile, clock.now)!;
  await app.start(port);

  // The open tab notices by itself, reloads, and has nothing left to undo.
  await waitFor(() => expect(titles(TO_WATCH_READ)).toEqual(["A", "B"]), { timeout: 5_000 });
  expect(undoBar("Undo").disabled).toBe(true);
  expect(titlesIn(replaced)).toEqual(["B", "C", "A"]);
}, 10_000);

/** Runs the restore command as I would, and types a number when it asks. */
function runRestore(typed: string, databaseFile: string, port: number) {
  const env = {
    ...process.env, MOVIES_AND_BOOKS_DATABASE: databaseFile, MOVIES_AND_BOOKS_GOOGLE_DRIVE: drive.folder!,
    MOVIES_AND_BOOKS_PORT: String(port),
  };
  const command = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/server/restore-command.ts"], { env });
  let shown = "";
  let hasTyped = false;
  command.stderr.on("data", (text) => (shown += text));
  command.stdout.on("data", (text) => {
    shown += text;
    if (hasTyped || !shown.includes("Which one?")) return;
    hasTyped = true;
    command.stdin.end(`${typed}\n`);
  });
  return new Promise<string>((done) => command.once("close", () => done(shown)));
}

// Covers CON-8
test("the restore command shows the backups in both places, and restores the one I pick", async () => {
  const googleDrive = drive.folder;
  drive.folder = null;
  clock.now = new Date("2026-12-16T12:00:00Z");
  given({ title: "A" });
  await useMyList();
  drive.folder = googleDrive;
  clock.now = new Date("2026-12-17T12:00:00Z");
  given({ title: "B" });
  await useMyList();
  given({ title: "C" });
  const { databaseFile } = places;
  const port = Number(new URL(app.url).port);
  await app.stop();
  try {
    expect(await runRestore("3", databaseFile, port)).toContain("There's no number 3. Nothing was changed.");
    expect(titlesIn(databaseFile)).toEqual(["A", "B", "C"]);
    const shown = await runRestore("2", databaseFile, port);
    expect(shown).toMatch(/1\. Thursday,? 17 December 2026 \(Google Drive\)\n +2\. Wednesday,? 16 December 2026 \(this laptop\)/);
    expect(shown).toContain("Done: the backup is in place.");
    expect(titlesIn(databaseFile)).toEqual(["A"]);
  } finally {
    await app.start();
  }
}, 20_000);

// Covers CON-8
test("a tab from before a restore can't change the restored list", async () => {
  given({ title: "A" });
  await openTab({ behind: true });
  await app.backups.finished();
  const port = Number(new URL(app.url).port);
  await app.stop();
  restore(listBackups(places)[0]!.file, places.databaseFile);
  await app.start(port);
  await click("A", "Delete");
  await settled();
  await expectTitles(TO_WATCH_READ, ["A"]);
});

// Covers CON-8
test.each([["empty", ""], ["damaged", "not a database, but long enough to look at".repeat(50)]])(
  "an %s backup never replaces my list",
  async (_what, content) => {
    given({ title: "A" });
    await app.stop();
    const bad = join(folder, "bad.sqlite");
    writeFileSync(bad, content);
    const before = readFileSync(places.databaseFile);
    expect(() => restore(bad, places.databaseFile)).toThrow();
    expect(readFileSync(places.databaseFile).equals(before)).toBe(true);
    expect(readdirSync(folder).filter((name) => /restoring|replaced/.test(name))).toEqual([]);
    await app.start();
  },
);

// Covers CON-8: SQLite's working files belong to the old database, not to the backup
test("a restore moves the old working files away too", async () => {
  given({ title: "A" });
  await useMyList();
  await app.stop();
  writeFileSync(`${places.databaseFile}-journal`, "old");
  const replaced = restore(listBackups(places)[0]!.file, places.databaseFile)!;
  expect(existsSync(`${places.databaseFile}-journal`)).toBe(false);
  expect(readFileSync(`${replaced}-journal`, "utf8")).toBe("old");
  await app.start();
});

// Covers CON-6. Trying things out must never reach the real Google Drive.
test("with another database, backups don't go to the real Google Drive", () => {
  const home = mkdtempSync(join(tmpdir(), "movies-and-books-home-"));
  const real = join(home, "Library", "CloudStorage", "GoogleDrive-me", "My Drive");
  mkdirSync(real, { recursive: true });
  expect(defaultBackupPlaces(home).googleDrive()).toBe(real);
  const { backupPlaces } = readSettings({ MOVIES_AND_BOOKS_DATABASE: join(folder, "trial", "list.sqlite") }, home);
  expect(backupPlaces.googleDrive()).toBeNull();
  expect(backupPlaces.laptopFolder).toBe(join(folder, "trial", "Backups"));
  rmSync(home, { recursive: true, force: true });
});

// Covers CON-3: a list from slice 1a
test("a list saved by the previous version opens with everything in it", () => {
  const file = join(folder, "old.sqlite");
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('Movie', 'Book', 'Video', 'Podcast', 'Other')), year TEXT NOT NULL,
      genre TEXT NOT NULL, recommender TEXT NOT NULL, link TEXT NOT NULL, notes TEXT NOT NULL,
      date_watched_read TEXT NOT NULL DEFAULT '', rating INTEGER CHECK (rating BETWEEN 1 AND 5),
      would_recommend TEXT NOT NULL DEFAULT '' CHECK (would_recommend IN ('', 'Yes', 'No')), date_added TEXT NOT NULL,
      is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)), position INTEGER NOT NULL,
      times_asked INTEGER NOT NULL) STRICT;
    INSERT INTO items (title, type, year, genre, recommender, link, notes, date_added, position, times_asked)
      VALUES ('Heat', 'Movie', '1995', '', 'Anna', '', 'Old', '2026-12-01T00:00:00.000Z', 1, 0);
    PRAGMA user_version = 1;
  `);
  old.close();
  const database = openDatabase(file);
  const list = new MyList(database);
  const [heat] = list.lists().toWatchRead;
  expect(heat).toMatchObject({ title: "Heat", year: "1995", recommender: "Anna", notes: "Old" });
  expect(list.edit(heat!.id, "notes", "New", [], { version: 0 }).result).toBe("saved");
  database.close();
});

// --- Security ---

function send(headers: Record<string, string>, method = "POST", path = "/api/items", body: unknown = undefined) {
  return new Promise<number>((done, failed) => {
    const sent = request(`${app.url}${path}`, { method, headers }, (response) => {
      response.resume();
      response.on("end", () => done(response.statusCode!));
    });
    sent.on("error", failed);
    sent.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

// Covers CON-5
test("DATA-10: Only this laptop can reach the app", async () => {
  const port = Number(new URL(app.url).port);
  const canConnect = (address: string) =>
    new Promise<boolean>((done) => {
      const socket = connect({ port, host: address, timeout: 2_000 });
      const finish = (answer: boolean) => () => {
        socket.destroy();
        done(answer);
      };
      socket.once("connect", finish(true)).once("error", finish(false)).once("timeout", finish(false));
    });
  expect(await canConnect("127.0.0.1")).toBe(true);
  // The addresses other devices on the Wi-Fi would use.
  const addresses = Object.values(networkInterfaces()).flatMap((all) => all ?? [])
    .filter(({ internal, family }) => !internal && family === "IPv4");
  for (const { address } of addresses) expect(await canConnect(address)).toBe(false);
});

// Covers CON-5
test("DATA-11: Other websites can't change my list", async () => {
  given({ title: "Heat" });
  const { listId } = await (await fetch(`${app.url}/api/lists`)).json() as { listId: string };
  const body = { tab: "x", list: listId, item: { title: "Added by a website" }, confirmed: [] };
  const own = new URL(app.url).host;

  expect(await send({ origin: "https://example.com" }, "POST", "/api/items", body)).toBe(403);
  expect(await send({ origin: "null" }, "POST", "/api/items", body)).toBe(403);
  expect(await send({ origin: `http://${own}0` }, "POST", "/api/items", body)).toBe(403);
  expect(await send({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" }, "GET", "/api/lists")).toBe(403);
  expect(await send({ "sec-fetch-site": "same-site", "sec-fetch-mode": "cors" }, "POST", "/api/items", body)).toBe(403);
  // A website that points its own name at this laptop.
  expect(await send({ host: "example.com:5377" }, "GET", "/api/lists")).toBe(403);
  // Nor in the way that Claude does.
  const { id, version } = await read("Heat");
  for (const headers of [
    { origin: "https://example.com" }, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" }, { host: "example.com:5377" },
  ] as Record<string, string>[]) {
    expect(await send(headers, "POST", "/api/claude/see_list", { list: TO_WATCH_READ })).toBe(403);
    expect(await send(headers, "POST", "/api/claude/delete_item", { id, version })).toBe(403);
  }
  await openTab();
  expect(titles(TO_WATCH_READ)).toEqual(["Heat"]);

  // The app itself still can.
  const fromTheApp = { origin: `http://${own}`, "sec-fetch-site": "same-origin" };
  expect(await send(fromTheApp, "POST", "/api/items", body)).toBe(200);
});

// --- Starting at login ---

/**
 * A pretend Mac: starts and stops the installed app just as the login item says, on another port.
 * Like the real one, it doesn't wait for the app to end, and until it's done with it, can't start it again.
 */
function pretendMac(port: number) {
  const home = mkdtempSync(join(tmpdir(), "movies-and-books-home-"));
  mkdirSync(join(home, "Library", "CloudStorage", "GoogleDrive-me", "My Drive"), { recursive: true });
  let program: ReturnType<typeof spawn> | null = null;
  const mac: Mac = {
    home,
    async launchctl(action, _session, loginItem) {
      if (action === "bootout") {
        if (!program) throw new Error("not running");
        program.once("exit", () => setTimeout(() => (program = null), 500));
        program.kill("SIGTERM");
        return;
      }
      if (action === "print") {
        if (!program) throw new Error("Could not find service");
        return;
      }
      if (program) throw new Error("Bootstrap failed: 5: Input/output error");
      const plist = readFileSync(loginItem!, "utf8");
      expect(plist).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
      const commandText = /<key>ProgramArguments<\/key>\s*<array>(.*?)<\/array>/s.exec(plist)![1]!;
      const [file, ...args] = [...commandText.matchAll(/<string>(.*?)<\/string>/g)].map(([, text]) => text!);
      const env = { HOME: home, PATH: "/usr/bin:/bin", MOVIES_AND_BOOKS_PORT: String(port) };
      program = spawn(file!, args, { cwd: "/", env, stdio: "ignore" });
    },
    isAppRunning: () =>
      new Promise((done) => {
        const socket = connect(port, "127.0.0.1");
        socket.once("connect", () => {
          socket.destroy();
          done(true);
        });
        socket.once("error", () => done(false));
      }),
  };
  return mac;
}

async function freePort(): Promise<number> {
  const port = Number(new URL(app.url).port);
  await app.restart();
  return port;
}

// Covers CON-1. Restarting the laptop itself is checked by hand.
test("DATA-13: The app starts on its own", async () => {
  const port = await freePort();
  const mac = pretendMac(port);
  const database = openDatabase(defaultDatabaseFile(mac.home));
  for (const title of ["A", "B", "C"]) new MyList(database).add({ title });
  database.close();

  await install(mac);
  const { app: installed, connector, loginItem } = installedPlaces(mac.home);
  // The connector for Claude comes with it. It's tested in connector.test.ts.
  expect(existsSync(connector)).toBe(true);
  // What runs is the copy, not the project folder.
  expect(readFileSync(loginItem, "utf8")).toContain(`<string>${installed}/src/server/main.ts</string>`);
  expect(readFileSync(loginItem, "utf8")).not.toContain(resolve(import.meta.dirname, "../.."));

  // As when the laptop restarts: the program is gone, and macOS starts what the login item says.
  await stop(mac);
  expect(await mac.isAppRunning()).toBe(false);
  await mac.launchctl("bootstrap", "", loginItem);
  await waitFor(async () => expect(await mac.isAppRunning()).toBe(true), { timeout: 10_000 });

  const address = `http://localhost:${port}`;
  const lists = await (await fetch(`${address}/api/lists`)).json() as { toWatchRead: { title: string }[] };
  expect(lists.toWatchRead.map(({ title }) => title)).toEqual(["A", "B", "C"]);
  const page = await (await fetch(address)).text();
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(page)![1];
  expect((await fetch(address + script)).status).toBe(200);

  await uninstall(mac);
  expect(existsSync(loginItem)).toBe(false);
  expect(titlesIn(defaultDatabaseFile(mac.home))).toEqual(["A", "B", "C"]);
  rmSync(mac.home, { recursive: true, force: true });
}, 60_000);

// Covers CON-1
test("updating the app while it's running starts the new version", async () => {
  const mac = pretendMac(await freePort());
  await install(mac);
  const leftover = join(installedPlaces(mac.home).app, "from the old version");
  writeFileSync(leftover, "");
  await install(mac);
  expect(await mac.isAppRunning()).toBe(true);
  expect(existsSync(leftover)).toBe(false);
  await uninstall(mac);
  rmSync(mac.home, { recursive: true, force: true });
}, 60_000);

// Covers CON-1
test("starting an app that isn't installed says how to install it", async () => {
  const mac = pretendMac(await freePort());
  await expect(start(mac)).rejects.toThrow("npm run install-app");
  rmSync(mac.home, { recursive: true, force: true });
});
