// Small rules that both the browser screen and the background program need.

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

export const FUTURE_YEAR_QUESTION = "This year is in the future. Are you sure?";

export function isWholeNumber(text: string): boolean {
  return /^-?\d+$/.test(text.trim());
}

export function isFutureYear(year: string, now: Date): boolean {
  return isWholeNumber(year) && Number(year) > now.getFullYear();
}
