import { Tmdb } from "../server/tmdb.ts";

// A pretend TMDB. The app's own TMDB code talks to it, so that's tested too.
// No test needs the internet or the real key.

export interface Entry {
  kind?: "movie" | "tv";
  id: number;
  title: string;
  originalTitle?: string;
  year?: number;
  genres?: string[];
  popularity?: number;
  /** By country code, and by how it's offered, as TMDB says it. */
  services?: Record<string, Partial<Record<"flatrate" | "free" | "ads" | "rent" | "buy", string[]>>>;
}

export class PretendTmdb {
  entries: Entry[] = [];
  /** "never answers": until the app stops. */
  state: "works" | "unreachable" | "never answers" = "works";
  /** How many more times it says there are too many searches. */
  timesBusy = 0;
  key: string | null = "pretend.tmdb.key";
  /** The titles it was asked for, and the movies it was asked about, e.g. "movie/949". */
  asked: string[] = [];
  /** How long the app waited, in milliseconds, each time it was too busy. */
  waits: number[] = [];
  /** Holds back the app while it waits, until `goOn` is called. */
  isHeld = false;
  goOn: () => void = () => undefined;

  /** What the app uses to talk to it. Each start of the app has its own. */
  connect(): Tmdb {
    return new Tmdb({
      send: (url, init) => this.#answer(new URL(String(url)), init!),
      readKey: async () => this.key,
      wait: async (milliseconds) => {
        // Shorter waits only keep the app under 10 requests a second.
        if (milliseconds < 1_000) return;
        this.waits.push(milliseconds);
        if (this.isHeld) await new Promise<void>((resolve) => (this.goOn = resolve));
      },
    });
  }

  async #answer({ pathname, searchParams }: URL, { signal, headers }: RequestInit): Promise<Response> {
    const what = searchParams.get("query") ?? pathname.replace("/3/", "");
    this.asked.push(what);
    if (this.state === "unreachable") throw new TypeError("fetch failed");
    if (this.state === "never answers") {
      await new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
    }
    if (new Headers(headers).get("authorization") !== "Bearer pretend.tmdb.key") return new Response("{}", { status: 401 });
    if (this.timesBusy > 0) {
      this.timesBusy--;
      return new Response("{}", { status: 429 });
    }
    if (pathname === "/3/search/multi") {
      const results = this.entries.filter((entry) => isFoundBy(entry, what)).map(summary);
      return Response.json({ results: [...results, { id: 1, media_type: "person", name: what }] });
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
function isFoundBy({ title, originalTitle = "" }: Entry, typed: string): boolean {
  const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const inTitle = words(`${title} ${originalTitle}`);
  return words(typed).every((word) => inTitle.some((other) => other.startsWith(word)));
}

function summary({ kind = "movie", id, title, originalTitle = title, year, popularity = 1 }: Entry) {
  const date = year === undefined ? "" : `${year}-06-01`;
  const names = kind === "movie"
    ? { title, original_title: originalTitle, release_date: date }
    : { name: title, original_name: originalTitle, first_air_date: date };
  return { id, media_type: kind, poster_path: `/${id}.jpg`, popularity, ...names };
}

export const HEAT: Entry = {
  id: 949, title: "Heat", year: 1995, genres: ["Crime", "Drama", "Thriller"],
  services: { GB: { flatrate: ["Netflix"], rent: ["Apple TV"], buy: ["Sky Store"] } },
};
export const CASINO: Entry = { id: 524, title: "Casino", year: 1995, genres: ["Drama", "Crime"] };
export const LITTLE_WOMEN_2019: Entry = { id: 331482, title: "Little Women", year: 2019, genres: ["Drama", "Romance"] };
export const LITTLE_WOMEN_1994: Entry = { id: 9587, title: "Little Women", year: 1994, genres: ["Drama"] };
export const BUDAPEST: Entry = { id: 120467, title: "The Grand Budapest Hotel", year: 2014, genres: ["Comedy"] };
export const DARK: Entry = { kind: "tv", id: 70523, title: "Dark", year: 2017, genres: ["Drama", "Mystery"] };
export const DUNE: Entry = {
  id: 438631, title: "Dune", year: 2021, genres: ["Science Fiction"], services: { GB: { rent: ["Apple TV"] } },
};
