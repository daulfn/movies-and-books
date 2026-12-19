import { copyFile, mkdir, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { readdirSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { backup, type DatabaseSync } from "node:sqlite";
import { defaultDatabaseFile } from "./database.ts";

const MOST_COPIES = 10;
const FOLDER_IN_GOOGLE_DRIVE = "Movies and Books Ideas backups";
const COPY_NAME = /^list (\d{4}-\d{2}-\d{2})\.sqlite$/;

/** Google Drive's folder can stop answering, for example while its app is restarting. */
const LONGEST_WAIT = 30_000;

export interface BackupPlaces {
  /** Google Drive's own folder on this laptop, or null if it isn't there. The app never creates it. */
  googleDrive(): string | null;
  laptopFolder: string;
}

export interface Copy {
  file: string;
  /** When it was made, e.g. "2026-12-18". */
  day: string;
  place: "Google Drive" | "this laptop";
}

export function defaultBackupPlaces(home = homedir()): BackupPlaces {
  return {
    googleDrive: () => findGoogleDrive(home),
    laptopFolder: join(dirname(defaultDatabaseFile(home)), "Backups"),
  };
}

function findGoogleDrive(home: string): string | null {
  const folder = join(home, "Library", "CloudStorage");
  try {
    const drives = readdirSync(folder)
      .filter((name) => name.startsWith("GoogleDrive-"))
      .map((name) => join(folder, name, "My Drive"))
      .filter(isFolder);
    // With several Google accounts, keep using the one that has the backups.
    return drives.find((drive) => isFolder(join(drive, FOLDER_IN_GOOGLE_DRIVE))) ?? drives[0] ?? null;
  } catch {
    return null;
  }
}

function isFolder(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/** Copies my list to Google Drive once a day, or to this laptop when that isn't possible (CON-6, CON-7). */
export class Backups {
  /** What to tell me about today's backup, or null when it's in Google Drive. */
  warning: string | null = null;
  readonly #database: DatabaseSync;
  readonly #places: BackupPlaces;
  readonly #now: () => Date;
  #dayInGoogleDrive: string | null = null;
  #running: Promise<void> | null = null;

  constructor(database: DatabaseSync, places: BackupPlaces, now: () => Date = () => new Date()) {
    this.#database = database;
    this.#places = places;
    this.#now = now;
  }

  /** Call whenever I use my list. It works in the background, so nothing waits for it. */
  useMyList() {
    if (this.#running || this.#dayInGoogleDrive === dayOf(this.#now())) return;
    this.#running = this.#backUp(dayOf(this.#now())).finally(() => {
      this.#running = null;
    });
  }

  /** Waits for a backup that's being made. */
  async finished() {
    await this.#running;
  }

  async #backUp(day: string) {
    try {
      await this.#saveInGoogleDrive(day);
      this.#dayInGoogleDrive = day;
      this.warning = null;
      return;
    } catch (error) {
      const reason = whyNotInGoogleDrive(error);
      if (!(error instanceof NotAvailable)) console.error("Backup to Google Drive:", error);
      try {
        await this.#saveIn(this.#places.laptopFolder, day);
        this.warning = `Backed up on this laptop only: ${reason}.`;
      } catch (laptopError) {
        console.error("Backup on this laptop:", laptopError);
        this.warning = isFull(laptopError)
          ? "Couldn't back up today: the disk is full."
          : `Couldn't back up today: ${reason}, and the backup folder on this laptop can't be used.`;
      }
    }
  }

  async #saveInGoogleDrive(day: string) {
    const drive = this.#places.googleDrive();
    if (!drive) throw new NotAvailable();
    const folder = join(drive, FOLDER_IN_GOOGLE_DRIVE);
    await answersInTime(makeFolder(folder));
    await this.#saveIn(folder, day);
  }

  async #saveIn(folder: string, day: string) {
    if (folder === this.#places.laptopFolder) await mkdir(folder, { recursive: true });
    const name = `list ${day}.sqlite`;
    if (!(await answersInTime(readdir(folder))).includes(name)) {
      // Made somewhere else first, and only given its name once it's complete,
      // so there's never a half-written copy.
      const workFolder = await mkdtemp(join(tmpdir(), "movies-and-books-backup-"));
      const unfinished = join(folder, `${name}.unfinished`);
      try {
        const whole = join(workFolder, name);
        await backup(this.#database, whole);
        await answersInTime(copyFile(whole, unfinished));
        const [made, copied] = await Promise.all([stat(whole), answersInTime(stat(unfinished))]);
        if (made.size !== copied.size) throw new Error("The copy isn't complete");
        await answersInTime(rename(unfinished, join(folder, name)));
      } catch (error) {
        await answersInTime(rm(unfinished, { force: true })).catch(() => undefined);
        throw error;
      } finally {
        await rm(workFolder, { recursive: true, force: true });
      }
    }
    await answersInTime(keepOnlyTheLast(folder)).catch((error: unknown) => console.error("Old backups:", error));
  }
}

class NotAvailable extends Error {}
class TooSlow extends Error {}

/** Only the folder itself, so Google Drive's own folder is never created. */
async function makeFolder(folder: string) {
  try {
    await mkdir(folder);
  } catch (error) {
    if (codeOf(error) === "ENOENT") throw new NotAvailable();
    if (codeOf(error) !== "EEXIST") throw error;
  }
}

async function keepOnlyTheLast(folder: string) {
  const copies = (await readdir(folder)).filter((name) => COPY_NAME.test(name)).sort();
  for (const name of copies.slice(0, -MOST_COPIES)) await rm(join(folder, name), { force: true });
}

async function answersInTime<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const tooSlow = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new TooSlow()), LONGEST_WAIT);
  });
  try {
    return await Promise.race([work, tooSlow]);
  } finally {
    clearTimeout(timer);
  }
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function isFull(error: unknown): boolean {
  const isSqliteFull = error instanceof Error && "errcode" in error && error.errcode === 13;
  return isSqliteFull || codeOf(error) === "ENOSPC" || codeOf(error) === "EDQUOT";
}

function whyNotInGoogleDrive(error: unknown): string {
  if (error instanceof NotAvailable) return "Google Drive isn't available";
  if (error instanceof TooSlow) return "Google Drive isn't answering";
  if (codeOf(error) === "EPERM" || codeOf(error) === "EACCES") return "the app isn't allowed to use Google Drive";
  if (isFull(error)) return "the disk is full";
  return "the copy couldn't be saved in Google Drive";
}

/** The day on this laptop's clock. */
function dayOf(date: Date): string {
  const twoDigits = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

/** Every backup there is, newest first. */
export function listBackups({ googleDrive, laptopFolder }: BackupPlaces): Copy[] {
  const copiesIn = (folder: string, place: Copy["place"]): Copy[] => {
    if (!isFolder(folder)) return [];
    return readdirSync(folder).flatMap((name) => {
      const day = COPY_NAME.exec(name)?.[1];
      return day ? [{ file: join(folder, name), day, place }] : [];
    });
  };
  const drive = googleDrive();
  return [
    ...(drive ? copiesIn(join(drive, FOLDER_IN_GOOGLE_DRIVE), "Google Drive") : []),
    ...copiesIn(laptopFolder, "this laptop"),
  ].sort((a, b) => b.day.localeCompare(a.day));
}
