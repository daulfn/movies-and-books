import { copyFileSync, existsSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDatabase, startAfresh } from "./database.ts";

/** The files SQLite can keep next to a database. They belong to it, so they move with it. */
const WORKING_FILES = ["", "-journal", "-wal", "-shm"];

/**
 * Puts a backup in place of the database, while the app is stopped (CON-8).
 * Returns where the replaced database is kept, or null if there wasn't one.
 */
export function restore(backupFile: string, databaseFile: string, now = new Date()): string | null {
  // Everything that can go wrong with the backup goes wrong here, before my list is touched.
  const ready = `${databaseFile}.restoring`;
  const removeReady = () => WORKING_FILES.forEach((end) => rmSync(ready + end, { force: true }));
  removeReady();
  try {
    copyFileSync(backupFile, ready);
    checkIsWhole(ready);
    const database = openDatabase(ready);
    try {
      startAfresh(database);
    } finally {
      database.close();
    }
  } catch (error) {
    removeReady();
    throw error;
  }

  const replaced = freeName(databaseFile, now);
  for (const end of WORKING_FILES) {
    if (existsSync(databaseFile + end)) renameSync(databaseFile + end, replaced + end);
  }
  renameSync(ready, databaseFile);
  return existsSync(replaced) ? replaced : null;
}

/** An empty or damaged file must never replace my list. */
function checkIsWhole(file: string) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const hasItems = database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'items'").get();
    const check = database.prepare("PRAGMA quick_check").get()!.quick_check;
    if (!hasItems || check !== "ok") throw new Error("This backup is damaged.");
  } finally {
    database.close();
  }
}

function freeName(databaseFile: string, now: Date): string {
  const twoDigits = (number: number) => String(number).padStart(2, "0");
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(twoDigits).join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(twoDigits).join(".");
  for (let extra = 1; ; extra++) {
    const name = join(dirname(databaseFile), `list replaced ${day} at ${time}${extra > 1 ? ` (${extra})` : ""}.sqlite`);
    if (!existsSync(name)) return name;
  }
}
