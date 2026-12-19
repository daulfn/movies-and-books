import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type BackupPlaces, defaultBackupPlaces } from "./backups.ts";
import { defaultDatabaseFile } from "./database.ts";

export const DEFAULT_PORT = 5377;

export interface Settings {
  databaseFile: string;
  backupPlaces: BackupPlaces;
  port: number;
}

/**
 * Where everything is. MOVIES_AND_BOOKS_DATABASE, MOVIES_AND_BOOKS_GOOGLE_DRIVE and
 * MOVIES_AND_BOOKS_PORT are for trying things out without touching my list. With
 * another database, the backups go next to it, never to the real Google Drive.
 */
export function readSettings(env: NodeJS.ProcessEnv = process.env, home = homedir()): Settings {
  const port = Number(env.MOVIES_AND_BOOKS_PORT ?? DEFAULT_PORT);
  const tryingOut = env.MOVIES_AND_BOOKS_DATABASE;
  if (tryingOut) {
    const backupPlaces = {
      googleDrive: () => env.MOVIES_AND_BOOKS_GOOGLE_DRIVE ?? null,
      laptopFolder: join(dirname(tryingOut), "Backups"),
    };
    return { databaseFile: tryingOut, backupPlaces, port };
  }
  return { databaseFile: defaultDatabaseFile(home), backupPlaces: defaultBackupPlaces(home), port };
}
