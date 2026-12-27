// Small rules that both the browser screen and the background program need.

import type { Item, Place, TmdbDetails, Type } from "./types.ts";

/** CON-10: the most characters each field can have. */
export const LIMITS = { title: 300, recommender: 100, genre: 100, link: 2_000, notes: 10_000 } as const;

const PLURALS: Record<keyof typeof LIMITS, string> = {
  title: "Titles",
  recommender: "Recommenders",
  genre: "Genres",
  link: "Links",
  notes: "Notes",
};

export function hasLimit(field: string): field is keyof typeof LIMITS {
  return Object.hasOwn(LIMITS, field);
}

/** Cuts text to the field's limit. Counts whole characters, so an emoji is never cut in half. */
export function cutToLimit(field: string, text: string): string {
  if (!hasLimit(field) || text.length <= LIMITS[field]) return text;
  return Array.from(text).slice(0, LIMITS[field]).join("");
}

export function limitMessage(field: keyof typeof LIMITS): string {
  return `${PLURALS[field]} can be up to ${LIMITS[field].toLocaleString("en-GB")} characters. The rest was cut.`;
}

/** The list with one item moved. Unchanged if the item, or the one to put it next to, isn't on it. */
export function withMoved<T extends { id: number }>(list: T[], id: number, place: Place): T[] {
  const item = list.find((other) => other.id === id);
  const others = list.filter((other) => other.id !== id);
  if (!item) return list;
  if (place === "top") return [item, ...others];
  if (place === "bottom") return [...others, item];
  const target = others.findIndex((other) => other.id === place.of);
  if (target === -1) return list;
  return others.toSpliced(place.side === "below" ? target + 1 : target, 0, item);
}

export const FUTURE_YEAR_QUESTION = "This year is in the future. Are you sure?";

export function isWholeNumber(text: string): boolean {
  return /^-?\d+$/.test(text.trim());
}

export function isFutureYear(year: string, now: Date): boolean {
  return isWholeNumber(year) && Number(year) > now.getFullYear();
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
  "December",
];

/** "2026-12-20", from a calendar or from Claude, as it's saved and shown: "20 December 2026". Other text stays as it is. */
export function longDay(text: string): string {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim()) ?? [];
  return year && isDay(text.trim()) ? `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}` : text;
}

/** The other way round, for the calendar. Empty for a rough date such as "in May". */
export function calendarDay(text: string): string {
  const [, day, month, year] = /^(\d{1,2}) ([A-Z][a-z]+) (\d{4})$/.exec(text.trim()) ?? [];
  const number = MONTHS.indexOf(month ?? "") + 1;
  const calendar = `${year}-${String(number).padStart(2, "0")}-${day?.padStart(2, "0")}`;
  return number > 0 && isDay(calendar) ? calendar : "";
}

/** Not, say, 30 February. */
function isDay(calendar: string): boolean {
  const date = new Date(`${calendar}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(calendar);
}

/** My countries, in the order they show (REQ-WATCH-1). */
export const MY_COUNTRIES = ["GB", "ES", "BG"];

/** What's known about an item that hasn't been looked up in TMDB. */
export function nothingFromTmdb(type: Type): TmdbDetails {
  return {
    label: type === "Movie" ? "not checked yet" : null,
    match: null, year: "", genre: "", checked: null, whereToWatch: [], couldntUpdate: false,
  };
}

/** The year or genre to show: mine or Claude's if there is one, otherwise TMDB's (REQ-TITLE-14). */
export function shown(
  item: Item, field: "year" | "genre",
): { text: string; from: "from TMDB" | "added by me" | "suggested by Claude" } {
  if (!item[field]) return { text: item.tmdb[field], from: "from TMDB" };
  return { text: item[field], from: field === "year" && item.isYearSuggested ? "suggested by Claude" : "added by me" };
}
