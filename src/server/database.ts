import { existsSync, mkdirSync, statfsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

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
  // Only write when there's something to set up, so the app still opens when the disk is full.
  if (database.prepare("PRAGMA user_version").get()!.user_version === 1) return database;

  // `position` orders both lists: To watch / read by my priority, Done by when
  // I marked each item done. `times_asked` counts "Who recommended this?".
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
    PRAGMA user_version = 1;
  `);
  return database;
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
