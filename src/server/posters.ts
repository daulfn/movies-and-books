import { mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** TMDB's address for a poster, e.g. "/abc.jpg". It's the name of the saved picture too. */
const POSTER = /^\/[\w-]+\.(jpg|jpeg|png|webp)$/;

export function isPoster(text: string): boolean {
  return POSTER.test(text);
}

/**
 * The posters saved on my laptop, in a folder next to my list (REQ-TITLE-18).
 * They aren't in the list itself, so the backups stay small.
 */
export class Posters {
  readonly #folder: string;
  /** Every saved poster, and when it was loaded from TMDB. */
  readonly #saved: Map<string, Date>;

  constructor(folder: string) {
    this.#folder = folder;
    this.#saved = new Map(savedIn(folder));
  }

  isSaved(poster: string): boolean {
    return this.#saved.has(poster);
  }

  isSavedSince(poster: string, day: Date): boolean {
    const saved = this.#saved.get(poster);
    return saved !== undefined && saved >= day;
  }

  /** The new picture replaces the old one only once it's complete. */
  save(poster: string, picture: Uint8Array, now: Date) {
    const file = this.#file(poster);
    mkdirSync(this.#folder, { recursive: true });
    try {
      writeFileSync(`${file}.unfinished`, picture);
      utimesSync(`${file}.unfinished`, now, now);
      renameSync(`${file}.unfinished`, file);
    } catch (error) {
      rmSync(`${file}.unfinished`, { force: true });
      throw error;
    }
    this.#saved.set(poster, now);
  }

  /** Null if it isn't saved. If its file is gone, it's loaded again the next time I use my list. */
  async read(poster: string): Promise<Buffer | null> {
    if (!this.#saved.has(poster)) return null;
    try {
      return await readFile(this.#file(poster));
    } catch {
      this.#saved.delete(poster);
      return null;
    }
  }

  removeUnless(isNeeded: (poster: string) => boolean) {
    for (const poster of [...this.#saved.keys()].filter((one) => !isNeeded(one))) {
      rmSync(this.#file(poster), { force: true });
      this.#saved.delete(poster);
    }
  }

  #file(poster: string): string {
    return join(this.#folder, poster.slice(1));
  }
}

function savedIn(folder: string): [string, Date][] {
  try {
    return readdirSync(folder)
      .map((name) => `/${name}`)
      .filter(isPoster)
      .map((poster) => [poster, statSync(join(folder, poster)).mtime]);
  } catch {
    // Most likely there's no folder yet. Either way, they can all be loaded again.
    return [];
  }
}
