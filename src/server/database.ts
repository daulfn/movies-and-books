import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, statfsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { nothingFromTmdb } from "../shared/rules.ts";

const PROJECT_FOLDER = resolve(import.meta.dirname, "../..");

/** CON-4: outside the project folder, so my list never goes to GitHub. */
export function defaultDatabaseFile(home = homedir()): string {
  return join(home, "Library", "Application Support", "Movies and Books Ideas", "list.sqlite");
}

function isInProjectFolder(file: string): boolean {
  const path = relative(PROJECT_FOLDER, resolve(file));
  return !path.startsWith("..") && !isAbsolute(path);
}

export function openDatabase(file: string): DatabaseSync {
  if (isInProjectFolder(file)) {
    throw new Error(`The database can't be in the project folder: ${file}`);
  }
  if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });

  const database = new DatabaseSync(file);
  try {
    setUp(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

const LATEST = 5;

function setUp(database: DatabaseSync) {
  // Only write when there's something to set up, so the app still opens when the disk is full.
  const version = Number(database.prepare("PRAGMA user_version").get()!.user_version);
  if (version === LATEST) return;
  if (version > LATEST) throw new Error("This list was saved by a newer version of the app. Update the app first.");

  // `position` orders both lists: To watch / read by my priority, Done by when
  // I marked each item done. `times_asked` isn't used any more, and is always 0
  // for new items.
  // `versions` is explained in shared/types.ts.
  // `changes` has each change's number, the tab it was made in, and the item
  // before and after it, for undo.
  // `year` and `genre` are only what I gave, or what Claude suggested if
  // `is_year_suggested`. What TMDB says is in `tmdb`. For a
  // matched movie, `year` is empty, unless Claude suggested it.
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('Movie', 'Book', 'Video', 'Podcast', 'Other')),
        year TEXT NOT NULL,
        genre TEXT NOT NULL,
        recommender TEXT NOT NULL,
        link TEXT NOT NULL,
        notes TEXT NOT NULL,
        date_watched_read TEXT NOT NULL DEFAULT '',
        rating INTEGER CHECK (rating BETWEEN 1 AND 5),
        would_recommend TEXT NOT NULL DEFAULT '' CHECK (would_recommend IN ('', 'Yes', 'No')),
        date_added TEXT NOT NULL,
        is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
        position INTEGER NOT NULL,
        times_asked INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tab TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        kind TEXT NOT NULL,
        touched TEXT NOT NULL,
        before TEXT,
        after TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS state (list_id TEXT NOT NULL, revision INTEGER NOT NULL) STRICT;
    `);
    const columns = database.prepare("PRAGMA table_info(items)").all();
    if (!columns.some(({ name }) => name === "versions")) {
      database.exec("ALTER TABLE items ADD COLUMN versions TEXT NOT NULL DEFAULT '{}'");
    }
    if (!columns.some(({ name }) => name === "tmdb")) {
      // Movies from before the title check existed are checked the next time I use my list (REQ-TITLE-9).
      const [movie, other] = (["Movie", "Other"] as const).map((type) => JSON.stringify(nothingFromTmdb(type)));
      database.exec(`ALTER TABLE items ADD COLUMN tmdb TEXT NOT NULL DEFAULT '${other}'`);
      database.prepare("UPDATE items SET tmdb = ? WHERE type = 'Movie'").run(movie!);
    }
    if (!columns.some(({ name }) => name === "is_year_suggested")) {
      database.exec("ALTER TABLE items ADD COLUMN is_year_suggested INTEGER NOT NULL DEFAULT 0");
    }
    // A matched movie used to keep the year I gave next to TMDB's.
    database.exec(`
      UPDATE items SET year = '' WHERE type = 'Movie' AND is_year_suggested = 0
        AND json_extract(tmdb, '$.match.id') IS NOT NULL AND json_extract(tmdb, '$.label') IS NULL
        AND json_extract(tmdb, '$.year') <> ''
    `);
    if (!database.prepare("SELECT 1 FROM state").get()) {
      database.prepare("INSERT INTO state VALUES (?, 0)").run(randomUUID());
    }
    database.exec(`PRAGMA user_version = ${LATEST}; COMMIT`);
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    throw error;
  }
}

/** After a restore, everything starts afresh: nothing to undo, and open tabs reload (CON-8). */
export function startAfresh(database: DatabaseSync) {
  database.exec("DELETE FROM changes");
  database.prepare("UPDATE state SET list_id = ?").run(randomUUID());
}

const SQLITE_IOERR = 10;
const SQLITE_FULL = 13;
const SQLITE_CANTOPEN = 14;

/** With less than this free, SQLite may have no room for the working file it needs for each change. */
const ALMOST_NOTHING = 1_000_000;

/**
 * On a disk that's completely full, SQLite can't create its working file, and
 * says so instead of saying the disk is full. So for those errors, check the space left.
 */
export function isDiskFull(error: unknown, freeBytes: () => number): boolean {
  if (!(error instanceof Error) || !("errcode" in error) || typeof error.errcode !== "number") return false;
  const code = error.errcode & 0xff;
  if (code === SQLITE_FULL) return true;
  return (code === SQLITE_CANTOPEN || code === SQLITE_IOERR) && freeBytes() < ALMOST_NOTHING;
}

export function freeBytesNextTo(file: string): number {
  const { bavail, bsize } = statfsSync(dirname(file));
  return bavail * bsize;
}
