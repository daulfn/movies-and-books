import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { openDatabase } from "../server/database.ts";
import { MyList } from "../server/my-list.ts";

/** The database exactly as slice 1b made it. */
const SLICE_1B = `
  CREATE TABLE items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('Movie', 'Book', 'Video', 'Podcast', 'Other')),
    year TEXT NOT NULL,
    genre TEXT NOT NULL,
    recommender TEXT NOT NULL,
    link TEXT NOT NULL,
    notes TEXT NOT NULL,
    date_watched_read TEXT NOT NULL DEFAULT '',
    rating INTEGER CHECK (rating BETWEEN 1 AND 5),
    would_recommend TEXT NOT NULL DEFAULT '' CHECK (would_recommend IN ('', 'Yes', 'No')),
    date_added TEXT NOT NULL,
    is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    position INTEGER NOT NULL,
    times_asked INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tab TEXT NOT NULL, item_id INTEGER NOT NULL, kind TEXT NOT NULL,
    touched TEXT NOT NULL, before TEXT, after TEXT
  ) STRICT;
  CREATE TABLE state (list_id TEXT NOT NULL, revision INTEGER NOT NULL) STRICT;
  ALTER TABLE items ADD COLUMN versions TEXT NOT NULL DEFAULT '{}';
  INSERT INTO state VALUES ('my list', 7);
  INSERT INTO items VALUES
    (1, 'Heat', 'Movie', '1995', 'Crime', 'Anna', 'https://example.com', 'Loud', '', NULL, '', '2026-12-18T12:00:00Z', 0, 2, 1, '{"notes":3}'),
    (2, 'Piranesi', 'Book', '', '', '', '', '', '', NULL, '', '2026-12-18T12:00:00Z', 0, 1, 2, '{}'),
    (3, 'Dark', 'Movie', '', '', '', '', '', 'in May', 4, 'Yes', '2026-12-18T12:00:00Z', 1, 3, 2, '{}');
  INSERT INTO changes VALUES (5, 'tab', 1, 'edit', '["notes"]',
    '{"id":1,"title":"Heat","type":"Movie","year":"1995","genre":"Crime","recommender":"Anna","link":"https://example.com","notes":"Quiet","dateWatchedRead":"","rating":null,"wouldRecommend":"","dateAdded":"2026-12-18T12:00:00Z","isDone":0,"position":2,"timesAsked":1,"versions":{},"above":[2]}',
    '{"id":1,"title":"Heat","type":"Movie","year":"1995","genre":"Crime","recommender":"Anna","link":"https://example.com","notes":"Loud","dateWatchedRead":"","rating":null,"wouldRecommend":"","dateAdded":"2026-12-18T12:00:00Z","isDone":0,"position":2,"timesAsked":1,"versions":{"notes":3},"above":[2]}');
  PRAGMA user_version = 2;
`;

// Covers REQ-TITLE-9, CON-3
test("a list from slice 1b survives the update, with its movies not checked yet", () => {
  const folder = mkdtempSync(join(tmpdir(), "movies-and-books-update-"));
  const file = join(folder, "list.sqlite");
  const old = new DatabaseSync(file);
  old.exec(SLICE_1B);
  const before = old.prepare("SELECT * FROM items ORDER BY id").all();
  old.close();

  const database = openDatabase(file);
  const after = database.prepare("SELECT * FROM items ORDER BY id").all();
  expect(after.map(({ tmdb: _tmdb, ...item }) => item)).toEqual(before.map((item) => ({ ...item, is_year_suggested: 0 })));

  const myList = new MyList(database);
  const { listId, revision, toWatchRead, done } = myList.lists();
  expect([listId, revision]).toEqual(["my list", 7]);
  const labels = (items: typeof done) => items.map(({ title, tmdb }) => [title, tmdb.label]);
  expect(labels(toWatchRead)).toEqual([["Piranesi", null], ["Heat", "not checked yet"]]);
  expect(labels(done)).toEqual([["Dark", "not checked yet"]]);

  // A change from before the update can still be undone.
  expect(myList.undo([5], "tab").result).toBe("undone");
  expect(myList.item(1)?.notes).toBe("Quiet");
  database.close();

  // Opening it again changes nothing more.
  openDatabase(file).close();
  rmSync(folder, { recursive: true, force: true });
});

// Covers REQ-TITLE-14, CON-3
test("a list from before Claude's years were marked survives the update, and earlier changes can still be undone", () => {
  const folder = mkdtempSync(join(tmpdir(), "movies-and-books-update-"));
  const file = join(folder, "list.sqlite");
  const first = openDatabase(file);
  const id = Number((new MyList(first).add({ title: "Heat", year: "1995" }) as { itemId: number }).itemId);
  const deleted = new MyList(first).delete(id, { tab: "tab" }) as { change: number };
  // Exactly as version 3 had it.
  first.exec(`
    ALTER TABLE items DROP COLUMN is_year_suggested;
    UPDATE changes SET before = json_remove(before, '$.isYearSuggested'), after = json_remove(after, '$.isYearSuggested');
    PRAGMA user_version = 3;
  `);
  first.close();

  const database = openDatabase(file);
  const myList = new MyList(database);
  expect(myList.undo([deleted.change], "tab").result).toBe("undone");
  expect(myList.item(id)).toMatchObject({ title: "Heat", year: "1995", isYearSuggested: false });
  database.close();
  rmSync(folder, { recursive: true, force: true });
});

// Covers REQ-TITLE-14, CON-3
test("a list from before movies had only one year keeps TMDB's if they're matched, also after undo", () => {
  const folder = mkdtempSync(join(tmpdir(), "movies-and-books-update-"));
  const file = join(folder, "list.sqlite");
  const first = openDatabase(file);
  const list = new MyList(first);
  const add = (title: string, year: string, tmdb: object, isSuggested = 0) => {
    const { itemId } = list.add({ title, type: "Movie", year }) as { itemId: number };
    first.prepare("UPDATE items SET tmdb = ?, is_year_suggested = ? WHERE id = ?")
      .run(JSON.stringify({ ...list.item(itemId)!.tmdb, ...tmdb }), isSuggested, itemId);
    return itemId;
  };
  const matched = (year: string) => ({ match: { kind: "movie", id: 1 }, label: null, year });
  const same = add("Same year", "1995", matched("1995"));
  const other = add("Another year", "1996", matched("1995"));
  const suggested = add("Claude's year", "1995", matched("1995"), 1);
  const noYear = add("TMDB has no year", "1995", matched(""));
  const notMatched = add("Not matched", "1995", { label: "can't find in TMDB" });
  const renamed = add("Renamed", "1995", { ...matched("1995"), label: "pick a match" });
  const deleted = add("Deleted", "1996", matched("1995"));
  const { change } = list.delete(deleted, { tab: "tab" }) as { change: number };
  first.exec("PRAGMA user_version = 4");
  first.close();

  const database = openDatabase(file);
  const myList = new MyList(database);
  expect(myList.undo([change], "tab").result).toBe("undone");
  const years = [same, other, suggested, noYear, notMatched, renamed, deleted].map((id) => myList.item(id)!.year);
  expect(years).toEqual(["", "", "1995", "1995", "1995", "1995", ""]);
  expect(myList.item(deleted)!.tmdb.year).toBe("1995");
  database.close();
  rmSync(folder, { recursive: true, force: true });
});
