import { randomInt } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  cutToLimit, FUTURE_YEAR_QUESTION, hasLimit, isFutureYear, isWholeNumber, limitMessage, longDay,
  MY_COUNTRIES, nothingFromTmdb, withMoved,
} from "../shared/rules.ts";
import type {
  ConfirmableQuestion, DoneExtras, EditableField, Item, Label, ListName, Lists, MatchId, NewItem, Outcome, Place,
  TmdbDetails, UndoOutcome, Versions, WouldRecommend,
} from "../shared/types.ts";
import type { Details } from "./tmdb.ts";

const COLUMNS: Record<EditableField | "tmdb", string> = {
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
  tmdb: "tmdb",
};

const TITLE_NEEDED = "A title is needed.";
const RATING_REFUSED = "The rating must be 1 to 5.";
const YEAR_NOT_A_NUMBER = "The year isn’t a whole number. It’s saved as you typed it.";

/** How many changes can be undone at all, from every tab together. Each tab remembers its last 100. */
const CHANGES_KEPT = 1_000;

interface Row extends Item {
  isDone: 0 | 1;
  position: number;
}

/** An item as it was before or after a change. `above`: the items above it on its list, from the top. */
interface Snapshot extends Row {
  above: number[];
}

type Kind = "add" | "edit" | "delete" | "move" | "mark done" | "move back";
type Touched = EditableField | "place" | "tmdb";

interface Change {
  id: number;
  /** Through Claude, it's `claudeTab` instead. */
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
  /** For Claude: the list's revision when it read the item. Anything newer isn't replaced (REQ-CHAT-12). */
  seen?: number;
  /** The tab is closing, so nobody can answer a question. */
  isClosing?: boolean;
}

/**
 * Each change through Claude has a number that only its own chat sees, and
 * counts as a tab of its own. An undo or redo is written down in the same
 * "tab", so the number stays the same (REQ-CHAT-12).
 */
export const claudeTab = (number: number) => `Claude ${number}`;
const isThroughClaude = (tab: string) => tab.startsWith("Claude ");

/** What happened when Claude undid or redid a change. */
export type ClaudeUndoOutcome =
  | { result: "undone" | "blocked"; itemId: number; message: string }
  /** No such number, e.g. from before a restore. */
  | { result: "unknown" }
  /** It's undone already or, for a redo, it isn't undone. */
  | { result: "already" };

/** A movie whose title is being checked. What TMDB answers only counts while it's still the same. */
export interface Checking {
  id: number;
  title: string;
  version: number;
}

/** What I answered when picking a match. */
export interface PickAnswers {
  confirmed: ConfirmableQuestion[];
  /** The app picked it for me, as the only one it can be. */
  isSure?: boolean;
  /** I changed the year, and that's why a match is picked. */
  year?: GivenYear;
}

export interface GivenYear {
  /** Empty: I deleted it, so TMDB's shows. */
  text: string;
  /** Claude came up with it. */
  isSuggested: boolean;
}

interface EditOptions {
  /** For a year that Claude came up with. */
  isYearSuggested?: boolean;
  /** The movie loses its match and everything from TMDB, and gets this label. */
  unmatched?: Label;
}

/** Everything that can be done to my list. All the rules are here, so every way in follows them. */
export class MyList {
  readonly #database: DatabaseSync;
  readonly #now: () => Date;
  readonly #isPosterSaved: (poster: string) => boolean;

  constructor(
    database: DatabaseSync, now: () => Date = () => new Date(), isPosterSaved: (poster: string) => boolean = () => false,
  ) {
    this.#database = database;
    this.#now = now;
    this.#isPosterSaved = isPosterSaved;
  }

  lists(): Lists {
    const items = this.#rows().map(({ isDone, position: _position, tmdb, ...item }) => ({
      isDone,
      item: { ...item, tmdb: { ...tmdb, poster: tmdb.poster && this.#isPosterSaved(tmdb.poster) ? tmdb.poster : null } },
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
   * Adds the item at once, even if it's a duplicate, so it isn't lost if the
   * questions are never answered (REQ-ADD-2).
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
      const tmdb = nothingFromTmdb(type);
      // For a movie, the question comes once its title is checked.
      const checkTitle = type === "Movie";
      const duplicates = checkTitle ? [] : this.#duplicates({ title, type, tmdb });
      const { lastInsertRowid } = this.#database
        .prepare(
          `INSERT INTO items (title, type, year, genre, recommender, link, notes, date_added, position, times_asked,
             tmdb, is_year_suggested)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .run(
          title, type, year, clean("genre", newItem.genre), clean("recommender", newItem.recommender),
          clean("link", newItem.link), clean("notes", newItem.notes), this.#now().toISOString(), this.#bottom(),
          JSON.stringify(tmdb), Number(year !== "" && newItem.isYearSuggested === true),
        );
      const id = Number(lastInsertRowid);
      const change = this.#record(from, "add", id, null, ["place"]);
      return {
        ...this.#saved(id, change, messages),
        checkTitle,
        duplicateQuestion: duplicates.length > 0 ? duplicateQuestion(duplicates, "add it") : null,
      };
    });
  }

  /**
   * `partOf`: the number of the change this belongs to, when it answers a question about that change.
   * A movie's year also has to be checked in TMDB: Checks.changeYear does that.
   */
  edit(
    id: number, field: EditableField, text: string, confirmed: ConfirmableQuestion[] = [], from: From = {},
    partOf?: number, { isYearSuggested = false, unmatched }: EditOptions = {},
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
      // I can make Claude's year mine, but the other way round it's still mine.
      const isAgreed = field === "year" && value === row.year && row.isYearSuggested && !isYearSuggested;
      if (field === "year" && !unmatched) value = keepsGivenYear({ year: text, isYearSuggested, tmdb: row.tmdb }) ? value : "";
      if (value === row[field] && !isAgreed) return this.#saved(id, null, messages);
      if (isOutOfDate(from, row, field)) return this.#changedElsewhere(id);

      if (field === "year" && !isAgreed && isFutureYear(text, this.#now()) && !confirmed.includes("future year")) {
        return this.#futureYear();
      }
      const after: Row = { ...row, [field]: value };
      if (field === "year") after.isYearSuggested = value !== "" && isYearSuggested;
      const touched: Touched[] = [field];
      const checkTitle = after.type === "Movie" && (field === "title" || field === "type");
      if (checkTitle) after.tmdb = { ...row.tmdb, label: "not checked yet" };
      else if (field === "type") after.tmdb = nothingFromTmdb(after.type);
      if (unmatched) after.tmdb = { ...nothingFromTmdb("Movie"), label: unmatched };
      else if (field === "year" && row.tmdb.label === "pick a match") after.tmdb = withoutOtherYear(after);
      if (after.tmdb !== row.tmdb) touched.push("tmdb");

      // For a movie, the question comes once its title is checked. If the tab is closing, it can't.
      const askNow = !checkTitle || from.isClosing;
      if ((field === "title" || field === "type") && askNow && !confirmed.includes("duplicate")) {
        const duplicates = isSame(after, row) ? [] : this.#duplicates(after, id);
        if (duplicates.length > 0) return this.#duplicateQuestion(duplicates, "change it");
      }
      this.#setAll(id, touched, after);
      const whole = this.#whatItsPartOf(partOf, id, from);
      if (whole) this.#addTo(whole, touched);
      const change = whole?.id ?? this.#record(from, "edit", id, row, touched);
      return { ...this.#saved(id, change, messages), checkTitle };
    });
  }

  // --- TMDB ---

  item(id: number): Item | undefined {
    return this.#row(id);
  }

  /** Null if the item is gone, or isn't a movie. */
  checking(id: number): Checking | null {
    const row = this.#row(id);
    return row?.type === "Movie" ? { id, title: row.title, version: row.versions.tmdb ?? 0 } : null;
  }

  /** The next movie after this one to check automatically (REQ-TITLE-7, REQ-TITLE-9). */
  nextToCheck(after: number): Checking | null {
    const row = this.#database
      .prepare(
        `SELECT id FROM items WHERE id > ? AND type = 'Movie'
           AND json_extract(tmdb, '$.label') IN ('not checked yet', 'not verified, TMDB unreachable')
         ORDER BY id LIMIT 1`,
      )
      .get(after);
    return row ? this.checking(Number(row.id)) : null;
  }

  /** The next movie after this one whose details from TMDB were looked up before `day`. */
  nextOlderThan(day: Date, after: number): { id: number; match: MatchId } | null {
    const row = this.#database
      .prepare(
        `SELECT id FROM items WHERE id > ?1 AND json_extract(tmdb, '$.match.id') IS NOT NULL AND (
           json_extract(tmdb, '$.checked') < ?2
           OR EXISTS (SELECT 1 FROM json_each(tmdb, '$.whereToWatch') WHERE json_extract(value, '$.checked') < ?2))
         ORDER BY id LIMIT 1`,
      )
      .get(after, day.toISOString());
    return row ? { id: Number(row.id), match: this.#row(Number(row.id))!.tmdb.match! } : null;
  }

  /**
   * Saves the label after a title check. False if the movie changed meanwhile.
   * This isn't a change of mine, so there's nothing to undo.
   */
  saveCheck({ id, title, version }: Checking, answer: "matches" | "none" | "unreachable", isAutomatic: boolean): boolean {
    return this.#whole(() => {
      const row = this.#row(id);
      if (row?.type !== "Movie" || row.title !== title || (row.versions.tmdb ?? 0) !== version) return false;
      const nothing = nothingFromTmdb("Movie");
      if (answer === "matches" && row.tmdb.label !== "pick a match") {
        this.#saveTmdb(row, { ...withoutOtherYear(row), label: "pick a match" });
      } else if (answer === "none") {
        this.#saveTmdb(row, { ...nothing, label: "can't find in TMDB" });
      } else if (answer === "unreachable" && !isAutomatic && row.tmdb.label === "not checked yet") {
        this.#saveTmdb(row, { ...nothing, label: "not verified, TMDB unreachable" });
      }
      return true;
    });
  }

  /**
   * The duplicate question for adding or renaming a movie, once its title is
   * checked without a match. `onlyWhenAdding`: for closing the box of matches.
   */
  duplicateQuestionAfterCheck(
    id: number, partOf: number | undefined, from: From, { onlyWhenAdding = false } = {},
  ): string | null {
    const row = this.#row(id);
    const whole = this.#whatItsPartOf(partOf, id, from);
    if (!row || !whole || (onlyWhenAdding && whole.kind !== "add")) return null;
    const { before } = whole;
    const duplicates = before && isSame(row, before) ? [] : this.#duplicates(row, id);
    return duplicates.length > 0 ? duplicateQuestion(duplicates, whole.kind === "add" ? "add it" : "change it") : null;
  }

  /**
   * The title and year to pick a match by without asking me. Null if the app
   * mustn't pick one: it only does when I add a movie or change its title.
   */
  toPickBy(id: number, partOf: number | undefined, from: From, typedYear?: string): { title: string; year: string } | null {
    const row = this.#row(id);
    const whole = this.#whatItsPartOf(partOf, id, from);
    if (!row || !whole || (whole.kind !== "add" && whole.before?.title === row.title)) return null;
    return { title: row.title, year: (typedYear ?? row.year).trim() };
  }

  /**
   * Picks a match, or none of them (null). While adding, it's saved before the
   * questions, so it isn't lost. Otherwise the questions come first, because an
   * unanswered one means the change isn't made (REQ-EDIT-3).
   */
  pick(
    id: number, picked: { match: MatchId; details: Details } | null,
    { confirmed, isSure, year: given }: PickAnswers,
    from: From = {}, partOf?: number,
  ): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (row?.type !== "Movie" || isOutOfDate(from, row, given ? "year" : "tmdb")) return this.#changedElsewhere(id);
      const whole = this.#whatItsPartOf(partOf, id, from);
      const isAdding = whole?.kind === "add";

      const after: Row = { ...row };
      if (given) Object.assign(after, { year: given.text, isYearSuggested: given.text !== "" && given.isSuggested });
      if (picked) {
        after.title = cutToLimit("title", picked.details.title) || row.title;
        after.tmdb = this.#withDetails({ ...row.tmdb, label: null, match: picked.match }, picked.details);
      } else {
        after.tmdb = { ...nothingFromTmdb("Movie"), label: "can't find in TMDB" };
      }
      // I saw its year when I picked it, so that's the year now, also instead of one that Claude suggested.
      if (!isSure && after.tmdb.year) after.isYearSuggested = false;
      if (!keepsGivenYear(after)) Object.assign(after, { year: "", isYearSuggested: false });
      const { match: old, label } = row.tmdb;
      const isSameMatch = label === null && old?.id === picked?.match.id && old?.kind === picked?.match.kind;
      const duplicates = isSameMatch ? [] : this.#duplicates(after, id);
      if (duplicates.length > 0 && !isAdding && !confirmed.includes("duplicate")) {
        return this.#duplicateQuestion(duplicates, "change it");
      }

      const touched = (["title", "year"] as const).filter((field) => after[field] !== row[field]);
      this.#setAll(id, ["tmdb", ...touched], after);
      if (whole) this.#addTo(whole, ["tmdb", ...touched]);
      const change = whole?.id ?? this.#record(from, "edit", id, row, ["tmdb", ...touched]);
      return {
        ...this.#saved(id, change),
        duplicateQuestion: isAdding && duplicates.length > 0 ? duplicateQuestion(duplicates, "add it") : null,
      };
    });
  }

  /**
   * Saves what TMDB says now about a movie I already matched: everything, or
   * only one country I asked about. False if it isn't matched to that any more.
   */
  saveDetails(id: number, match: MatchId, details: Details, country?: string): boolean {
    return this.#whole(() => {
      const row = this.#row(id);
      const now = row?.tmdb.match;
      if (!row || now?.id !== match.id || now.kind !== match.kind) return false;
      if (country === undefined) {
        const tmdb = this.#withDetails(row.tmdb, details);
        this.#saveTmdb(row, tmdb);
        if (row.year && !keepsGivenYear({ ...row, tmdb })) {
          this.#setAll(id, ["year"], { ...row, year: "", isYearSuggested: false });
          this.#countVersions(id, ["year"], false);
        }
      } else {
        const others = row.tmdb.whereToWatch.filter((one) => one.country !== country);
        const asked = { country, services: details.services[country] ?? [], checked: this.#now().toISOString() };
        this.#saveTmdb(row, { ...row.tmdb, whereToWatch: [...others, asked] });
      }
      return true;
    });
  }

  /** The details stay, with a message that they're old (REQ-WATCH-6). */
  saveCouldntUpdate(id: number) {
    this.#whole(() => {
      const row = this.#row(id);
      if (row && !row.tmdb.couldntUpdate) this.#saveTmdb(row, { ...row.tmdb, couldntUpdate: true });
    });
  }

  // --- Posters (REQ-TITLE-18) ---

  /** The next movie after this one that was matched before posters were added. */
  nextWithoutPoster(after: number): { id: number; match: MatchId } | null {
    const row = this.#database
      .prepare(
        `SELECT id FROM items WHERE id > ? AND json_extract(tmdb, '$.match.id') IS NOT NULL
           AND json_type(tmdb, '$.poster') IS NULL ORDER BY id LIMIT 1`,
      )
      .get(after);
    return row ? { id: Number(row.id), match: this.#row(Number(row.id))!.tmdb.match! } : null;
  }

  /** Only the poster: the other details keep their dates. It never makes a change of mine out of date. */
  savePoster(id: number, match: MatchId, poster: string | null) {
    this.#whole(() => {
      const row = this.#row(id);
      const now = row?.tmdb.match;
      if (row && now?.id === match.id && now.kind === match.kind) this.#set(id, "tmdb", { ...row.tmdb, poster });
    });
  }

  /** `onCards`: of the movies on my list. `forUndo`: in the copies of items kept for undo. */
  posters(): { onCards: string[]; forUndo: string[] } {
    const all = (from: string) =>
      this.#database.prepare(`SELECT DISTINCT poster FROM (${from}) WHERE poster IS NOT NULL`).all()
        .map(({ poster }) => String(poster));
    return {
      onCards: all("SELECT json_extract(tmdb, '$.poster') AS poster FROM items ORDER BY position"),
      forUndo: all(["before", "after"].map((copy) => `SELECT json_extract(${copy}, '$.tmdb.poster') AS poster FROM changes`)
        .join(" UNION ALL ")),
    };
  }

  /** A picture was saved, so open tabs need the latest. */
  showNewPoster() {
    this.#database.exec("UPDATE state SET revision = revision + 1");
  }

  /**
   * The changes kept for undo have copies of items, with their details from
   * TMDB. Those can't be kept longer than 6 months either (REQ-WATCH-6).
   */
  forgetChangesOlderThan(day: Date) {
    const old = ["before", "after"].map((copy) => `json_extract(${copy}, '$.tmdb.checked') < ?1`).join(" OR ");
    const { some } = this.#database.prepare(`SELECT EXISTS (SELECT 1 FROM changes WHERE ${old}) AS some`)
      .get(day.toISOString())!;
    if (some) this.#database.prepare(`DELETE FROM changes WHERE ${old}`).run(day.toISOString());
  }

  /** Every country that shows for this movie, looked up now. */
  #withDetails(tmdb: TmdbDetails, { year, genre, poster, services }: Details): TmdbDetails {
    const checked = this.#now().toISOString();
    const countries = new Set([...MY_COUNTRIES, ...tmdb.whereToWatch.map(({ country }) => country)]);
    const whereToWatch = [...countries].map((country) => ({ country, services: services[country] ?? [], checked }));
    return { ...tmdb, year, genre, poster, checked, whereToWatch, couldntUpdate: false };
  }

  /** For what the app does by itself. It shows in every tab, but isn't a change to undo. */
  #saveTmdb(row: Row, tmdb: TmdbDetails) {
    this.#set(row.id, "tmdb", tmdb);
    this.#countVersions(row.id, ["tmdb"], false);
  }

  /** The change that this one belongs to, if it was made to the same item in the same tab. */
  #whatItsPartOf(partOf: number | undefined, id: number, { tab = "" }: From): Change | undefined {
    const whole = partOf === undefined ? undefined : this.#changeNumbered(partOf);
    return whole?.itemId === id && whole.tab === tab ? whole : undefined;
  }

  markDone(id: number, extras: DoneExtras, from: From = {}): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row || isOutOfDate(from, row, "place")) return this.#changedElsewhere(id);
      const messages: string[] = [];
      let rating = extras.rating === undefined ? row.rating : parseRating(extras.rating);
      if (rating === "refused") {
        messages.push(RATING_REFUSED);
        rating = row.rating;
      }
      const today = this.#now().toLocaleDateString("en-GB", { dateStyle: "long" });
      const { dateWatchedRead = today, wouldRecommend = row.wouldRecommend } = extras;
      const after = { dateWatchedRead: longDay(dateWatchedRead), rating, wouldRecommend };
      this.#database
        .prepare(
          `UPDATE items SET is_done = 1, position = ?, date_watched_read = ?, rating = ?, would_recommend = ?
           WHERE id = ?`,
        )
        .run(
          row.isDone ? row.position : this.#bottom(), after.dateWatchedRead, after.rating, after.wouldRecommend, id,
        );
      const touched = (["dateWatchedRead", "rating", "wouldRecommend"] as const)
        .filter((field) => after[field] !== row[field]);
      const change = this.#record(from, "mark done", id, row, ["place", ...touched]);
      return this.#saved(id, change, messages);
    });
  }

  /** Moves a done item to the bottom of To watch / read. It keeps its date, rating and "would recommend". */
  moveBack(id: number, confirmed: ConfirmableQuestion[] = [], from: From = {}): Outcome {
    return this.#whole(() => {
      const row = this.#snapshot(id);
      if (!row || isOutOfDate(from, row, "place")) return this.#changedElsewhere(id);
      if (!row.isDone) return this.#saved(id);
      const duplicates = confirmed.includes("duplicate") ? [] : this.#duplicates(row, id);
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
        const moved = newest.touched.includes("place") ? newest.itemId : null;
        return { result: "undone", change, message, moved, lists: this.lists() };
      }
      const verb = isRedo ? "redo" : "undo";
      const title = this.#snapshot(newest.itemId)?.title ?? titleOf(newest);
      const other = earlier.find((change) => change?.tab === tab && this.#canUndo(change));
      return {
        result: "blocked",
        message: `Can't ${verb} ${DOING[newest.kind](title)}: ${
          isThroughClaude(this.#changedSince(newest)?.tab ?? "") ? "Claude changed it" : "it was changed in another tab"} since.`,
        instead: other ? { change: other.id, label: insteadLabel(other, isRedo) } : null,
        lists: this.lists(),
      };
    });
  }

  // --- Changes through Claude ---

  /** Hard to guess, so a new chat can't undo an earlier chat's changes (REQ-CHAT-12). */
  newClaudeNumber(): number {
    for (;;) {
      const number = randomInt(10_000_000, 100_000_000);
      if (!this.changeThroughClaude(number)) return number;
    }
  }

  /** `id`: of the change itself, or of its latest undo or redo. */
  changeThroughClaude(number: number): { id: number; itemId: number; isAdding: boolean; isUndone: boolean } | null {
    const all = this.#changes("tab = ? ORDER BY id", claudeTab(number));
    const latest = all.at(-1);
    return latest
      ? { id: latest.id, itemId: latest.itemId, isAdding: latest.kind === "add", isUndone: all.length % 2 === 0 }
      : null;
  }

  undoThroughClaude(number: number, isRedo = false): ClaudeUndoOutcome {
    return this.#whole(() => {
      const known = this.changeThroughClaude(number);
      if (!known) return { result: "unknown" };
      if (known.isUndone !== isRedo) return { result: "already" };
      const { itemId } = known;
      const latest = this.#changeNumbered(known.id)!;
      if (this.#canUndo(latest)) {
        this.#undo(latest);
        return { result: "undone", itemId, message: `${isRedo ? "Redid" : "Undid"}: ${WAS_DONE[latest.kind](titleOf(latest))}` };
      }
      const since = this.#changedSince(latest);
      const why = since && isThroughClaude(since.tab)
        ? "Claude made a later change to it. Undo that one first. If it was made in another chat, this one can't be undone any more."
        : "it was changed in the browser since.";
      const what = DOING[latest.kind](this.#row(itemId)?.title ?? titleOf(latest)).replace(/^your /, "the ");
      return { result: "blocked", itemId, message: `Can't ${isRedo ? "redo" : "undo"} ${what}: ${why}` };
    });
  }

  /**
   * The latest change made elsewhere since, if it gets in the way of undoing
   * this one. Other fields don't matter for an edit (REQ-EDIT-7).
   */
  #changedSince({ id, tab, itemId, kind, touched }: Change): Change | undefined {
    const overlaps = (other: Change) => other.touched.some((field) => touched.includes(field));
    return this.#changes("item_id = ? AND id > ? AND tab <> ? ORDER BY id", itemId, id, tab)
      .filter((other, _index, later) => {
        if (!isThroughClaude(tab) || !isThroughClaude(other.tab)) return kind !== "edit" || overlaps(other);
        // Claude's own changes aren't made elsewhere, unless they'd be lost.
        const isUndone = later.filter((one) => one.tab === other.tab).length % 2 === 0;
        return !isUndone && (kind === "add" || overlaps(other));
      })
      .at(-1);
  }

  /** Only if the item is still as this change left it. */
  #canUndo(change: Change): boolean {
    if (this.#changedSince(change)) return false;
    const { itemId, touched, after } = change;
    const now = this.#snapshot(itemId);
    if (!now || !after) return !now && !after;
    return touched.every((field) => {
      if (field === "place") return now.isDone === after.isDone;
      // The app itself updates what comes from TMDB, and that never stops an undo.
      return field === "tmdb" || now[field] === after[field];
    });
  }

  #undo({ tab, itemId, kind, touched, before }: Change): number {
    const now = this.#snapshot(itemId);
    // It may be from before the app kept only one year, or TMDB may say another year now.
    const tmdb = now && !touched.includes("tmdb") ? now.tmdb : before?.tmdb;
    const target = before && tmdb && !keepsGivenYear({ ...before, tmdb }) ? { ...before, year: "", isYearSuggested: false } : before;
    if (!target) {
      this.#database.prepare("DELETE FROM items WHERE id = ?").run(itemId);
    } else if (!now) {
      this.#database
        .prepare(
          `INSERT INTO items (id, title, type, year, genre, recommender, link, notes, date_watched_read, rating,
             would_recommend, date_added, is_done, position, times_asked, versions, tmdb, is_year_suggested)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(
          itemId, target.title, target.type, target.year, target.genre, target.recommender, target.link, target.notes,
          target.dateWatchedRead, target.rating, target.wouldRecommend, target.dateAdded, target.isDone,
          this.#bottom(), JSON.stringify(target.versions), JSON.stringify(target.tmdb),
          Number(target.isYearSuggested),
        );
      this.#putBack(target);
    } else {
      this.#setAll(itemId, touched, target);
      if (touched.includes("place")) {
        this.#database
          .prepare("UPDATE items SET is_done = ? WHERE id = ?")
          .run(target.isDone, itemId);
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

  /** Everything that a change touched, except its place. */
  #setAll(id: number, touched: Touched[], row: Row) {
    for (const field of touched) if (field !== "place") this.#set(id, field, row[field]);
    if (touched.includes("year")) {
      this.#database.prepare("UPDATE items SET is_year_suggested = ? WHERE id = ?").run(Number(row.isYearSuggested), id);
    }
  }

  #set(id: number, field: EditableField | "tmdb", value: string | number | TmdbDetails | null) {
    const saved = typeof value === "object" && value !== null ? JSON.stringify(value) : value;
    this.#database.prepare(`UPDATE items SET ${COLUMNS[field]} = ? WHERE id = ?`).run(saved, id);
  }

  // --- Numbering changes ---

  /** Writes down a change that was just made to an item, and gives it its number. */
  #record({ tab = "" }: From, kind: Kind, itemId: number, before: Snapshot | null, touched: Touched[]): number {
    this.#countVersions(itemId, touched, isThroughClaude(tab));
    const after = this.#snapshot(itemId);
    const { lastInsertRowid } = this.#database
      .prepare("INSERT INTO changes (tab, item_id, kind, touched, before, after) VALUES (?, ?, ?, ?, ?, ?)")
      .run(tab, itemId, kind, JSON.stringify(touched), before && JSON.stringify(before), after && JSON.stringify(after));
    const id = Number(lastInsertRowid);
    this.#database.prepare("DELETE FROM changes WHERE id <= ?").run(id - CHANGES_KEPT);
    return id;
  }

  /** Makes an edit part of a change that's already written down, so they're undone together. */
  #addTo({ id, tab, itemId, touched }: Change, added: Touched[]) {
    this.#countVersions(itemId, added, isThroughClaude(tab));
    this.#database
      .prepare("UPDATE changes SET touched = ?, after = ? WHERE id = ?")
      .run(JSON.stringify([...new Set([...touched, ...added])]), JSON.stringify(this.#snapshot(itemId)), id);
  }

  #countVersions(itemId: number, touched: Touched[], isByClaude: boolean) {
    this.#database.exec("UPDATE state SET revision = revision + 1");
    const row = this.#row(itemId);
    if (!row) return;
    const { revision } = this.state();
    const { byClaude = [], ...versions }: Versions = row.versions;
    for (const field of touched) versions[field] = revision;
    const stillByClaude = [...byClaude.filter((field) => !touched.includes(field)), ...(isByClaude ? touched : [])];
    if (stillByClaude.length > 0) (versions as Versions).byClaude = stillByClaude;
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
      before: row.before ? readSnapshot(row.before) : null,
      after: row.after ? readSnapshot(row.after) : null,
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

  #row(id: number): Row | undefined {
    return this.#rows("WHERE id = ?", id)[0];
  }

  #rows(where = "", ...values: number[]): Row[] {
    const rows = this.#database
      .prepare(
        `SELECT id, title, type, year, is_year_suggested AS isYearSuggested, genre, recommender, link, notes, date_watched_read AS dateWatchedRead,
           rating, would_recommend AS wouldRecommend, date_added AS dateAdded,
           is_done AS isDone, position, versions, tmdb
         FROM items ${where} ORDER BY position`,
      )
      .all(...values);
    const parsed = (value: unknown) => JSON.parse(String(value)) as unknown;
    return rows.map((row) => ({
      ...row, isYearSuggested: row.isYearSuggested === 1, versions: parsed(row.versions), tmdb: parsed(row.tmdb),
    }) as unknown as Row);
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

  #duplicates(item: Comparable, exceptId?: number): Row[] {
    return this.#rows().filter((row) => row.id !== exceptId && isSame(row, item));
  }

  /** Tidies what I typed into what gets saved, and adds any warnings to `messages`. */
  #clean(field: EditableField, text: string, messages: string[]): string {
    const trimmed = field === "title" ? text.trim() : text;
    const cut = cutToLimit(field, trimmed);
    if (cut !== trimmed && hasLimit(field)) messages.push(limitMessage(field));
    if (field === "title") return cut.trimEnd();
    if (field === "dateWatchedRead") return longDay(cut);
    if (field === "recommender" && !cut.trim()) return "";
    if (field === "year" && cut.trim() && !isWholeNumber(cut)) messages.push(YEAR_NOT_A_NUMBER);
    return cut;
  }

  #saved(itemId: number, change: number | null = null, messages: string[] = []) {
    return {
      result: "saved" as const, itemId, change, messages, duplicateQuestion: null, checkTitle: false,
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

/**
 * Whether the year that was given stays. A movie has one year: TMDB's if it's
 * matched, and otherwise the one that was given. Claude's stays next to the same
 * one from TMDB until I say it's right.
 */
function keepsGivenYear({ year, isYearSuggested, tmdb }: Pick<Row, "year" | "isYearSuggested" | "tmdb">): boolean {
  const isMatched = tmdb.match !== null && tmdb.label === null && tmdb.year !== "";
  return !isMatched || (isYearSuggested && year.trim() === tmdb.year);
}

/** After a new title, the old details stay until I pick a match (REQ-TITLE-13), but not next to another year. */
function withoutOtherYear({ year, tmdb }: Row): TmdbDetails {
  const isOther = year.trim() !== "" && tmdb.year !== "" && year.trim() !== tmdb.year;
  return isOther ? { ...nothingFromTmdb("Movie"), label: tmdb.label } : tmdb;
}

function titleOf({ before, after }: Change): string {
  return (after ?? before)!.title;
}

function insteadLabel(change: Change, isRedo: boolean): string {
  const what = `${change.kind === "edit" ? "edit" : "change"} to ${titleOf(change)} instead`;
  return isRedo ? `Redo my ${what}` : `Undo my earlier ${what}`;
}

function isOutOfDate({ version, seen }: From, row: Row, field: Touched): boolean {
  const latest = row.versions[field] ?? 0;
  return (version !== undefined && version !== latest) || (seen !== undefined && latest > seen);
}

type Comparable = Pick<Item, "title" | "type" | "tmdb">;

/**
 * The same title and type. Capitals don't matter, in any alphabet. If both are
 * matched in TMDB, the year there must be the same too (REQ-ADD-2).
 */
function isSame(a: Comparable, b: Comparable): boolean {
  const plain = (title: string) => title.normalize("NFC").toLowerCase();
  if (a.type !== b.type || plain(a.title) !== plain(b.title)) return false;
  const [yearA, yearB] = [tmdbYear(a), tmdbYear(b)];
  return !yearA || !yearB || yearA === yearB;
}

/** With a label, the year there may be for the old title. */
function tmdbYear({ tmdb }: Comparable): string {
  return tmdb.label === null ? tmdb.year : "";
}

/** Changes made before the title check existed have nothing from TMDB. */
function readSnapshot(text: string): Snapshot {
  const snapshot = JSON.parse(text) as Snapshot;
  // From before these were added, they aren't there.
  return {
    ...snapshot, isYearSuggested: snapshot.isYearSuggested ?? false, tmdb: snapshot.tmdb ?? nothingFromTmdb(snapshot.type),
  };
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
