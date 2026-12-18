import type { DatabaseSync } from "node:sqlite";
import {
  cutToLimit, FUTURE_YEAR_QUESTION, hasLimit, isFutureYear, isWholeNumber, limitMessage,
} from "../shared/rules.ts";
import type {
  ConfirmableQuestion, Direction, DoneExtras, EditableField, Item, ListName, Lists, NewItem, Outcome, Type,
  WouldRecommend,
} from "../shared/types.ts";

const COLUMNS: Record<EditableField, string> = {
  title: "title",
  type: "type",
  year: "year",
  genre: "genre",
  recommender: "recommender",
  link: "link",
  notes: "notes",
  dateWatchedRead: "date_watched_read",
  rating: "rating",
  wouldRecommend: "would_recommend",
};

const TITLE_NEEDED = "A title is needed.";
const RATING_REFUSED = "The rating must be 1 to 5.";
const YEAR_NOT_A_NUMBER = "The year isn’t a whole number. It’s saved as you typed it.";

const MOST_TIMES_ASKED = 2;

interface Row extends Item {
  isDone: 0 | 1;
  position: number;
  timesAsked: number;
}

export class NoSuchItem extends Error {}

/** Everything that can be done to my list. All the rules are here, so every way in follows them. */
export class MyList {
  readonly #database: DatabaseSync;
  readonly #now: () => Date;

  constructor(database: DatabaseSync, now: () => Date = () => new Date()) {
    this.#database = database;
    this.#now = now;
  }

  lists(): Lists {
    const items = this.#rows().map(({ isDone, position: _position, timesAsked: _timesAsked, ...item }) => ({
      isDone,
      item,
    }));
    return {
      toWatchRead: items.filter(({ isDone }) => !isDone).map(({ item }) => item),
      done: items.filter(({ isDone }) => isDone).map(({ item }) => item),
    };
  }

  /**
   * Adds the item at once, even if it's a duplicate or has no recommender, so
   * it isn't lost if the questions are never answered (REQ-ADD-2).
   */
  add(newItem: NewItem, confirmed: ConfirmableQuestion[] = []): Outcome {
    return this.#change(() => {
      const messages: string[] = [];
      const clean = (field: EditableField, text = "") => this.#clean(field, text, messages);

      const title = clean("title", newItem.title);
      if (!title) return this.#refused(TITLE_NEEDED);
      const year = clean("year", newItem.year);
      if (isFutureYear(year, this.#now()) && !confirmed.includes("future year")) return this.#futureYear();

      const type = newItem.type ?? "Movie";
      const recommender = clean("recommender", newItem.recommender);
      const duplicates = this.#duplicates(title, type);
      const askWhoRecommended = !recommender;
      const { lastInsertRowid } = this.#database
        .prepare(
          `INSERT INTO items (title, type, year, genre, recommender, link, notes, date_added, position, times_asked)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          title, type, year, clean("genre", newItem.genre), recommender, clean("link", newItem.link),
          clean("notes", newItem.notes), this.#now().toISOString(), this.#bottom(), askWhoRecommended ? 1 : 0,
        );
      return {
        ...this.#saved(Number(lastInsertRowid), messages),
        askWhoRecommended,
        duplicateQuestion: duplicates.length > 0 ? duplicateQuestion(duplicates, "add it") : null,
      };
    });
  }

  edit(id: number, field: EditableField, text: string, confirmed: ConfirmableQuestion[] = []): Outcome {
    return this.#change(() => {
      const row = this.#row(id);
      const messages: string[] = [];
      let value: string | number | null = this.#clean(field, text, messages);

      if (field === "title" && !value) return this.#refused(TITLE_NEEDED);
      if (field === "rating") {
        const rating = parseRating(text);
        if (rating === "refused") return this.#refused(RATING_REFUSED);
        value = rating;
      }
      if (value === row[field]) return this.#saved(id, messages);

      if (field === "year" && isFutureYear(text, this.#now()) && !confirmed.includes("future year")) {
        return this.#futureYear();
      }
      if ((field === "title" || field === "type") && !confirmed.includes("duplicate")) {
        const after = { title: row.title, type: row.type, [field]: value };
        const matchedAlready = isSame(after, row);
        const duplicates = matchedAlready ? [] : this.#duplicates(after.title, after.type, id);
        if (duplicates.length > 0) return this.#duplicateQuestion(duplicates, "change it");
      }
      this.#database.prepare(`UPDATE items SET ${COLUMNS[field]} = ? WHERE id = ?`).run(value, id);
      return this.#saved(id, messages);
    });
  }

  markDone(id: number, extras: DoneExtras): Outcome {
    return this.#change(() => {
      const row = this.#row(id);
      const messages: string[] = [];
      let rating = parseRating(extras.rating);
      if (rating === "refused") {
        messages.push(RATING_REFUSED);
        rating = row.rating;
      }
      const askWhoRecommended = !row.recommender && row.timesAsked < MOST_TIMES_ASKED;
      this.#database
        .prepare(
          `UPDATE items SET is_done = 1, position = ?, times_asked = ?,
             date_watched_read = ?, rating = ?, would_recommend = ? WHERE id = ?`,
        )
        .run(
          row.isDone ? row.position : this.#bottom(), row.timesAsked + (askWhoRecommended ? 1 : 0),
          extras.dateWatchedRead, rating, extras.wouldRecommend, id,
        );
      return { ...this.#saved(id, messages), askWhoRecommended };
    });
  }

  /** Moves a done item to the bottom of To watch / read. It keeps its date, rating and "would recommend". */
  moveBack(id: number, confirmed: ConfirmableQuestion[] = []): Outcome {
    return this.#change(() => {
      const row = this.#row(id);
      if (!row.isDone) return this.#saved(id);
      const duplicates = confirmed.includes("duplicate") ? [] : this.#duplicates(row.title, row.type, id);
      if (duplicates.length > 0) return this.#duplicateQuestion(duplicates, "move it back");
      this.#database.prepare("UPDATE items SET is_done = 0, position = ? WHERE id = ?").run(this.#bottom(), id);
      return this.#saved(id);
    });
  }

  /** Moves an item on To watch / read, using the saved order. */
  move(id: number, direction: Direction): Outcome {
    return this.#change(() => {
      const row = this.#row(id);
      const order = this.#rows().filter(({ isDone }) => !isDone);
      const index = order.findIndex((other) => other.id === id);
      const target = order[{ up: index - 1, down: index + 1, top: 0 }[direction]];
      if (row.isDone || !target || target.id === id) return this.#saved(id);

      const setPosition = this.#database.prepare("UPDATE items SET position = ? WHERE id = ?");
      if (direction === "top") {
        setPosition.run(target.position - 1, id);
      } else {
        setPosition.run(target.position, id);
        setPosition.run(row.position, target.id);
      }
      return this.#saved(id);
    });
  }

  delete(id: number): Outcome {
    return this.#change(() => {
      this.#row(id);
      this.#database.prepare("DELETE FROM items WHERE id = ?").run(id);
      return this.#saved(id);
    });
  }

  /** Makes the whole change or, if anything fails (such as a full disk), none of it. */
  #change(make: () => Outcome): Outcome {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const outcome = make();
      this.#database.exec("COMMIT");
      return outcome;
    } catch (error) {
      // After some errors, SQLite has already rolled back by itself.
      if (this.#database.isTransaction) this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  #rows(): Row[] {
    const rows = this.#database
      .prepare(
        `SELECT id, title, type, year, genre, recommender, link, notes, date_watched_read AS dateWatchedRead,
           rating, would_recommend AS wouldRecommend, date_added AS dateAdded,
           is_done AS isDone, position, times_asked AS timesAsked
         FROM items ORDER BY position`,
      )
      .all();
    return rows as unknown as Row[];
  }

  #row(id: number): Row {
    const row = this.#rows().find((candidate) => candidate.id === id);
    if (!row) throw new NoSuchItem();
    return row;
  }

  /** The position after every other item, on either list. */
  #bottom(): number {
    const row = this.#database.prepare("SELECT coalesce(max(position), 0) + 1 AS bottom FROM items").get();
    return Number(row!.bottom);
  }

  #duplicates(title: string, type: Type, exceptId?: number): Row[] {
    return this.#rows().filter((row) => row.id !== exceptId && isSame(row, { title, type }));
  }

  /** Tidies what I typed into what gets saved, and adds any warnings to `messages`. */
  #clean(field: EditableField, text: string, messages: string[]): string {
    const trimmed = field === "title" ? text.trim() : text;
    const cut = cutToLimit(field, trimmed);
    if (cut !== trimmed && hasLimit(field)) messages.push(limitMessage(field));
    if (field === "title") return cut.trimEnd();
    if (field === "recommender" && !cut.trim()) return "";
    if (field === "year" && cut.trim() && !isWholeNumber(cut)) messages.push(YEAR_NOT_A_NUMBER);
    return cut;
  }

  #saved(itemId: number, messages: string[] = []) {
    return {
      result: "saved" as const, itemId, messages, askWhoRecommended: false, duplicateQuestion: null,
      lists: this.lists(),
    };
  }

  #refused(message: string): Outcome {
    return { result: "refused", messages: [message], lists: this.lists() };
  }

  #futureYear(): Outcome {
    return { result: "question", about: "future year", question: FUTURE_YEAR_QUESTION, lists: this.lists() };
  }

  #duplicateQuestion(duplicates: Row[], change: string): Outcome {
    return {
      result: "question", about: "duplicate", question: duplicateQuestion(duplicates, change), lists: this.lists(),
    };
  }
}

/** The same title and type. Capitals don't matter, in any alphabet. */
function isSame(a: { title: string; type: Type }, b: { title: string; type: Type }): boolean {
  const plain = (title: string) => title.normalize("NFC").toLowerCase();
  return a.type === b.type && plain(a.title) === plain(b.title);
}

function duplicateQuestion(duplicates: Row[], change: string): string {
  const places = new Set<ListName>(duplicates.map(({ isDone }) => (isDone ? "Done" : "To watch / read")));
  return `“${duplicates[0]!.title}” is already on ${[...places].join(" and ")}. Do you still want to ${change}?`;
}

function parseRating(text: string): number | null | "refused" {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return /^[1-5]$/.test(trimmed) ? Number(trimmed) : "refused";
}

export function isWouldRecommend(value: unknown): value is WouldRecommend {
  return value === "" || value === "Yes" || value === "No";
}
