import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { startApp } from "../server/app.ts";
import { defaultBackupPlaces } from "../server/backups.ts";
import { defaultDatabaseFile, isDiskFull, openDatabase } from "../server/database.ts";
import {
  add, app, card, closeTab, edit, expectMessage, expectTitles, given, openTab, places, settled, tmdb, TO_WATCH_READ,
} from "./harness.tsx";

const projectFolder = resolve(import.meta.dirname, "../..");

// Covers CON-3
test("DATA-1: Survives a restart", async () => {
  await openTab();
  for (const title of ["A", "B", "C"]) {
    await add({ Title: title });
    await settled();
  }
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  await closeTab();
  await app.restart();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
});

// Covers CON-4
test("DATA-4: My list never goes to GitHub", async () => {
  const home = mkdtempSync(join(tmpdir(), "movies-and-books-home-"));
  const databaseFile = defaultDatabaseFile(home);
  const secret = randomUUID();
  const running = await startApp({ databaseFile, backupPlaces: defaultBackupPlaces(home), port: 0, tmdb: tmdb.connect() });
  running.myList.add({ title: secret });
  await running.stop();

  expect(readFileSync(databaseFile).includes(secret)).toBe(true);
  const files = readdirSync(projectFolder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !/[\\/](node_modules|\.git)[\\/]/.test(file));
  expect(files.length).toBeGreaterThan(5);
  expect(files.filter((file) => existsSync(file) && readFileSync(file).includes(secret))).toEqual([]);
  expect(files.filter((file) => /\.(sqlite3?|db)(-\w+)?$/.test(file))).toEqual([]);
  rmSync(home, { recursive: true, force: true });
});

// Covers CON-5. The real key is never read here: this looks for anything shaped like one.
test("DATA-12: The TMDB key never goes to GitHub", () => {
  // The long "API Read Access Token", and the short "API Key".
  const key = /\beyJ[\w-]{10,}\.[\w-]{20,}\.[\w-]{20,}|\b(?!0{32})[0-9a-f]{32}\b/;
  const madeUp = ["eyJhbGciOiJIUzI1NiJ9", "x".repeat(180), "y".repeat(43)].join(".");
  expect(madeUp).toMatch(key);
  expect("0123456789abcdef".repeat(2)).toMatch(key);

  const git = (...args: string[]) => execFileSync("git", args, { cwd: projectFolder, encoding: "utf8", maxBuffer: 1e9 });
  const files = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
  expect(files).toContain("src/server/tmdb-key.ts");
  const found = files
    .filter((file) => existsSync(join(projectFolder, file)))
    .filter((file) => key.test(readFileSync(join(projectFolder, file), "utf8")));
  expect(found).toEqual([]);
});

// Covers CON-4
test("the app refuses to keep its database in the project folder", async () => {
  const databaseFile = join(projectFolder, "list.sqlite");
  await expect(startApp({ databaseFile, backupPlaces: places, port: 0, tmdb: tmdb.connect() })).rejects.toThrow(/project folder/);
  expect(existsSync(databaseFile)).toBe(false);
});

// Covers CON-10
test("DATA-7: Disk full", async () => {
  given({ title: "Heat", recommender: "Anna", notes: "Old" });
  await openTab();
  // Stop the database file from growing: SQLite then reports exactly what it reports on a full disk.
  const { page_count } = app.database.prepare("PRAGMA page_count").get() as { page_count: number };
  app.database.exec(`PRAGMA max_page_count = ${page_count}`);

  await add({ Title: "Past Lives", Notes: "n".repeat(10_000) });
  await expectMessage("Couldn’t save: the disk is full.");
  await expectTitles(TO_WATCH_READ, ["Heat"]);

  const field = await edit("Heat", "Notes", "x".repeat(10_000));
  await expectMessage("Couldn’t save: the disk is full.");
  expect(field.value).toBe("x".repeat(10_000));

  await closeTab();
  await app.restart();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  expect(card("Heat")).toContain("Old");
  expect(given({ title: "Dune" })).toBeGreaterThan(0);
});

// Covers CON-10. On a disk with no space at all, SQLite can't create its working
// file, and reports "unable to open database file" (14). Seen on a real full disk.
test("a completely full disk is recognised by the space left", () => {
  const error = Object.assign(new Error("unable to open database file"), { errcode: 14 });
  expect(isDiskFull(error, () => 0)).toBe(true);
  expect(isDiskFull(error, () => 1_000_000_000)).toBe(false);
});

// Covers CON-10
test("the app opens an existing list without writing, so it still opens on a full disk", () => {
  const folder = mkdtempSync(join(tmpdir(), "movies-and-books-full-"));
  const file = join(folder, "list.sqlite");
  openDatabase(file).close();
  const before = readFileSync(file);
  chmodSync(file, 0o444);
  openDatabase(file).close();
  expect(readFileSync(file).equals(before)).toBe(true);
  rmSync(folder, { recursive: true, force: true });
});
