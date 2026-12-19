import type { DatabaseSync } from "node:sqlite";
import {
  cutToLimit, FUTURE_YEAR_QUESTION, hasLimit, isFutureYear, isWholeNumber, limitMessage,
  withMoved,
} from "../shared/rules.ts";
import type {
  ConfirmableQuestion, DoneExtras, EditableField, Item, ListName, Lists, NewItem, Outcome, Place, Type,
  UndoOutcome, Versions, WouldRecommend,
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

/** How many changes can be undone at all, from every tab together. Each tab remembers its last 100. */
const CHANGES_KEPT = 1_000;

interface Row extends Item {
  isDone: 0 | 1;
  position: number;
  timesAsked: number;
}

/** An item as it was before or after a change. `above`: the items above it on its list, from the top. */
interface Snapshot extends Row {
  above: number[];
}

type Kind = "add" | "edit" | "delete" | "move" | "mark done" | "move back";
type Touched = EditableField | "place";

interface Change {
  id: number;
  tab: string;
  itemId: number;
  kind: Kind;
  touched: Touched[];
  before: Snapshot | null;
  after: Snapshot | null;
}

/** Where a change comes from, and what it's based on. */
export interface From {
  tab?: string;
  /** The version, in that tab, of the field (or place) it changes. Left out: not checked. */
  version?: number;
}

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
      ...this.state(),
      toWatchRead: items.filter(({ isDone }) => !isDone).map(({ item }) => item),
      done: items.filter(({ isDone }) => isDone).map(({ item }) => item),
    };
  }

  state(): { listId: string; revision: number } {
    const { list_id, revision } = this.#database.prepare("SELECT list_id, revision FROM state").get()!;
    return { listId: String(list_id), revision: Number(revision) };
  }

  /**
   * Adds the item at once, even if it's a duplicate or has no recommender, so
   * it isn't lost if the questions are never answered (REQ-ADD-2).
   */
  add(newItem: NewItem, confirmed: ConfirmableQuestion[] = [], from: From = {}): Outcome {
    return this.#whole(() => {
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
      const id = Number(lastInsertRowid);
      const change = this.#record(from, "add", id, null, ["place"]);
      return {
        ...this.#saved(id, change, messages),
        askWhoRecommended,
        duplicateQuestion: duplicates.length > 0 ? duplicateQuestion(duplicates, "add it") : null,
      };
    });
  }

  /** `partOf`: the number of the change this belongs to, when it answers "Who recommended this?". */
  edit(
    id: number, field: EditableField, text: string, confirmed: ConfirmableQuestion[] = [], from: From = {},
    partOf?: number,
  ): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row) return this.#changedElsewhere(id);
      const messages: string[] = [];
      let value: string | number | null = this.#clean(field, text, messages);

      if (field === "title" && !value) return this.#refused(TITLE_NEEDED);
      if (field === "rating") {
        const rating = parseRating(text);
        if (rating === "refused") return this.#refused(RATING_REFUSED);
        value = rating;
      }
      if (value === row[field]) return this.#saved(id, null, messages);
      if (isOutOfDate(from, row, field)) return this.#changedElsewhere(id);

      if (field === "year" && isFutureYear(text, this.#now()) && !confirmed.includes("future year")) {
        return this.#futureYear();
      }
      if ((field === "title" || field === "type") && !confirmed.includes("duplicate")) {
        const after = { title: row.title, type: row.type, [field]: value };
        const matchedAlready = isSame(after, row);
        const duplicates = matchedAlready ? [] : this.#duplicates(after.title, after.type, id);
        if (duplicates.length > 0) return this.#duplicateQuestion(duplicates, "change it");
      }
      this.#set(id, field, value);
      const whole = partOf === undefined ? undefined : this.#changeNumbered(partOf);
      if (whole?.itemId === id && whole.tab === (from.tab ?? "")) {
        this.#addTo(whole, field);
        return this.#saved(id, whole.id, messages);
      }
      return this.#saved(id, this.#record(from, "edit", id, row, [field]), messages);
    });
  }

  markDone(id: number, extras: DoneExtras, from: From = {}): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row || isOutOfDate(from, row, "place")) return this.#changedElsewhere(id);
      const messages: string[] = [];
      let rating = parseRating(extras.rating);
      if (rating === "refused") {
        messages.push(RATING_REFUSED);
        rating = row.rating;
      }
      const askWhoRecommended = !row.recommender && row.timesAsked < MOST_TIMES_ASKED;
      const after = { dateWatchedRead: extras.dateWatchedRead, rating, wouldRecommend: extras.wouldRecommend };
      this.#database
        .prepare(
          `UPDATE items SET is_done = 1, position = ?, times_asked = ?,
             date_watched_read = ?, rating = ?, would_recommend = ? WHERE id = ?`,
        )
        .run(
          row.isDone ? row.position : this.#bottom(), row.timesAsked + (askWhoRecommended ? 1 : 0),
          after.dateWatchedRead, after.rating, after.wouldRecommend, id,
        );
      const touched = (["dateWatchedRead", "rating", "wouldRecommend"] as const)
        .filter((field) => after[field] !== row[field]);
      const change = this.#record(from, "mark done", id, row, ["place", ...touched]);
      return { ...this.#saved(id, change, messages), askWhoRecommended };
    });
  }

  /** Moves a done item to the bottom of To watch / read. It keeps its date, rating and "would recommend". */
  moveBack(id: number, confirmed: ConfirmableQuestion[] = [], from: From = {}): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row || isOutOfDate(from, row, "place")) return this.#changedElsewhere(id);
      if (!row.isDone) return this.#saved(id);
      const duplicates = confirmed.includes("duplicate") ? [] : this.#duplicates(row.title, row.type, id);
      if (duplicates.length > 0) return this.#duplicateQuestion(duplicates, "move it back");
      this.#database.prepare("UPDATE items SET is_done = 0, position = ? WHERE id = ?").run(this.#bottom(), id);
      return this.#saved(id, this.#record(from, "move back", id, row, ["place"]));
    });
  }

  /** Moves an item on To watch / read, using the saved order. */
  move(id: number, place: Place, from: From = {}): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row || row.isDone || isOutOfDate(from, row, "place")) return this.#changedElsewhere(id);
      const before = this.#rows().filter(({ isDone }) => !isDone);
      if (typeof place === "object" && !before.some((other) => other.id === place.of)) {
        return this.#changedElsewhere(place.of);
      }
      const after = withMoved(before, id, place);
      if (after.every((other, index) => other.id === before[index]!.id)) return this.#saved(id);
      this.#putInOrder(after);
      return this.#saved(id, this.#record(from, "move", id, row, ["place"]));
    });
  }

  delete(id: number, from: From = {}): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row || isOutOfDate(from, row, "place")) return this.#changedElsewhere(id);
      this.#database.prepare("DELETE FROM items WHERE id = ?").run(id);
      return this.#saved(id, this.#record(from, "delete", id, row, ["place"]));
    });
  }

  /**
   * Undoes the first of `changes` (newest first), all made in this tab. An undo
   * is a change like any other, with a number of its own, so undoing an undo is a redo.
   */
  undo(changes: number[], tab: string, isRedo = false): UndoOutcome {
    return this.#whole(() => {
      const [newest, ...earlier] = changes.map((id) => this.#changeNumbered(id));
      if (!newest || newest.tab !== tab) return { result: "nothing", lists: this.lists() };
      if (this.#canUndo(newest)) {
        const change = this.#undo(newest);
        const message = `${isRedo ? "Redid" : "Undid"}: ${WAS_DONE[newest.kind](titleOf(newest))}`;
        return { result: "undone", change, message, lists: this.lists() };
      }
      const verb = isRedo ? "redo" : "undo";
      const title = this.#snapshot(newest.itemId)?.title ?? titleOf(newest);
      const other = earlier.find((change) => change?.tab === tab && this.#canUndo(change));
      return {
        result: "blocked",
        message: `Can't ${verb} ${DOING[newest.kind](title)}: it was changed in another tab since.`,
        instead: other ? { change: other.id, label: insteadLabel(other, isRedo) } : null,
        lists: this.lists(),
      };
    });
  }

  /** Only if the item is still as this change left it. Other fields don't matter for an edit (REQ-EDIT-7). */
  #canUndo({ id, tab, itemId, kind, touched, after }: Change): boolean {
    const changedSince = this.#changes("item_id = ? AND id > ? AND tab <> ?", itemId, id, tab);
    if (changedSince.some((other) => kind !== "edit" || other.touched.some((field) => touched.includes(field)))) {
      return false;
    }
    const now = this.#snapshot(itemId);
    if (!now || !after) return !now && !after;
    return touched.every((field) => (field === "place" ? now.isDone === after.isDone : now[field] === after[field]));
  }

  #undo({ tab, itemId, kind, touched, before: target }: Change): number {
    const now = this.#snapshot(itemId);
    if (!target) {
      this.#database.prepare("DELETE FROM items WHERE id = ?").run(itemId);
    } else if (!now) {
      this.#database
        .prepare(
          `INSERT INTO items (id, title, type, year, genre, recommender, link, notes, date_watched_read, rating,
             would_recommend, date_added, is_done, position, times_asked, versions)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          itemId, target.title, target.type, target.year, target.genre, target.recommender, target.link, target.notes,
          target.dateWatchedRead, target.rating, target.wouldRecommend, target.dateAdded, target.isDone,
          this.#bottom(), target.timesAsked, JSON.stringify(target.versions),
        );
      this.#putBack(target);
    } else {
      for (const field of touched) if (field !== "place") this.#set(itemId, field, target[field]);
      if (touched.includes("place")) {
        this.#database
          .prepare("UPDATE items SET is_done = ?, times_asked = ? WHERE id = ?")
          .run(target.isDone, target.timesAsked, itemId);
        this.#putBack(target);
      }
    }
    return this.#record({ tab }, kind, itemId, now, touched);
  }

  /** Puts an item just below the nearest item that was above it and still is on that list, or at the top. */
  #putBack({ id, isDone, above }: Snapshot) {
    const list = this.#rows().filter((row) => row.isDone === isDone);
    const ids = new Set(list.map((row) => row.id));
    const nearest = above.findLast((other) => ids.has(other));
    this.#putInOrder(withMoved(list, id, nearest === undefined ? "top" : { side: "below", of: nearest }));
  }

  /** The same positions as before, handed out in the new order. */
  #putInOrder(rows: Row[]) {
    const positions = rows.map(({ position }) => position).sort((a, b) => a - b);
    const setPosition = this.#database.prepare("UPDATE items SET position = ? WHERE id = ?");
    rows.forEach((row, index) => {
      const position = positions[index]!;
      if (row.position !== position) setPosition.run(position, row.id);
    });
  }

  #set(id: number, field: EditableField, value: string | number | null) {
    this.#database.prepare(`UPDATE items SET ${COLUMNS[field]} = ? WHERE id = ?`).run(value, id);
  }

  // --- Numbering changes ---

  /** Writes down a change that was just made to an item, and gives it its number. */
  #record({ tab = "" }: From, kind: Kind, itemId: number, before: Snapshot | null, touched: Touched[]): number {
    this.#countVersions(itemId, touched);
    const after = this.#snapshot(itemId);
    const { lastInsertRowid } = this.#database
      .prepare("INSERT INTO changes (tab, item_id, kind, touched, before, after) VALUES (?, ?, ?, ?, ?, ?)")
      .run(tab, itemId, kind, JSON.stringify(touched), before && JSON.stringify(before), after && JSON.stringify(after));
    const id = Number(lastInsertRowid);
    this.#database.prepare("DELETE FROM changes WHERE id <= ?").run(id - CHANGES_KEPT);
    return id;
  }

  /** Makes an edit part of a change that's already written down, so they're undone together. */
  #addTo({ id, itemId, touched }: Change, field: EditableField) {
    this.#countVersions(itemId, [field]);
    this.#database
      .prepare("UPDATE changes SET touched = ?, after = ? WHERE id = ?")
      .run(JSON.stringify([...new Set([...touched, field])]), JSON.stringify(this.#snapshot(itemId)), id);
  }

  #countVersions(itemId: number, touched: Touched[]) {
    this.#database.exec("UPDATE state SET revision = revision + 1");
    const row = this.#snapshot(itemId);
    if (!row) return;
    const { revision } = this.state();
    const versions: Versions = { ...row.versions };
    for (const field of touched) versions[field] = revision;
    this.#database.prepare("UPDATE items SET versions = ? WHERE id = ?").run(JSON.stringify(versions), itemId);
  }

  #changeNumbered(id: number): Change | undefined {
    return this.#changes("id = ?", id)[0];
  }

  #changes(where: string, ...values: (string | number)[]): Change[] {
    const rows = this.#database
      .prepare(`SELECT id, tab, item_id AS itemId, kind, touched, before, after FROM changes WHERE ${where}`)
      .all(...values) as unknown as (Omit<Change, "touched" | "before" | "after"> & Record<string, string | null>)[];
    return rows.map((row) => ({
      ...row,
      touched: JSON.parse(row.touched!) as Touched[],
      before: row.before ? (JSON.parse(row.before) as Snapshot) : null,
      after: row.after ? (JSON.parse(row.after) as Snapshot) : null,
    }));
  }

  /** Makes the whole change or, if anything fails (such as a full disk), none of it. */
  #whole<T>(make: () => T): T {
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
           is_done AS isDone, position, times_asked AS timesAsked, versions
         FROM items ORDER BY position`,
      )
      .all();
    return rows.map((row) => ({ ...row, versions: JSON.parse(String(row.versions)) }) as unknown as Row);
  }

  #snapshot(id: number): Snapshot | null {
    const rows = this.#rows();
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return null;
    const list = rows.filter(({ isDone }) => isDone === row.isDone);
    return { ...row, above: list.slice(0, list.indexOf(row)).map((other) => other.id) };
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

  #saved(itemId: number, change: number | null = null, messages: string[] = []) {
    return {
      result: "saved" as const, itemId, change, messages, askWhoRecommended: false, duplicateQuestion: null,
      lists: this.lists(),
    };
  }

  #refused(message: string): Outcome {
    return { result: "refused", messages: [message], lists: this.lists() };
  }

  #changedElsewhere(itemId: number): Outcome {
    return { result: "changed elsewhere", itemId, lists: this.lists() };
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

const WAS_DONE: Record<Kind, (title: string) => string> = {
  add: (title) => `added ${title}`,
  edit: (title) => `edited ${title}`,
  delete: (title) => `deleted ${title}`,
  move: (title) => `moved ${title}`,
  "mark done": (title) => `marked ${title} done`,
  "move back": (title) => `moved ${title} back to To watch / read`,
};

const DOING: Record<Kind, (title: string) => string> = {
  add: (title) => `adding ${title}`,
  edit: (title) => `your edit to ${title}`,
  delete: (title) => `deleting ${title}`,
  move: (title) => `moving ${title}`,
  "mark done": (title) => `marking ${title} done`,
  "move back": (title) => `moving ${title} back to To watch / read`,
};

function titleOf({ before, after }: Change): string {
  return (after ?? before)!.title;
}

function insteadLabel(change: Change, isRedo: boolean): string {
  const what = `${change.kind === "edit" ? "edit" : "change"} to ${titleOf(change)} instead`;
  return isRedo ? `Redo my ${what}` : `Undo my earlier ${what}`;
}

function isOutOfDate({ version }: From, row: Row, field: Touched): boolean {
  return version !== undefined && version !== (row.versions[field] ?? 0);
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
