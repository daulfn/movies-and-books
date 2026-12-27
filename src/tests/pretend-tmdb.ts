import { Tmdb } from "../server/tmdb.ts";

// A pretend TMDB. The app's own TMDB code talks to it, so that's tested too.
// No test needs the internet or the real key.

export interface Entry {
  kind?: "movie" | "tv";
  id: number;
  title: string;
  originalTitle?: string;
  /** What else TMDB says it's called. */
  otherTitles?: string[];
  year?: number;
  genres?: string[];
  popularity?: number;
  adult?: boolean;
  hasPoster?: boolean;
  /** By country code, and by how it's offered, as TMDB says it. */
  services?: Record<string, Partial<Record<"flatrate" | "free" | "ads" | "rent" | "buy", string[]>>>;
}

export class PretendTmdb {
  entries: Entry[] = [];
  /** "never answers": until the app stops. "broken": it answers with an error. "unreadable": with something that isn't an answer. */
  state: "works" | "unreachable" | "never answers" | "broken" | "unreadable" = "works";
  /** How many more times it says there are too many searches. */
  timesBusy = 0;
  /** How many seconds it asks the app to wait when there are too many searches. */
  retryAfter: number | null = null;
  key: string | null = "pretend.tmdb.key";
  /** The titles it was asked for, and the movies it was asked about, e.g. "movie/949". */
  asked: string[] = [];
  /** The posters it was asked for, e.g. "/949.jpg". */
  picturesAsked: string[] = [];
  /** Whether its pictures can be loaded. They're on another server than the rest. */
  pictures: "work" | "unreachable" | "not found" | "not a picture" = "work";
  /** Goes up when TMDB has a new picture at the same address. */
  edition = 1;
  /** How long the app waited, in milliseconds, each time it was too busy. */
  waits: number[] = [];
  /** The most requests that waited their turn while it was answering another one. */
  mostWaiting = 0;
  /** Holds back the app while it waits, until `goOn` is called. */
  isHeld = false;
  goOn: () => void = () => undefined;

  /** What the app uses to talk to it. Each start of the app has its own. */
  connect(): Tmdb {
    const client: Tmdb = new Tmdb({
      send: (url, init) => {
        this.mostWaiting = Math.max(this.mostWaiting, client.waiting);
        return this.#answer(new URL(String(url)), init!);
      },
      readKey: async () => this.key,
      wait: async (milliseconds) => {
        // Shorter waits only keep the app under 10 requests a second.
        if (milliseconds < 1_000) return;
        this.waits.push(milliseconds);
        if (this.isHeld) await new Promise<void>((resolve) => (this.goOn = resolve));
      },
    });
    return client;
  }

  /** What's in a poster. Not a real picture, but the app only passes it on. */
  picture = (poster: string) => `picture ${this.edition} of ${poster}`;

  async #answer(url: URL, init: RequestInit): Promise<Response> {
    return url.host === "image.tmdb.org" ? this.#answerPicture(url, init) : this.#answerQuestion(url, init);
  }

  #answerPicture({ pathname }: URL, { headers }: RequestInit): Response {
    const poster = pathname.replace("/t/p/w185", "");
    this.picturesAsked.push(poster);
    if (new Headers(headers).has("authorization")) throw new Error("The key isn't needed here, so it mustn't be sent.");
    if (this.state === "unreachable" || this.pictures === "unreachable") throw new TypeError("fetch failed");
    if (this.pictures === "not found") return new Response("Not found", { status: 404 });
    const type = this.pictures === "not a picture" ? "text/html" : "image/jpeg";
    return new Response(this.picture(poster), { headers: { "content-type": type } });
  }

  async #answerQuestion({ pathname, searchParams }: URL, { signal, headers }: RequestInit): Promise<Response> {
    const what = searchParams.get("query") ?? pathname.replace("/3/", "");
    this.asked.push(what);
    if (this.state === "unreachable") throw new TypeError("fetch failed");
    if (this.state === "never answers") {
      await new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
    }
    if (new Headers(headers).get("authorization") !== "Bearer pretend.tmdb.key") return new Response("{}", { status: 401 });
    if (this.timesBusy > 0) {
      this.timesBusy--;
      const headers: HeadersInit = this.retryAfter === null ? {} : { "retry-after": String(this.retryAfter) };
      return new Response("{}", { status: 429, headers });
    }
    if (this.state === "broken") return new Response("{}", { status: 500 });
    if (this.state === "unreadable") return new Response("<html>Sorry</html>");
    if (pathname === "/3/search/multi") {
      const withAdult = searchParams.get("include_adult") === "true";
      const results = this.entries
        .filter((entry) => isFoundBy(entry, what) && (withAdult || !entry.adult))
        .slice(0, 20)
        .map(summary);
      return Response.json({ results: [...results, { id: 1, media_type: "person", name: what }] });
    }
    const [, only] = /^\/3\/search\/(movie|tv)$/.exec(pathname) ?? [];
    if (only) {
      // Like the real one, it doesn't say what kind each is.
      const year = Number(searchParams.get(only === "movie" ? "primary_release_year" : "first_air_date_year"));
      const results = this.entries
        .filter((entry) => (entry.kind ?? "movie") === only && entry.year === year && isFoundBy(entry, what))
        .slice(0, 20)
        .map((entry) => ({ ...summary(entry), media_type: undefined }));
      return Response.json({ results });
    }
    const [, movie] = /^(.*)\/alternative_titles$/.exec(what) ?? [];
    if (movie) {
      const titles = this.entries.find(({ kind = "movie", id }) => movie === `${kind}/${id}`)?.otherTitles ?? [];
      const all = titles.map((title) => ({ iso_3166_1: "US", title, type: "" }));
      return Response.json(movie.startsWith("tv/") ? { results: all } : { titles: all });
    }
    const entry = this.entries.find(({ kind = "movie", id }) => what === `${kind}/${id}`);
    if (!entry) return new Response("{}", { status: 404 });
    return Response.json({
      ...summary(entry),
      genres: (entry.genres ?? []).map((name, id) => ({ id, name })),
      "watch/providers": {
        results: Object.fromEntries(
          Object.entries(entry.services ?? {}).map(([country, ways]) => [
            country,
            Object.fromEntries(
              Object.entries(ways).map(([way, names]) => [way, names.map((provider_name) => ({ provider_name }))]),
            ),
          ]),
        ),
      },
    });
  }
}

/** Like the real one: every word I typed has to be the beginning of a word in the title. */
function isFoundBy({ title, originalTitle = "", otherTitles = [] }: Entry, typed: string): boolean {
  const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const inTitle = words([title, originalTitle, ...otherTitles].join(" "));
  return words(typed).every((word) => inTitle.some((other) => other.startsWith(word)));
}

function summary({ kind = "movie", id, title, originalTitle = title, year, popularity = 1, hasPoster = true }: Entry) {
  const date = year === undefined ? "" : `${year}-06-01`;
  const names = kind === "movie"
    ? { title, original_title: originalTitle, release_date: date }
    : { name: title, original_name: originalTitle, first_air_date: date };
  return { id, media_type: kind, poster_path: hasPoster ? `/${id}.jpg` : null, popularity, ...names };
}

export const HEAT: Entry = {
  id: 949, title: "Heat", year: 1995, genres: ["Crime", "Drama", "Thriller"],
  services: { GB: { flatrate: ["Netflix"], rent: ["Apple TV"], buy: ["Sky Store"] } },
};
/** With a second match, the app asks which one I mean. */
export const HEAT_1986: Entry = { id: 22649, title: "Heat", year: 1986, genres: ["Action"] };
export const CASINO: Entry = { id: 524, title: "Casino", year: 1995, genres: ["Drama", "Crime"] };
export const CASINO_ROYALE: Entry = { id: 36557, title: "Casino Royale", year: 2006, genres: ["Action"] };
export const OPPENHEIMER: Entry = { id: 872585, title: "Oppenheimer", year: 2023, genres: ["Drama", "History"] };
/** Its other matches: one with the same title, and one from the same year. */
export const OTHER_OPPENHEIMERS: Entry[] = [
  { kind: "tv", id: 5834, title: "Oppenheimer", year: 1980, genres: ["Drama"] },
  { id: 1, title: "Oppenheimer: The Real Story", year: 2023, genres: ["Documentary"] },
];
export const LITTLE_WOMEN_2019: Entry = { id: 331482, title: "Little Women", year: 2019, genres: ["Drama", "Romance"] };
export const LITTLE_WOMEN_1994: Entry = { id: 9587, title: "Little Women", year: 1994, genres: ["Drama"] };
export const BUDAPEST: Entry = { id: 120467, title: "The Grand Budapest Hotel", year: 2014, genres: ["Comedy"] };
export const DARK: Entry = { kind: "tv", id: 70523, title: "Dark", year: 2017, genres: ["Drama", "Mystery"] };
export const DUNE: Entry = {
  id: 438631, title: "Dune", year: 2021, genres: ["Science Fiction"], services: { GB: { rent: ["Apple TV"] } },
};
