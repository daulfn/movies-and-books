import { setTimeout as sleep } from "node:timers/promises";
import type { Found, MatchId } from "../shared/types.ts";
import { isPoster } from "./posters.ts";
import { readTmdbKey } from "./tmdb-key.ts";

// Everything the app asks TMDB goes through here.

/** At most 10 requests a second. TMDB's own limit is around 40. */
const BETWEEN_REQUESTS = 100;
/** How long to wait, in milliseconds, each time TMDB says there are too many. */
const WAITS_WHEN_BUSY = [1_000, 2_000, 4_000, 8_000, 16_000];
/** About 30 seconds, also when TMDB asks for longer waits (REQ-TITLE-6). */
const LONGEST_WAIT_IN_ALL = WAITS_WHEN_BUSY.reduce((sum, wait) => sum + wait, 0);
const LONGEST_REQUEST = 10_000;
/** In bytes. TMDB's pictures of this size are around 20,000. */
const BIGGEST_PICTURE = 2_000_000;

/** Searches I just made aren't sent again. */
const SEARCHES_KEPT = 100;
const SEARCHES_KEPT_FOR = 5 * 60_000;

/** "busy": TMDB kept saying there are too many searches. "key": the key is missing or refused. */
export type Reason = "connection" | "busy" | "key";

export class Unreachable extends Error {
  readonly reason: Reason;
  constructor(reason: Reason) {
    super(`TMDB can't be reached: ${reason}`);
    this.reason = reason;
  }
}

/** The app is stopping, so nothing more is looked up or saved. */
export class Stopped extends Error {}

/** What TMDB says about one movie or TV show. */
export interface Details {
  title: string;
  year: string;
  genre: string;
  poster: string | null;
  /** Where to stream or rent it, by country code. */
  services: Record<string, string[]>;
}

interface Job {
  path: string;
  params: Record<string, string>;
  resolve(answer: Json): void;
  reject(error: unknown): void;
}

type Json = Record<string, unknown>;

interface Options {
  send?: typeof fetch;
  readKey?: () => Promise<string | null>;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<unknown>;
}

export class Tmdb {
  readonly #send: typeof fetch;
  readonly #readKey: () => Promise<string | null>;
  readonly #wait: (milliseconds: number, signal: AbortSignal) => Promise<unknown>;
  /** In the order they came. What the app checks by itself adds only one at a time, so what I add never waits long. */
  readonly #jobs: Job[] = [];
  readonly #searches = new Map<string, { found: Found[]; at: number }>();
  readonly #otherTitles = new Map<string, { titles: string[]; at: number }>();
  readonly #stopping = new AbortController();
  #key: string | null = null;
  #isWorking = false;
  #lastRequest = -Infinity;
  /** TMDB said there are too many searches, and the app is waiting to try again. */
  isBusy = false;

  constructor({
    send = (...args) => fetch(...args),
    readKey = () => readTmdbKey(),
    wait = (milliseconds, signal) => sleep(milliseconds, undefined, { signal }),
  }: Options = {}) {
    this.#send = send;
    this.#readKey = readKey;
    this.#wait = wait;
  }

  /** How many requests are waiting their turn. */
  get waiting(): number {
    return this.#jobs.length;
  }

  /** Movies and TV shows that match, best first. `fresh`: ask TMDB even if it was just asked. */
  search(title: string, fresh = false): Promise<Found[]> {
    return this.#search("search/multi", { query: title }, fresh, asFound);
  }

  /** The same, only from one year. A common title has far more matches than `search` gives. */
  async searchInYear(title: string, year: string): Promise<Found[]> {
    const movies = await this.#search(
      "search/movie", { query: title, primary_release_year: year }, false, (one) => asFound({ ...one, media_type: "movie" }),
    );
    const shows = await this.#search(
      "search/tv", { query: title, first_air_date_year: year }, false, (one) => asFound({ ...one, media_type: "tv" }),
    );
    return [...movies, ...shows];
  }

  async #search(
    path: string, params: Record<string, string>, fresh: boolean, read: (answer: Json) => Found[],
  ): Promise<Found[]> {
    const about = JSON.stringify([path, params]);
    const kept = this.#searches.get(about);
    if (kept && !fresh && performance.now() - kept.at < SEARCHES_KEPT_FOR) return kept.found;
    const answer = await this.#ask(path, { ...params, include_adult: "true", language: "en-US" });
    const found = list(answer.results).flatMap(read);
    this.#searches.delete(about);
    this.#searches.set(about, { found, at: performance.now() });
    if (this.#searches.size > SEARCHES_KEPT) this.#searches.delete(this.#searches.keys().next().value!);
    return found;
  }

  /** What else a movie is called, e.g. "Dune: Part One" for "Dune". */
  async otherTitles({ kind, id }: MatchId): Promise<string[]> {
    const path = `${kind}/${id}/alternative_titles`;
    const kept = this.#otherTitles.get(path);
    if (kept && performance.now() - kept.at < SEARCHES_KEPT_FOR) return kept.titles;
    const answer = await this.#ask(path, {});
    // TMDB calls the list something else for a TV show.
    const titles = list(kind === "movie" ? answer.titles : answer.results).map((one) => text(one.title)).filter(Boolean);
    this.#otherTitles.delete(path);
    this.#otherTitles.set(path, { titles, at: performance.now() });
    if (this.#otherTitles.size > SEARCHES_KEPT) this.#otherTitles.delete(this.#otherTitles.keys().next().value!);
    return titles;
  }

  async details({ kind, id }: MatchId): Promise<Details> {
    const params = { append_to_response: "watch/providers", language: "en-US" };
    const answer = await this.#ask(`${kind}/${id}`, params);
    const countries = json(json(answer["watch/providers"]).results);
    return {
      title: titleOf(answer),
      year: yearOf(answer),
      genre: list(answer.genres).map((genre) => text(genre.name)).filter(Boolean).join(", "),
      poster: isPoster(text(answer.poster_path)) ? text(answer.poster_path) : null,
      services: Object.fromEntries(Object.entries(countries).map(([code, offers]) => [code, servicesIn(json(offers))])),
    };
  }

  /**
   * A poster, or null if TMDB doesn't have the picture any more. Pictures are on
   * another server, which needs no key and isn't part of the limit on requests.
   */
  async picture(poster: string): Promise<Uint8Array | null> {
    try {
      const response = await this.#send(`https://image.tmdb.org/t/p/w185${poster}`, {
        signal: AbortSignal.any([this.#stopping.signal, AbortSignal.timeout(LONGEST_REQUEST)]),
      });
      if (response.status === 404) return null;
      const isPicture = response.ok && response.headers.get("content-type")?.startsWith("image/");
      const picture = isPicture ? new Uint8Array(await response.arrayBuffer()) : null;
      if (picture && picture.length > 0 && picture.length <= BIGGEST_PICTURE) return picture;
    } catch {
      // The same as an answer that isn't a picture.
    }
    throw this.#stopping.signal.aborted ? new Stopped() : new Unreachable("connection");
  }

  stop() {
    this.#stopping.abort();
    this.#rejectAll(new Stopped());
  }

  #ask(path: string, params: Record<string, string>): Promise<Json> {
    return new Promise((resolve, reject) => {
      if (this.#stopping.signal.aborted) return reject(new Stopped());
      this.#jobs.push({ path, params, resolve, reject });
      void this.#work();
    });
  }

  /** One request at a time. */
  async #work() {
    if (this.#isWorking) return;
    this.#isWorking = true;
    for (let job = this.#jobs.shift(); job; job = this.#jobs.shift()) {
      try {
        job.resolve(await this.#answer(job));
      } catch (error) {
        const failure = this.#stopping.signal.aborted ? new Stopped() : error;
        job.reject(failure);
        // The others would only wait just as long for the same answer.
        if (failure instanceof Stopped || (failure instanceof Unreachable && failure.reason !== "connection")) {
          this.#rejectAll(failure);
        }
      }
    }
    this.#isWorking = false;
  }

  #rejectAll(error: Error) {
    for (const job of this.#jobs.splice(0)) job.reject(error);
  }

  /** Sends one request. If TMDB says there are too many, waits and tries again, longer each time. */
  async #answer(job: Job): Promise<Json> {
    try {
      let left = LONGEST_WAIT_IN_ALL;
      for (let time = 0; ; time++) {
        const response = await this.#request(job);
        if (response.status !== 429) return await this.#read(response);
        if (left <= 0) throw new Unreachable("busy");
        const asked = Number(response.headers.get("retry-after")) * 1_000 || 0;
        const wait = Math.min(Math.max(WAITS_WHEN_BUSY[time] ?? 0, asked), left);
        left -= wait;
        this.isBusy = true;
        await this.#wait(wait, this.#stopping.signal);
      }
    } finally {
      this.isBusy = false;
    }
  }

  async #request({ path, params }: Job): Promise<Response> {
    this.#key ??= await this.#readKey();
    if (!this.#key) throw new Unreachable("key");
    const early = BETWEEN_REQUESTS - (performance.now() - this.#lastRequest);
    if (early > 0) await this.#wait(early, this.#stopping.signal);
    this.#lastRequest = performance.now();
    try {
      return await this.#send(`https://api.themoviedb.org/3/${path}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${this.#key}` },
        signal: AbortSignal.any([this.#stopping.signal, AbortSignal.timeout(LONGEST_REQUEST)]),
      });
    } catch {
      // Not passed on: the request it's about has the key in it.
      throw new Unreachable("connection");
    }
  }

  async #read(response: Response): Promise<Json> {
    if (response.status === 401) {
      // Read it again next time, in case I've saved another one.
      this.#key = null;
      throw new Unreachable("key");
    }
    if (!response.ok) throw new Unreachable("connection");
    try {
      return json(await response.json());
    } catch {
      throw new Unreachable("connection");
    }
  }
}

// --- Reading TMDB's answers ---

function json(value: unknown): Json {
  return typeof value === "object" && value !== null ? (value as Json) : {};
}

function list(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(json) : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const titleOf = (answer: Json) => text(answer.title) || text(answer.name);
/** For a TV show, the year it first aired. */
const yearOf = (answer: Json) => (text(answer.release_date) || text(answer.first_air_date)).slice(0, 4);

function asFound(answer: Json): Found[] {
  const { id, media_type: kind, poster_path: poster, popularity } = answer;
  const title = titleOf(answer);
  if ((kind !== "movie" && kind !== "tv") || typeof id !== "number" || !title) return [];
  return [{
    kind, id, title,
    originalTitle: text(answer.original_title) || text(answer.original_name),
    year: yearOf(answer),
    poster: typeof poster === "string" ? `https://image.tmdb.org/t/p/w92${poster}` : null,
    popularity: typeof popularity === "number" ? popularity : 0,
  }];
}

/** By subscription, free or to rent, together. Options to buy are left out (REQ-WATCH-2). */
function servicesIn(offers: Json): string[] {
  const names = ["flatrate", "free", "ads", "rent"].flatMap((way) => list(offers[way]).map((one) => text(one.provider_name).trim()));
  const all = new Set(names.filter(Boolean));
  // "Netflix Standard with Ads" adds nothing next to "Netflix", nor "BFI Player Amazon Channel" to "BFI Player".
  return [...all].filter((name) => {
    const plain = name.replace(/( Standard)? with Ads$| (Amazon|Apple TV) Channel$/i, "");
    return plain === name || !all.has(plain);
  });
}
