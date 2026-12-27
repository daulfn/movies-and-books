import type { Found } from "../shared/types.ts";

/** REQ-TITLE-3. TMDB gives 20 at a time, but the second try searches several times. */
const MOST_MATCHES = 20;

/** The same without capitals, accents and punctuation: "spider man" and "spiderman" are both "Spider-Man". */
export function isSameTitle(a: string, b: string): boolean {
  return ["", " "].some((instead) => {
    const [mine, theirs] = [a, b].map((title) => simple(title, instead));
    return mine !== "" && mine === theirs;
  });
}

/** How many times as popular as each of the others one has to be, for the app to pick it. */
const CLEARLY_MORE_POPULAR = 10;

/** The only one, or the one that's far more popular than all the others. Otherwise null, and I pick. */
export function clearlyTheOne(matches: Found[]): Found | null {
  const [first, second] = matches.toSorted((a, b) => b.popularity - a.popularity);
  if (!first || !second) return first ?? null;
  return first.popularity > 0 && first.popularity >= second.popularity * CLEARLY_MORE_POPULAR ? first : null;
}

type Search = (title: string) => Promise<Found[]>;

/** `isGuess`: TMDB found nothing for what I typed, but these are spelled almost the same. */
export async function findMatches(typed: string, search: Search): Promise<{ matches: Found[]; isGuess: boolean }> {
  const exact = await search(typed);
  // "Heat" before "WWE Heat". Otherwise, TMDB's own order.
  const isExact = ({ title, originalTitle }: Found) => [title, originalTitle].some((name) => plain(name) === plain(typed));
  const closest = exact.toSorted((a, b) => Number(isExact(b)) - Number(isExact(a)));
  return exact.length > 0 ? { matches: closest.slice(0, MOST_MATCHES), isGuess: false } : { matches: await secondTry(typed, search), isGuess: true };
}

// REQ-TITLE-1: when TMDB finds nothing for what I typed, search with parts of
// it, and keep only titles spelled almost the same. At most 9 more searches.

const MOST_WORDS_LEFT_OUT = 6;
const SHORTEST_START = 3;
/** One different letter for each 5 is still almost the same. */
const LETTERS_FOR_ONE_MISTAKE = 5;

async function secondTry(typed: string, search: Search): Promise<Found[]> {
  for (const parts of [leavingOutAWord(typed), startsOfLongestWord(typed)]) {
    const found = new Map<string, Found>();
    for (const part of parts) {
      for (const one of await search(part)) {
        if (isAlmost(one, typed)) found.set(`${one.kind} ${one.id}`, one);
      }
    }
    if (found.size > 0) return [...found.values()].sort((a, b) => b.popularity - a.popularity).slice(0, MOST_MATCHES);
  }
  return [];
}

function leavingOutAWord(typed: string): string[] {
  const words = typed.trim().split(/\s+/);
  if (words.length < 2) return [];
  const longestFirst = words.map((_, index) => index).sort((a, b) => words[b]!.length - words[a]!.length);
  const without = longestFirst.slice(0, MOST_WORDS_LEFT_OUT).map((index) => words.toSpliced(index, 1).join(" "));
  return [...new Set(without)];
}

/** Shorter and shorter, to stop before the mistake. */
function startsOfLongestWord(typed: string): string[] {
  const letters = plain(typed).split(" ").map((word) => [...word]).sort((a, b) => b.length - a.length)[0] ?? [];
  const lengths = new Set([Math.ceil(letters.length * 0.7), Math.ceil(letters.length * 0.5), SHORTEST_START]);
  return [...lengths]
    .filter((length) => length >= SHORTEST_START && length < letters.length)
    .map((length) => letters.slice(0, length).join(""));
}

function isAlmost({ title, originalTitle }: Found, typed: string): boolean {
  const mine = [...plain(typed)];
  return [title, originalTitle].some((name) => {
    const theirs = [...plain(name)];
    const allowed = Math.max(1, Math.floor(Math.max(mine.length, theirs.length) / LETTERS_FOR_ONE_MISTAKE));
    return theirs.length > 0 && mistakes(mine, theirs) <= allowed;
  });
}

/** Without capitals, accents, punctuation, or "The" at the start. */
function plain(title: string): string {
  return simple(title).replace(/^(the|a|an) /, "");
}

/** Without capitals and accents, and with `instead` for each punctuation mark. */
function simple(title: string, instead = ""): string {
  return title
    .normalize("NFD")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, instead)
    .replace(/\s+/g, " ")
    .trim();
}

/** How many letters to change, add or remove to turn one into the other. */
function mistakes(a: string[], b: string[]): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  a.forEach((letter, row) => {
    const current = [row + 1];
    b.forEach((other, column) => {
      const change = previous[column]! + (letter === other ? 0 : 1);
      current.push(Math.min(change, previous[column + 1]! + 1, current[column]! + 1));
    });
    previous = current;
  });
  return previous[b.length]!;
}
