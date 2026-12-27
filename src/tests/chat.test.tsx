import { waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Unreachable } from "../server/tmdb.ts";
import {
  app, card, claude, claudeChanges, claudeSees, click, clickUndoBar, clock, DONE, drive, edit, expectMatches,
  expectMessage, expectNoQuestion, expectTitles, given, givenChecked, givenMatched, openTab, pick, places, read, row,
  settled, tmdb, TO_WATCH_READ, user, whereToWatch,
} from "./harness.tsx";
import { CASINO, CASINO_ROYALE, HEAT, HEAT_1986, LITTLE_WOMEN_1994, LITTLE_WOMEN_2019, OPPENHEIMER, OTHER_OPPENHEIMERS } from "./pretend-tmdb.ts";

// These test the actions Claude uses. What Claude says is checked by hand (SPEC.md, section 7).

const givenBooks = (...titles: string[]) =>
  titles.map((title) => given({ title, type: "Book", recommender: "Anna" }));

const FUTURE_YEAR = "This year is in the future. Are you sure?";
const NOT_SAVED = (year: string) => `It was added without the year ${year}. The year is saved only if you say yes.`;

const SUGGESTED = (year: string) => `Claude suggested the year ${year}.`;

const questions = (ask: { question: string }[] = []) => ask.map(({ question }) => question);

// Covers REQ-CHAT-1, REQ-TITLE-17
test("CHAT-1: Add with an ambiguous title", async () => {
  tmdb.entries = [LITTLE_WOMEN_2019, LITTLE_WOMEN_1994];
  givenBooks("A");
  const added = await claude("add_item", { title: "Little Women", recommender: "Anna" });
  expect(added.matches).toEqual([
    { match: "movie/331482", title: "Little Women (2019)" }, { match: "movie/9587", title: "Little Women (1994)" },
  ]);
  expect(added.ask).toHaveLength(1);
  const picked = await claude("pick_match", {
    id: added.item!.id, version: added.item!.version, match: "movie/9587", partOf: added.change,
  });
  expect(picked.ask).toBeUndefined();
  expect(picked.item).toMatchObject({ title: "Little Women", year: "1994", recommender: "Anna", list: TO_WATCH_READ });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "Little Women"]);

  // Adding it and picking the match are one change.
  await claude("undo", { change: added.change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A"]);
});

// Covers REQ-CHAT-2, REQ-ORDER-1
test("CHAT-2: What's next", async () => {
  givenBooks("A", "B", "C");
  expect((await claude("see_list", { list: TO_WATCH_READ })).items![0]).toMatchObject({ title: "A", place: 1 });
});

// Covers REQ-CHAT-3
test("CHAT-3: Mark done", async () => {
  givenBooks("A");
  const answer = await claudeChanges("mark_done", "A", { rating: 4 });
  expect(answer.item).toMatchObject({ list: DONE, rating: 4, dateWatchedRead: "18 December 2026" });
  expect(await claudeSees(TO_WATCH_READ)).toEqual([]);
  expect(await claudeSees(DONE)).toEqual(["A"]);
});

// Covers REQ-CHAT-5
test("CHAT-4: Reorder", async () => {
  givenBooks("A", "B", "C");
  await claudeChanges("move_item", "C", { to: "top" });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["C", "A", "B"]);
  await claudeChanges("move_item", "C", { to: "below", otherId: (await read("A")).id });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "C", "B"]);
  await claudeChanges("move_item", "B", { to: "above", otherId: (await read("C")).id });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
  await claudeChanges("move_item", "A", { to: "bottom" });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["B", "C", "A"]);
});

// Covers REQ-CHAT-9, REQ-CHAT-12
test("CHAT-5: Delete through Claude happens at once", async () => {
  givenBooks("C");
  const answer = await claudeChanges("delete_item", "C");
  expect(answer).toEqual({ saved: true, change: expect.any(Number) });
  expect(await claudeSees(TO_WATCH_READ)).toEqual([]);
});

// Covers REQ-CHAT-10
test("CHAT-6: Undo a reorder through Claude", async () => {
  givenBooks("A", "B", "C");
  const { change } = await claudeChanges("move_item", "C", { to: "top" });
  expect((await claude("undo", { change })).tell).toEqual(["Undid: moved C"]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
});

// Covers REQ-CHAT-10
test("CHAT-7: Undelete through Claude", async () => {
  givenBooks("A", "B", "C");
  const { change } = await claudeChanges("delete_item", "B");
  await claude("undo", { change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
});

// Covers REQ-EDIT-6
test("CHAT-9: Browser shows Claude's changes", async () => {
  givenBooks("A", "B");
  await openTab();
  await claude("add_item", { title: "Past Lives" });
  await waitFor(() => expect(card("Past Lives")).toBeDefined(), { timeout: 5_000 });
  await expectTitles(TO_WATCH_READ, ["A", "B", "Past Lives"]);
});

// Covers REQ-CHAT-12
test("CHAT-10: Works with no tab open", async () => {
  await claude("add_item", { title: "Past Lives" });
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
});

// Covers REQ-CHAT-12
test("CHAT-11: Claude's undo ends with the conversation", async () => {
  givenBooks("A", "B");
  const { change } = await claudeChanges("delete_item", "B");
  // A new chat can read everything again, but never gets the number.
  for (const list of [TO_WATCH_READ, DONE]) {
    expect(JSON.stringify(await claude("see_list", { list }))).not.toContain(String(change));
  }
  const answer = await claude("undo", { change: 57 });
  expect(answer.saved).toBe(false);
  expect(answer.tell![0]).toContain("earlier chat");
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A"]);
});

// Covers REQ-CHAT-10
test("CHAT-12: Redo through Claude", async () => {
  givenBooks("A", "B", "C");
  const { change } = await claudeChanges("delete_item", "B");
  await claude("undo", { change });
  expect((await claude("redo", { change })).tell).toEqual(["Redid: deleted B"]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "C"]);
  // And back again, with the same number.
  await claude("undo", { change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
});

// Covers REQ-CHAT-12
test("CHAT-13: Claude sees browser changes", async () => {
  givenBooks("A", "B", "C");
  await openTab();
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
  await click("B", "Delete");
  await settled();
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "C"]);
});

// Covers REQ-CHAT-12
test("CHAT-14: Claude won't undo over a browser change", async () => {
  givenBooks("A", "B", "C");
  const tab = await openTab();
  const { change } = await claudeChanges("move_item", "C", { to: "top" });
  await tab.catchUp();
  await click("C", "Delete");
  await settled();
  const answer = await claude("undo", { change });
  expect(answer).toEqual({ saved: false, tell: ["Can't undo moving C: it was changed in the browser since."] });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "B"]);
});

// Covers REQ-CHAT-12, REQ-ADD-2
test("CHAT-15: Duplicate check uses the latest list", async () => {
  tmdb.entries = [CASINO, CASINO_ROYALE];
  await claude("see_list", { list: TO_WATCH_READ });
  given({ title: "Past Lives", type: "Book", recommender: "Anna" });
  const book = await claude("add_item", { title: "past lives", type: "Book", recommender: "Anna" });
  expect(questions(book.ask)).toEqual(["“Past Lives” is already on To watch / read. Do you still want to add it?"]);
  // No: it's taken back.
  await claude("undo", { change: book.change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Past Lives"]);

  // For a movie, it comes after the title check.
  await givenMatched(CASINO);
  const movie = await claude("add_item", { title: "Casino" });
  expect(questions(movie.ask)).toEqual(["Which one do you mean?"]);
  const { id, version } = movie.item!;
  const picked = await claude("pick_match", { id, version, match: "movie/524", partOf: movie.change });
  expect(questions(picked.ask)).toEqual(["“Casino” is already on To watch / read. Do you still want to add it?"]);
});

// Covers REQ-CHAT-1, REQ-CHAT-3
test("Claude isn't told to ask who recommended an item, but saves it when I say", async () => {
  const added = await claude("add_item", { title: "Piranesi", type: "Book" });
  expect(questions(added.ask)).toEqual([]);
  expect(added.item!.recommender).toBeUndefined();
  const done = await claudeChanges("mark_done", "Piranesi");
  expect(questions(done.ask)).toEqual([]);
  const { id, version } = done.item!;
  const edited = await claude("edit_item", { id, version, field: "recommender", value: "Anna" });
  expect(edited.item).toMatchObject({ list: DONE, recommender: "Anna" });
});

// Covers REQ-CHAT-8
test("CHAT-17: Check a title again through Claude", async () => {
  const id = await givenChecked("Hete");
  expect((await claude("see_item", { id })).item!.label).toBe("can't find in TMDB");
  tmdb.entries = [{ ...HEAT, originalTitle: "Hete" }];
  const checked = await claude("check_title", { id });
  expect(checked.matches).toEqual([{ match: "movie/949", title: "Heat (1995)" }]);
  const picked = await claude("pick_match", { id, version: checked.item!.version, match: "movie/949" });
  expect(picked.item).toMatchObject({ title: "Heat", year: "1995" });
  expect(picked.item!.label).toBeUndefined();
  await claude("undo", { change: picked.change });
  expect((await claude("see_item", { id })).item!.title).toBe("Hete");
});

// Covers REQ-CHAT-4
test("CHAT-18: Move back through Claude", async () => {
  givenBooks("A", "C");
  given({ title: "B", type: "Book", recommender: "Anna" }, DONE);
  await claudeChanges("move_back", "B");
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A", "C", "B"]);
});

// Covers REQ-CHAT-6
test("CHAT-19: Where to watch through Claude", async () => {
  clock.now = new Date("2026-12-01T12:00:00Z");
  const id = await givenMatched(HEAT);
  clock.now = new Date("2026-12-18T12:00:00Z");
  tmdb.entries = [{ ...HEAT, services: { GB: { flatrate: ["BBC iPlayer"] }, FR: { flatrate: ["Canal+"] } } }];
  await openTab();
  const answer = await claude("where_to_watch", { id });
  expect(answer.whereToWatch).toEqual([
    { country: "United Kingdom", services: ["BBC iPlayer"], checked: "18 December 2026" },
    { country: "Spain", services: "not found", checked: "18 December 2026" },
    { country: "Bulgaria", services: "not found", checked: "18 December 2026" },
  ]);
  expect(answer.credit).toContain("JustWatch");
  await waitFor(() => expect(whereToWatch("Heat", "United Kingdom")).toContain("BBC iPlayer"), { timeout: 5_000 });
  expect(whereToWatch("Heat", "United Kingdom")).toContain("18 December 2026");

  const france = await claude("where_to_watch", { id, country: "FR" });
  expect(france.whereToWatch).toEqual([{ country: "France", services: ["Canal+"], checked: "18 December 2026" }]);
  await waitFor(() => expect(whereToWatch("Heat", "France")).toContain("Canal+"), { timeout: 5_000 });
});

// Covers REQ-CHAT-7
test("CHAT-20: Edit through Claude", async () => {
  givenBooks("Heat");
  const answer = await claudeChanges("edit_item", "Heat", { field: "notes", value: "Anna's favourite" });
  expect(answer.item!.notes).toBe("Anna's favourite");
});

// Covers REQ-ADD-2
test("CHAT-21: Not answering Claude's questions", async () => {
  tmdb.entries = [LITTLE_WOMEN_2019, LITTLE_WOMEN_1994];
  await claude("add_item", { title: "Little Women" });
  await openTab();
  expect(card("Little Women")).toContain("pick a match");
});

// --- Agreed with Daniela on 25 December 2026. The exact text for SPEC.md is waiting for her yes. ---

// Covers REQ-CHAT-12
test("CHAT-22: Claude won't undo a move after I changed the item", async () => {
  givenBooks("A", "Heat");
  await openTab();
  const { change } = await claudeChanges("move_item", "Heat", { to: "top" });
  await edit("Heat", "Notes", "Loud");
  await settled();
  expect((await claude("undo", { change })).tell).toEqual(["Can't undo moving Heat: it was changed in the browser since."]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Heat", "A"]);
  expect(card("Heat")).toContain("Loud");
});

// Covers REQ-CHAT-12
test("Claude can undo its edit if I changed another field since, but not if I changed the same one", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab = await openTab();
  const first = await claudeChanges("edit_item", "Heat", { field: "notes", value: "Claude's" });
  await tab.catchUp();
  await edit("Heat", "Genre", "Crime");
  await settled();
  expect((await claude("undo", { change: first.change })).item).toMatchObject({ notes: "Old", genre: "Crime" });

  const second = await claudeChanges("edit_item", "Heat", { field: "notes", value: "Claude's" });
  await tab.catchUp();
  await edit("Heat", "Notes", "Mine");
  await settled();
  const refused = await claude("undo", { change: second.change });
  expect(refused).toMatchObject({ saved: false, tell: ["Can't undo the edit to Heat: it was changed in the browser since."] });
  expect((await claude("see_item", { id: first.item!.id })).item).toMatchObject({ notes: "Mine" });
});

// Covers REQ-CHAT-8
test("CHAT-23: Checking a matched movie again, without picking", async () => {
  const id = await givenMatched(HEAT);
  const expectStillMatched = async () => {
    const { item } = await claude("see_item", { id });
    expect(item).toMatchObject({ title: "Heat", year: "1995", genre: "Crime, Drama, Thriller" });
    expect(item).not.toHaveProperty("label");
  };
  expect((await claude("check_title", { id })).matches).toHaveLength(1);
  await expectStillMatched();
  tmdb.entries = [];
  expect((await claude("check_title", { id })).tell![0]).toContain("keeps its match");
  await expectStillMatched();
  // "None of these" is no pick either.
  const { version } = await read("Heat");
  expect((await claude("pick_match", { id, version, match: "none" })).saved).toBe(false);
  await expectStillMatched();
  tmdb.state = "unreachable";
  await claude("check_title", { id });
  await expectStillMatched();
});

// Covers REQ-ADD-2, CON-10
test("CHAT-24: Not answering about a future year", async () => {
  const added = await claude("add_item", {
    title: "Dune: Part Four", type: "Book", year: "2030", isYearFromUser: true, recommender: "Anna",
  });
  expect(questions(added.ask)).toEqual([FUTURE_YEAR]);
  expect(added.item).not.toHaveProperty("year");
  // Otherwise Claude says it was added with that year.
  expect(added.tell).toEqual([NOT_SAVED("2030")]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Dune: Part Four"]);

  // Yes: the year is part of adding it.
  const { id, version } = added.item!;
  const answered = await claude("edit_item", {
    id, version, field: "year", value: "2030", isYearFromUser: true, confirmed: ["future year"], partOf: added.change,
  });
  expect(answered).toMatchObject({ change: added.change, item: { year: "2030" } });
});

// Covers REQ-CHAT-13 (warnings)
test("CHAT-25: The TMDB key doesn't work", async () => {
  const id = await givenMatched(HEAT);
  tmdb.key = "another key";
  await app.restart();
  const answer = await claude("where_to_watch", { id });
  expect(answer.tell!.join(" ")).toContain("npm run save-tmdb-key");
  expect(JSON.stringify(await claude("see_list", { list: TO_WATCH_READ }))).not.toContain("save-tmdb-key");
});

// Covers REQ-TITLE-3, REQ-TITLE-14
test("CHAT-26: Claude suggests the year", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  const added = await claude("add_item", { title: "Oppenheimer", year: "2023", isYearFromUser: false });
  expect(added.ask).toBeUndefined();
  expect(added.matches).toBeUndefined();
  expect(added.tell).toEqual([SUGGESTED("2023")]);
  expect(added.item).toMatchObject({ year: "2023", yearFrom: "suggested by Claude", genreFrom: "from TMDB" });
  expect(added.item!.label).toBeUndefined();

  await openTab();
  expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)Right year?");
  await click("Oppenheimer", "Yes");
  await waitFor(() => expect(card("Oppenheimer")).toContain("2023 · Drama, History (from TMDB)"));
  expect(card("Oppenheimer")).not.toContain("Right year?");
  await clickUndoBar("Undo");
  await waitFor(() => expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)Right year?"));
  await click("Oppenheimer", "No");
  // Another one: the year Claude suggested isn't mine, so nothing is asked about it.
  await pick("Oppenheimer (1980, TV show)");
  await waitFor(() => expect(card("Oppenheimer")).toContain("1980 · Drama (from TMDB)"));
  await settled();
  expectNoQuestion();
});

// Covers REQ-CHAT-1, REQ-TITLE-14
test("CHAT-27: Claude adds movies from a file", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  // The year in my file is mine, not Claude's.
  const added = await claude("add_item", { title: "Oppenheimer", year: "2023", isYearFromUser: true });
  expect(added.ask).toBeUndefined();
  expect(added.matches).toBeUndefined();
  expect(added.tell).toBeUndefined();
  expect(added.item).toMatchObject({ year: "2023", yearFrom: "from TMDB", genre: "Drama, History" });
  expect(added.item!.label).toBeUndefined();
  await openTab();
  expect(card("Oppenheimer")).toContain("2023 · Drama, History (from TMDB)");
});

// Covers REQ-TITLE-14, REQ-EDIT-5
test("picking the same match makes the year TMDB's, and undo and redo bring back who it's from", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  await claude("add_item", { title: "Oppenheimer", year: "2023" });
  await openTab();
  const suggested = () => waitFor(() => expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)"));
  await click("Oppenheimer", "No");
  await pick("Oppenheimer (2023)");
  const fromTmdb = () => waitFor(() => expect(card("Oppenheimer")).toContain("2023 · Drama, History (from TMDB)"));
  await fromTmdb();
  await settled();
  expectNoQuestion();
  await clickUndoBar("Undo");
  await suggested();
  await clickUndoBar("Redo");
  await fromTmdb();
  await clickUndoBar("Undo");
  await suggested();
  // A deleted movie comes back with it too.
  await click("Oppenheimer", "Delete");
  await expectTitles(TO_WATCH_READ, []);
  await clickUndoBar("Undo");
  await suggested();
  // Undoing a year I type gives Claude's back.
  await edit("Oppenheimer", "Year", "1980");
  await waitFor(() => expect(card("Oppenheimer")).toContain("1980 · Drama (from TMDB)"));
  expect(card("Oppenheimer")).not.toContain("Right year?");
  await clickUndoBar("Undo");
  await suggested();
});

// Covers REQ-TITLE-3, REQ-TITLE-7, REQ-TITLE-8
test("looking at the matches again changes nothing until I pick one", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  await claude("add_item", { title: "Oppenheimer", year: "2023" });
  await openTab();
  await click("Oppenheimer", "No");
  await expectMatches("Oppenheimer (1980, TV show)", "Oppenheimer (2023)", "Oppenheimer: The Real Story (2023)");
  expect(card("Oppenheimer")).not.toContain("pick a match");
  await user.keyboard("{Escape}");
  await settled();
  const unchanged = () => {
    expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)");
    expect(card("Oppenheimer")).toContain("Drama, History (from TMDB)");
  };
  unchanged();
  tmdb.entries = [];
  await click("Oppenheimer", "No");
  await expectMessage("“Oppenheimer” isn't in TMDB. It keeps its match.");
  unchanged();
  tmdb.state = "unreachable";
  await click("Oppenheimer", "No");
  await expectMessage("Couldn't check “Oppenheimer”: TMDB can't be reached. Try again later.");
  unchanged();
});

// Covers REQ-TITLE-14
test("a year is only mine if Claude says it came from me", async () => {
  tmdb.entries = [];
  const unsaid = await claude("add_item", { title: "Home film", year: "2019" });
  expect(unsaid.item).toMatchObject({ year: "2019", yearFrom: "suggested by Claude", label: "can't find in TMDB" });
  expect(unsaid.tell).toContain(SUGGESTED("2019"));
  const mine = await claude("add_item", { title: "My film", year: "2019", isYearFromUser: true });
  expect(mine.item!.yearFrom).toBe("added by me");
  expect(mine.tell).not.toContain(SUGGESTED("2019"));
  // No year, so nobody suggested one.
  expect((await claude("add_item", { title: "Third film", isYearFromUser: false })).tell!.join()).not.toContain("suggested");

  // I say it's right, so now it's mine. Claude can't make it its own again by saving the same year.
  const agreed = await claudeChanges("edit_item", "Home film", { field: "year", value: "2019", isYearFromUser: true });
  expect(agreed.item!.yearFrom).toBe("added by me");
  const same = await claudeChanges("edit_item", "Home film", { field: "year", value: "2019" });
  expect(same.item!.yearFrom).toBe("added by me");
  expect(same.tell).toBeUndefined();
  const other = await claudeChanges("edit_item", "Home film", { field: "year", value: "2018" });
  expect(other.item!.yearFrom).toBe("suggested by Claude");
  expect(other.tell).toEqual([SUGGESTED("2018")]);

  // A book has no matches to show, so it's not a button.
  await claude("add_item", { title: "Piranesi", type: "Book", year: "2020" });
  await openTab();
  expect(card("Piranesi")).toContain("2020 (suggested by Claude)");
  expect(within(row("Piranesi")).queryByRole("button", { name: "Yes" })).toBeNull();
  expect(within(row("Home film")).getByRole("button", { name: "Yes" })).toBeTruthy();
});

// Covers REQ-TITLE-3, REQ-TITLE-14, REQ-TITLE-15
test("if the year Claude suggested isn't TMDB's, I pick, and TMDB's year replaces it without a question", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  const added = await claude("add_item", { title: "Heat", year: "1996" });
  expect(questions(added.ask)).toEqual(["Which one do you mean?"]);
  // "pick a match" shows the same matches, so there's no second button.
  await openTab();
  expect(card("Heat")).toContain("1996 (suggested by Claude)");
  expect(card("Heat")).toContain("pick a match");
  expect(card("Heat")).not.toContain("Right year?");
  const picked = await claude("pick_match", { ...added.item, match: "movie/949", partOf: added.change });
  expect(picked.ask).toBeUndefined();
  expect(picked.item).toMatchObject({ year: "1995", yearFrom: "from TMDB" });
});

// Covers REQ-TITLE-3, REQ-TITLE-14
test("the year Claude suggested stays when I correct the title, or if TMDB has no year", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  await claude("add_item", { title: "Openhaimer", year: "2023", genre: "War" });
  await openTab();
  // My genre is still mine.
  await waitFor(() => expect(card("Openhaimer")).toContain("War (added by me)"));
  // The app picks the match, not me.
  await edit("Openhaimer", "Title", "Oppenheimer");
  await waitFor(() => expect(card("Oppenheimer")).toContain("TMDB calls this Drama, History"));
  expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)");
  await settled();
  expectNoQuestion();

  tmdb.entries = [{ id: 8, title: "Zorblax" }, { id: 9, title: "Zorblax 2" }];
  await claude("add_item", { title: "Zorblax", year: "2019" });
  const { id, version } = await read("Zorblax");
  const picked = await claude("pick_match", { id, version, match: "movie/8" });
  expect(picked.item).toMatchObject({ year: "2019", yearFrom: "suggested by Claude" });
});

// Covers REQ-TITLE-14
test("saying Claude's year is right: mine if TMDB doesn't have the movie, and the same in the chat", async () => {
  // It's in the future, but it's saved already, so the app doesn't ask if I'm sure.
  tmdb.entries = [{ id: 1, title: "The Odyssey", year: 2027, genres: ["Action"] }];
  await claude("add_item", { title: "The Odyssey", year: "2027" });
  await claude("add_item", { title: "Home film", year: "2019" });
  await openTab();
  await click("Home film", "Yes");
  await waitFor(() => expect(card("Home film")).toContain("2019 (added by me)"));
  expect(card("Home film")).toContain("can't find in TMDB");
  expect(card("Home film")).not.toContain("Right year?");
  await click("The Odyssey", "Yes");
  await waitFor(() => expect(card("The Odyssey")).toContain("2027 · Action (from TMDB)"));
  await settled();
  expectNoQuestion();

  await clickUndoBar("Undo");
  const agreed = await claudeChanges("edit_item", "The Odyssey", { field: "year", value: "2027", isYearFromUser: true });
  expect(agreed.ask).toBeUndefined();
  expect(agreed.item).toMatchObject({ year: "2027", yearFrom: "from TMDB" });
});

// Covers REQ-TITLE-14, REQ-WATCH-4
test("if TMDB corrects the year that Claude suggested, only TMDB's is left, also after undo", async () => {
  tmdb.entries = [OPPENHEIMER];
  for (const agreed of [true, false]) {
    const { item, change } = await claude("add_item", { title: "Oppenheimer", year: "2023" });
    const { id } = item!;
    if (agreed) {
      const yes = await claude("edit_item", { ...item, field: "year", value: "2023", isYearFromUser: true });
      expect(yes.item).toMatchObject({ yearFrom: "from TMDB" });
      tmdb.entries = [{ ...OPPENHEIMER, year: 2024 }];
      await app.checks.lookUp(id);
      await claude("undo", { change: yes.change });
    } else {
      tmdb.entries = [{ ...OPPENHEIMER, year: 2024 }];
      await app.checks.lookUp(id);
    }
    expect((await claude("see_item", { id })).item).toMatchObject({ year: "2024", yearFrom: "from TMDB" });
    await claude("undo", { change });
    tmdb.entries = [OPPENHEIMER];
  }
});

// Covers REQ-TITLE-19
test("TITLE-38: I delete the year", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  await claude("add_item", { title: "Oppenheimer", year: "2023" });
  await openTab();
  const field = await edit("Oppenheimer", "Year", "");
  await expectMatches("Oppenheimer (1980, TV show)", "Oppenheimer (2023)", "Oppenheimer: The Real Story (2023)");
  await user.keyboard("{Escape}");
  await settled();
  expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)");
  expect(field.value).toBe("2023");

  await edit("Oppenheimer", "Year", "");
  await pick("Oppenheimer (1980, TV show)");
  await waitFor(() => expect(card("Oppenheimer")).toContain("1980 · Drama (from TMDB)"));
  await clickUndoBar("Undo");
  expect(card("Oppenheimer")).toContain("2023 (suggested by Claude)");
  expect(card("Oppenheimer")).toContain("Drama, History (from TMDB)");
});

// Covers REQ-TITLE-19, REQ-CHAT-7
test("changing a movie's year through Claude checks it in TMDB too", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS];
  await givenMatched(OPPENHEIMER);
  const wrong = await claudeChanges("edit_item", "Oppenheimer", { field: "year", value: "1996", isYearFromUser: true });
  expect(wrong.saved).toBe(false);
  expect(questions(wrong.ask)).toEqual(["TMDB has no “Oppenheimer” from 1996. Are you sure?"]);
  expect(wrong.item).toMatchObject({ year: "2023", yearFrom: "from TMDB" });
  const sure = await claudeChanges("edit_item", "Oppenheimer", {
    field: "year", value: "1996", isYearFromUser: true, confirmed: ["year not in TMDB"],
  });
  expect(sure).toMatchObject({ saved: true, item: { year: "1996", yearFrom: "added by me", label: "can't find in TMDB" } });
  expect(sure.item).not.toHaveProperty("genre");
  await claude("undo", { change: sure.change });

  const right = await claudeChanges("edit_item", "Oppenheimer", { field: "year", value: "1980" });
  expect(right).toMatchObject({ saved: true, tell: [SUGGESTED("1980")], item: { year: "1980", yearFrom: "suggested by Claude", genre: "Drama" } });

  // Deleting the year that Claude suggested asks which one.
  const deleted = await claudeChanges("edit_item", "Oppenheimer", { field: "year", value: "" });
  expect(deleted.saved).toBe(false);
  expect(questions(deleted.ask)).toEqual(["Which one do you mean?"]);
  expect(deleted.matches).toHaveLength(3);
  const picked = await claudeChanges("pick_match", "Oppenheimer", { match: "tv/5834" });
  expect(picked.item).toMatchObject({ year: "1980", yearFrom: "from TMDB" });

  // One that I gave is TMDB's too, and that can't be deleted.
  const mine = await claudeChanges("edit_item", "Oppenheimer", { field: "year", value: "2023", isYearFromUser: true });
  expect(mine).toMatchObject({ saved: true, item: { year: "2023", yearFrom: "from TMDB", genre: "Drama, History" } });
  const kept = await claudeChanges("edit_item", "Oppenheimer", { field: "year", value: "" });
  expect(kept.ask).toBeUndefined();
  expect(kept.item).toMatchObject({ year: "2023", yearFrom: "from TMDB", genre: "Drama, History" });
});

// Covers REQ-ADD-2, REQ-TITLE-14
test("picking the same match again doesn't ask about a duplicate I already said yes to", async () => {
  tmdb.entries = [OPPENHEIMER];
  await givenMatched(OPPENHEIMER, {}, DONE);
  await claude("add_item", { title: "Oppenheimer", year: "2023" });
  await openTab();
  await click("Oppenheimer", "No");
  await pick("Oppenheimer (2023)");
  await waitFor(() => expect(card("Oppenheimer")).toContain("2023 · Drama, History (from TMDB)"));
  await settled();
  expectNoQuestion();
});

// Covers REQ-TITLE-3, REQ-TITLE-14, REQ-ADD-2
test("a year in the future that Claude suggests picks the match too", async () => {
  tmdb.entries = [{ id: 1, title: "The Odyssey", year: 2027 }, { id: 2, title: "The Odyssey", year: 1997 }];
  const added = await claude("add_item", { title: "The Odyssey", year: "2027" });
  expect(added.ask).toBeUndefined();
  expect(added.tell).toEqual([SUGGESTED("2027")]);
  expect(added.item).toMatchObject({ year: "2027", yearFrom: "suggested by Claude" });
  // It's all one change.
  await claude("undo", { change: added.change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual([]);
});


// Covers REQ-CHAT-13 (warnings), CON-7
test("Claude gets the backup warning, and nothing when the backup worked", async () => {
  await claude("see_list", { list: DONE });
  await app.backups.finished();
  expect(await claude("see_list", { list: DONE })).not.toHaveProperty("backupWarning");
  drive.folder = null;
  clock.now = new Date("2026-12-19T12:00:00Z");
  await claude("see_list", { list: DONE });
  await app.backups.finished();
  expect((await claude("see_list", { list: DONE })).backupWarning).toBe(
    "Backed up on this laptop only: Google Drive isn't available.",
  );
  expect(places.googleDrive()).toBeNull();
});

// --- The same rules as in the browser (REQ-CHAT-12) ---

// Covers REQ-CHAT-12, REQ-EDIT-6
test("Claude can't replace what I changed since it read the item", async () => {
  givenBooks("Heat");
  const seen = await read("Heat");
  await openTab();
  await edit("Heat", "Notes", "Mine");
  await settled();
  const refused = await claude("edit_item", { ...seen, field: "notes", value: "Claude's" });
  expect(refused).toMatchObject({ saved: false, item: { notes: "Mine" } });
  // Another field is fine, and the answer brings the latest version.
  const saved = await claude("edit_item", { ...seen, field: "genre", value: "Crime" });
  expect(saved.item).toMatchObject({ notes: "Mine", genre: "Crime" });
  await claude("edit_item", { id: seen.id, version: saved.item!.version, field: "notes", value: "Mine, and Claude's" });
  expect((await claude("see_item", { id: seen.id })).item!.notes).toBe("Mine, and Claude's");
});

// Covers REQ-CHAT-12, REQ-EDIT-6
test("an item I deleted since can't be changed", async () => {
  givenBooks("Heat");
  const seen = await read("Heat");
  await openTab();
  await click("Heat", "Delete");
  await settled();
  const answer = await claude("mark_done", seen);
  expect(answer.saved).toBe(false);
  expect(answer.tell![0]).toContain("isn't on the list any more");
});

// Covers REQ-ADD-3, REQ-EDIT-3
test("renaming to a duplicate through Claude asks first, and only a yes changes it", async () => {
  givenBooks("Piranesi", "Piranesy");
  const seen = await read("Piranesy");
  const rename = { ...seen, field: "title", value: "Piranesi" };
  const asked = await claude("edit_item", rename);
  expect(asked.saved).toBe(false);
  expect(questions(asked.ask)).toEqual(["“Piranesi” is already on To watch / read. Do you still want to change it?"]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Piranesi", "Piranesy"]);
  await claude("edit_item", { ...rename, confirmed: ["duplicate"] });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Piranesi", "Piranesi"]);
});

// Covers REQ-ADD-3, REQ-EDIT-3, REQ-TITLE-12
test("renaming a movie to a duplicate that TMDB doesn't know asks too", async () => {
  await givenChecked("Home film");
  await givenChecked("Home movie");
  const asked = await claudeChanges("edit_item", "Home movie", { field: "title", value: "Home film" });
  expect(asked.saved).toBe(false);
  expect(questions(asked.ask)).toEqual(["“Home film” is already on To watch / read. Do you still want to change it?"]);
  // Not answered, so it isn't changed.
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Home film", "Home movie"]);
  const { id, version } = asked.item!;
  const changed = await claude("edit_item", { id, version, field: "title", value: "Home film", confirmed: ["duplicate"] });
  expect(changed.ask).toBeUndefined();
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Home film", "Home film"]);
  await claude("undo", { change: changed.change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Home film", "Home movie"]);
});

// Covers REQ-ADD-3, REQ-EDIT-3, REQ-TITLE-12
test("renaming a movie to a duplicate match: not answering takes the new title back", async () => {
  await givenMatched(CASINO);
  const id = await givenMatched(HEAT);
  const renamed = await claudeChanges("edit_item", "Heat", { field: "title", value: "Casin" });
  expect(renamed).toMatchObject({ saved: true, matches: [{ match: "movie/524" }], item: { label: "pick a match" } });
  const pick = { id, match: "movie/524", partOf: renamed.change };
  const asked = await claude("pick_match", { ...pick, version: renamed.item!.version });
  expect(asked.saved).toBe(false);
  expect(questions(asked.ask)).toEqual(["“Casino” is already on To watch / read. Do you still want to change it?"]);
  expect((await claude("see_item", { id })).item).toMatchObject({ title: "Heat", year: "1995" });

  const picked = await claude("pick_match", { ...pick, version: asked.item!.version, confirmed: ["duplicate"] });
  expect(picked).toMatchObject({ saved: true, change: renamed.change, item: { title: "Casino" } });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Casino", "Casino"]);
  await claude("undo", { change: renamed.change });
  expect((await claude("see_item", { id })).item).toMatchObject({ title: "Heat", year: "1995" });
});

// Covers REQ-TITLE-15
test("TMDB's year replaces mine through Claude too, without asking, and my genre stays", async () => {
  tmdb.entries = [HEAT];
  const id = await givenChecked("Heat", { year: "1996", genre: "Cops" });
  const { version } = await read("Heat");
  const replaced = await claude("pick_match", { id, version, match: "movie/949" });
  expect(replaced).toMatchObject({
    saved: true, item: { year: "1995", yearFrom: "from TMDB", genre: "Cops", tmdbGenre: "Crime, Drama, Thriller" },
  });
  expect(replaced.ask).toBeUndefined();

  // While adding, only the duplicate is asked about.
  const added = await claude("add_item", { title: "Heat", year: "1996", isYearFromUser: true, recommender: "Anna" });
  const picked = await claude("pick_match", { ...added.item, match: "movie/949", partOf: added.change });
  expect(questions(picked.ask)).toEqual(["“Heat” is already on To watch / read. Do you still want to add it?"]);
  expect(picked.item).toMatchObject({ year: "1995", yearFrom: "from TMDB" });
});

// Covers REQ-TITLE-5, REQ-TITLE-6, REQ-ADD-2
test("a movie TMDB doesn't know, or can't check, is still added, and a duplicate is asked about", async () => {
  const unknown = await claude("add_item", { title: "Home film" });
  expect(unknown.item!.label).toBe("can't find in TMDB");
  expect(unknown.tell![0]).toContain("isn't in TMDB");
  expect(questions(unknown.ask)).toEqual([]);
  tmdb.state = "unreachable";
  const unchecked = await claude("add_item", { title: "home film" });
  expect(unchecked.item!.label).toBe("not verified, TMDB unreachable");
  expect(questions(unchecked.ask)).toEqual(["“Home film” is already on To watch / read. Do you still want to add it?"]);
});

// Covers REQ-TITLE-3, REQ-TITLE-17
test("the only match, with the same title, is picked when I add a movie through Claude", async () => {
  tmdb.entries = [HEAT];
  const added = await claude("add_item", { title: "heat" });
  expect(added).toMatchObject({ saved: true, item: { title: "Heat", year: "1995" } });
  expect(added.ask).toBeUndefined();
  expect(added.matches).toBeUndefined();
  const again = await claude("add_item", { title: "Heat" });
  expect(questions(again.ask)).toEqual(["“Heat” is already on To watch / read. Do you still want to add it?"]);
  await claude("undo", { change: again.change });
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Heat"]);
});

// Covers REQ-TITLE-3, REQ-ADD-2
test("a year in the future through Claude: TMDB's is saved without a question, and with another one I pick", async () => {
  tmdb.entries = [{ id: 393209, title: "Avatar 5", year: 2031 }];
  const other = await claude("add_item", { title: "Avatar 5", year: "2030", isYearFromUser: true });
  expect(questions(other.ask)).toEqual([FUTURE_YEAR, "Which one do you mean?"]);
  expect(other.tell).toEqual([NOT_SAVED("2030")]);
  expect(other.item).not.toHaveProperty("year");
  await claude("undo", { change: other.change });
  const same = await claude("add_item", { title: "Avatar 5", year: "2031", isYearFromUser: true });
  expect(same.ask).toBeUndefined();
  expect(same.tell).toBeUndefined();
  expect(same.item).toMatchObject({ year: "2031", yearFrom: "from TMDB" });
  expect(same.item!.label).toBeUndefined();

  // TMDB doesn't know the year, so I still have to be sure of mine.
  tmdb.entries = [{ id: 8, title: "Zorblax" }];
  const unknown = await claude("add_item", { title: "Zorblax", year: "2031", isYearFromUser: true });
  expect(questions(unknown.ask)).toEqual([FUTURE_YEAR]);
  expect(unknown.tell).toEqual([NOT_SAVED("2031")]);
  expect(unknown.item!.label).toBeUndefined();
  expect(unknown.item).not.toHaveProperty("year");
});

// Covers REQ-TITLE-3, CON-10
test("with the only match picked, Claude still hears that a text was too long, and if TMDB goes away, it asks which one", async () => {
  tmdb.entries = [HEAT, CASINO];
  const added = await claude("add_item", { title: "Heat", genre: "x".repeat(101) });
  expect(added.tell!.join(" ")).toContain("100 characters");
  await claude("undo", { change: added.change });
  vi.spyOn(app.tmdb, "details").mockRejectedValueOnce(new Unreachable("connection"));
  const unsaved = await claude("add_item", { title: "Casino" });
  expect(unsaved).toMatchObject({ saved: true, matches: [{ match: "movie/524" }], item: { label: "pick a match" } });
  expect(questions(unsaved.ask)).toEqual(["Which one do you mean?"]);
});

// Covers REQ-TITLE-3, REQ-EDIT-3
test("the only match is picked when I change a title through Claude, and a duplicate is asked about first", async () => {
  await givenMatched(HEAT);
  await givenMatched(CASINO);
  const asked = await claudeChanges("edit_item", "Casino", { field: "title", value: "Heat" });
  expect(asked.saved).toBe(false);
  expect(questions(asked.ask)).toEqual(["“Heat” is already on To watch / read. Do you still want to change it?"]);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Heat", "Casino"]);
  const saved = await claudeChanges("edit_item", "Casino", { field: "title", value: "Heat", confirmed: ["duplicate"] });
  expect(saved).toMatchObject({ saved: true, item: { title: "Heat", year: "1995" } });
  expect(saved.ask).toBeUndefined();
});

// Covers REQ-TITLE-3
test("none of the matches is right", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  given({ title: "Heat", recommender: "Anna" }, DONE);
  const added = await claude("add_item", { title: "Heat" });
  expect(questions(added.ifNotPicked)).toEqual(["“Heat” is already on Done. Do you still want to add it?"]);
  const answer = await claude("pick_match", { ...added.item, match: "none", partOf: added.change });
  expect(answer.item!.label).toBe("can't find in TMDB");
  expect(questions(answer.ask)).toEqual(["“Heat” is already on Done. Do you still want to add it?"]);
});

// Covers REQ-CHAT-3, REQ-DONE-3
test("a day I tell Claude is saved the way the calendar saves it", async () => {
  givenBooks("A");
  const done = await claudeChanges("mark_done", "A", { dateWatchedRead: "2026-12-05" });
  expect(done.item!.dateWatchedRead).toBe("5 December 2026");
  const { id, version } = done.item!;
  const edited = await claude("edit_item", { id, version, field: "dateWatchedRead", value: "2026-11-30" });
  expect(edited.item!.dateWatchedRead).toBe("30 November 2026");
  // Not a day, so it's saved as the words it is.
  const rough = await claudeChanges("edit_item", "A", { field: "dateWatchedRead", value: "2026-02-30" });
  expect(rough.item!.dateWatchedRead).toBe("2026-02-30");
});

// Covers REQ-CHAT-3, REQ-CHAT-12
test("Claude can't save anything but Yes or No in would recommend, or join another edit to an earlier change", async () => {
  givenBooks("A");
  await expect(claudeChanges("mark_done", "A", { wouldRecommend: "Maybe" })).rejects.toThrow("Yes or No");
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A"]);
  const { change } = await claudeChanges("mark_done", "A");
  await expect(claudeChanges("edit_item", "A", { field: "notes", value: "Good", partOf: change })).rejects.toThrow("partOf");
});

// Covers REQ-DONE-3, REQ-DONE-4, CON-10
test("marking done through Claude keeps what's there, unless I give something new", async () => {
  const [id] = givenBooks("A");
  await claudeChanges("mark_done", "A", { rating: 4, dateWatchedRead: "in May", wouldRecommend: "Yes" });
  const back = await claudeChanges("move_back", "A");
  expect(back.item).not.toHaveProperty("rating");
  const again = await claudeChanges("mark_done", "A", { rating: 5 });
  // Except the date: this time it's today's.
  expect(again.item).toMatchObject({ rating: 5, dateWatchedRead: "18 December 2026", wouldRecommend: "Yes" });

  // It's already done, so there's nothing to do.
  const twice = await claude("mark_done", { ...again.item });
  expect(twice).toMatchObject({ saved: false, tell: ["A is already on Done."] });
  expect((await claude("see_item", { id })).item!.rating).toBe(5);

  await claudeChanges("move_back", "A");
  const refused = await claudeChanges("mark_done", "A", { rating: 7 });
  expect(refused).toMatchObject({ saved: true, tell: ["The rating must be 1 to 5."], item: { rating: 5 } });
});

// Covers CON-10, REQ-EDIT-4
test("limits and refusals are passed on to Claude", async () => {
  givenBooks("Heat");
  const cut = await claudeChanges("edit_item", "Heat", { field: "genre", value: "x".repeat(101) });
  expect(cut.tell).toEqual(["Genres can be up to 100 characters. The rest was cut."]);
  const blank = await claudeChanges("edit_item", "Heat", { field: "title", value: " " });
  expect(blank).toMatchObject({ saved: false, tell: ["A title is needed."] });
  await expect(claudeChanges("edit_item", "Heat", { field: "dateAdded", value: "today" })).rejects.toThrow("unknown field");
});

// Covers REQ-CHAT-10
test("Claude undoes several changes, newest first, also an add it edited afterwards", async () => {
  givenBooks("A");
  const added = await claude("add_item", { title: "Heat", type: "Book", recommender: "Anna" });
  const edited = await claudeChanges("edit_item", "Heat", { field: "notes", value: "Loud" });
  const moved = await claudeChanges("move_item", "Heat", { to: "top" });

  // Not the add first: the later changes would be lost.
  expect((await claude("undo", { change: added.change })).tell![0]).toContain("Undo that one first");
  for (const { change } of [moved, edited, added]) expect((await claude("undo", { change })).saved).toBe(true);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A"]);
  for (const { change } of [added, edited, moved]) expect((await claude("redo", { change })).saved).toBe(true);
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["Heat", "A"]);
  expect((await claude("redo", { change: moved.change })).tell![0]).toContain("isn't undone");
});

// Covers CON-8
test("after a restore, Claude's numbers and versions from before don't count", async () => {
  givenBooks("A", "B");
  const seen = await read("A");
  const { change } = await claudeChanges("delete_item", "B");
  const { startAfresh } = await import("../server/database.ts");
  startAfresh(app.database);
  expect((await claude("undo", { change })).saved).toBe(false);
  const answer = await claude("delete_item", seen);
  expect(answer.saved).toBe(false);
  expect(answer.tell![0]).toContain("backup was restored");
  expect(await claudeSees(TO_WATCH_READ)).toEqual(["A"]);
});

// Covers REQ-TITLE-7, REQ-TITLE-10
test("using my list through Claude checks waiting movies again", async () => {
  tmdb.state = "unreachable";
  const id = await givenChecked("Heat");
  tmdb.state = "works";
  tmdb.entries = [HEAT];
  await claude("see_list", { list: TO_WATCH_READ });
  await app.checks.finished();
  expect((await claude("see_item", { id })).item!.label).toBe("pick a match");
});

// Covers REQ-WATCH-4, REQ-WATCH-5, REQ-TITLE-11
test("where to watch, when it can't be known", async () => {
  const unmatched = await givenChecked("Home film");
  expect(await claude("where_to_watch", { id: unmatched })).toMatchObject({ whereToWatch: "unknown" });
  const [book] = givenBooks("Piranesi");
  expect((await claude("where_to_watch", { id: book })).tell![0]).toContain("only for movies");

  const id = await givenMatched(HEAT);
  await expect(claude("where_to_watch", { id, country: "Atlantis" })).rejects.toThrow("two-letter code");
  tmdb.state = "unreachable";
  clock.now = new Date("2026-12-20T12:00:00Z");
  const old = await claude("where_to_watch", { id });
  expect(old.tell![0]).toContain("Couldn't refresh where to watch Heat");
  expect(old.whereToWatch![0]).toMatchObject({ checked: "18 December 2026" });
});

// Covers REQ-CHAT-2
test("a long list comes in parts, with long notes cut", async () => {
  const titles = Array.from({ length: 205 }, (_, index) => `Book ${index + 1}`);
  givenBooks(...titles);
  const id = given({ title: "Long", type: "Book", recommender: "Anna", notes: "x".repeat(1_000) });
  const first = await claude("see_list", { list: TO_WATCH_READ });
  expect(first.items).toHaveLength(200);
  expect(first).toMatchObject({ count: 206, more: expect.stringContaining("201") });
  const rest = await claude("see_list", { list: TO_WATCH_READ, from: 201 });
  expect(rest.items!.map(({ place }) => place)).toEqual([201, 202, 203, 204, 205, 206]);
  expect(rest).not.toHaveProperty("more");
  expect(rest.items!.at(-1)!.notes!.length).toBeLessThan(300);
  expect((await claude("see_item", { id })).item!.notes).toHaveLength(1_000);
});
