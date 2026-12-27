import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { isSameTitle } from "../server/second-try.ts";
import { Unreachable } from "../server/tmdb.ts";
import {
  add, answer, app, card, DONE, checked, claude, click, clickUndoBar, closeTab, edit, expectMatches, expectMessage, expectNoMessages,
  expectNoQuestion, expectQuestion, expectTitles, expectUnsavedBox, given, givenChecked, givenMatched, openTab, pick, pressCmdZ, reopenTab,
  row, settled, tmdb, titles, TO_WATCH_READ, typeInField, undoBar, user, whereToWatch,
} from "./harness.tsx";
import {
  BUDAPEST, CASINO, CASINO_ROYALE, DARK, DUNE, type Entry, HEAT, HEAT_1986, LITTLE_WOMEN_1994, LITTLE_WOMEN_2019,
  OPPENHEIMER, OTHER_OPPENHEIMERS,
} from "./pretend-tmdb.ts";

const NOT_IN_TMDB = (title: string) =>
  `Just so you know, “${title}” isn't in TMDB. I saved it anyway. If you change the title, I'll check it again.`;
const MAY_BE_OLD = "These details may be for the old title. Pick a match to update them.";

const addMovie = (title: string, fields: Record<string, string> = {}) =>
  add({ Title: title, "Recommended by": "Anna", ...fields });

async function expectCard(title: string, ...texts: string[]) {
  await waitFor(() => {
    for (const text of texts) expect(card(title)).toContain(text);
  });
}

const changeType = async (title: string, type: string) => {
  await click(title, "Edit");
  await user.selectOptions(within(row(title)).getByLabelText("Type"), type);
};

// Covers REQ-TITLE-1, REQ-TITLE-3, REQ-TITLE-4
test("TITLE-1: Near-miss title", async () => {
  tmdb.entries = [BUDAPEST];
  await openTab();
  await addMovie("Grand Budapest Hotel");
  await expectMatches("The Grand Budapest Hotel (2014)");
  await pick("The Grand Budapest Hotel (2014)");
  await expectTitles(TO_WATCH_READ, ["The Grand Budapest Hotel"]);
  await expectCard("The Grand Budapest Hotel", "2014 · Comedy (from TMDB)");
});

// Covers REQ-TITLE-3, REQ-TITLE-4
test("TITLE-2: Same title, different years", async () => {
  tmdb.entries = [LITTLE_WOMEN_2019, LITTLE_WOMEN_1994];
  await openTab();
  await addMovie("Little Women");
  const matches = await expectMatches("Little Women (2019)", "Little Women (1994)");
  const posters = [...matches.getByRole("button", { name: "Little Women (2019)" }).querySelectorAll("img")];
  expect(posters.map((poster) => poster.src)).toEqual(["https://image.tmdb.org/t/p/w92/331482.jpg"]);
  await pick("Little Women (1994)");
  await expectCard("Little Women", "1994 · Drama (from TMDB)");
});

// Covers REQ-TITLE-5
test("TITLE-3: No match", async () => {
  tmdb.entries = [HEAT];
  await openTab();
  await addMovie("Zorblax and the Quiet Teapot");
  await expectCard("Zorblax and the Quiet Teapot", "can't find in TMDB");
  await expectMessage(NOT_IN_TMDB("Zorblax and the Quiet Teapot"));
  expectNoQuestion();
});

// Covers REQ-TITLE-6, REQ-TITLE-10
test("TITLE-4: TMDB unreachable", async () => {
  tmdb.state = "unreachable";
  await openTab();
  await addMovie("Heat");
  await expectMessage(
    "Couldn't check “Heat”: TMDB can't be reached. I saved it anyway, and I'll check it again the next time you use your list.",
  );
  await expectCard("Heat", "not verified, TMDB unreachable");
  expectNoQuestion();
});

// Covers REQ-TITLE-11, REQ-TITLE-14
test("TITLE-5: No match, year and genre added by me", async () => {
  await openTab();
  await addMovie("Anna's film", { Year: "2021", Genre: "Drama" });
  await expectCard("Anna's film", "can't find in TMDB", "2021 · Drama (added by me)", "Where to watch: unknown");
});

// Covers REQ-TITLE-12
test("TITLE-6: Changing the title runs the check again", async () => {
  await givenChecked("Grand Budapest");
  tmdb.entries = [BUDAPEST];
  await openTab();
  expect(card("Grand Budapest")).toContain("can't find in TMDB");
  await edit("Grand Budapest", "Title", "Grand Budapest Hotel");
  await expectMatches("The Grand Budapest Hotel (2014)");
  await pick("The Grand Budapest Hotel (2014)");
  await expectTitles(TO_WATCH_READ, ["The Grand Budapest Hotel"]);
  await expectCard("The Grand Budapest Hotel", "2014 · Comedy (from TMDB)");
  expect(within(row("The Grand Budapest Hotel")).queryByText(/can't find|pick a match|not checked/)).toBeNull();
});

// Covers REQ-TITLE-15
test("TITLE-8: My genre differs from TMDB's", async () => {
  tmdb.entries = [BUDAPEST];
  await givenChecked("Grand Budapest Hotel", { genre: "Adventure" });
  await openTab();
  await click("Grand Budapest Hotel", "pick a match");
  await pick("The Grand Budapest Hotel (2014)");
  await expectCard("The Grand Budapest Hotel", "Adventure (added by me)", "TMDB calls this Comedy");
  await click("The Grand Budapest Hotel", "Use TMDB's genre");
  await expectCard("The Grand Budapest Hotel", "Comedy (from TMDB)");
  expect(card("The Grand Budapest Hotel")).not.toMatch(/Adventure|TMDB calls this/);
});

// Covers REQ-TITLE-14
test("if I clear the genre I typed, TMDB's comes back", async () => {
  await givenMatched(HEAT, { genre: "Cops" });
  await openTab();
  await expectCard("Heat", "Cops (added by me)");
  await edit("Heat", "Genre", "");
  await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
  expect(card("Heat")).not.toContain("Cops");
});

// Covers REQ-TITLE-16
test("TITLE-9: Books aren't checked", async () => {
  tmdb.entries = [{ id: 1, title: "Piranesi", year: 2027 }];
  await openTab();
  await addMovie("Piranesi", { Type: "Book" });
  await expectTitles(TO_WATCH_READ, ["Piranesi"]);
  await checked();
  expectNoQuestion();
  expect(tmdb.asked).toEqual([]);
  expect(card("Piranesi")).not.toMatch(/TMDB|checked|match|Where to watch/);
});

// Covers REQ-TITLE-7
test("TITLE-10: Unreachable movie is checked again automatically", async () => {
  tmdb.state = "unreachable";
  await givenChecked("Heat");
  tmdb.entries = [HEAT];
  tmdb.state = "works";
  await openTab();
  expect(card("Heat")).toContain("not verified, TMDB unreachable");
  await checked();
  expect(tmdb.asked).toEqual(["Heat"]);
  within(row("Heat")).getByRole("button", { name: "pick a match" });
  expect(card("Heat")).not.toMatch(/1995|Crime|unreachable/);
  expectNoQuestion();
});

// Covers REQ-TITLE-5
test("TITLE-11: No match is not checked again automatically", async () => {
  await givenChecked("Hete");
  tmdb.entries = [HEAT, { id: 5, title: "Hete" }];
  await openTab();
  await checked();
  expect(tmdb.asked).toEqual([]);
  expect(card("Hete")).toContain("can't find in TMDB");
});

// Covers REQ-TITLE-2
test("TITLE-12: A TV show is found too", async () => {
  tmdb.entries = [{ id: 2, title: "The Dark Knight", year: 2008 }, DARK];
  await openTab();
  await addMovie("Dark");
  await expectMatches("The Dark Knight (2008)", "Dark (2017, TV show)");
  await pick("Dark (2017, TV show)");
  await expectCard("Dark", "2017 · Drama, Mystery (from TMDB)");
});

// Covers REQ-TITLE-3
test("TITLE-13: None of the matches is right", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  await openTab();
  await addMovie("Heat");
  await pick("None of these");
  await expectCard("Heat", "can't find in TMDB");
  expect(card("Heat")).not.toContain("1995");
});

// Covers REQ-TITLE-9
test("TITLE-14: Movies from slice 1 are checked", async () => {
  tmdb.entries = [HEAT];
  given({ title: "Heat" });
  given({ title: "Zorblax" });
  await openTab();
  await checked();
  expect(card("Heat")).toContain("pick a match");
  expect(card("Zorblax")).toContain("can't find in TMDB");
  expectNoQuestion();
});

// Covers REQ-TITLE-13
test("TITLE-15: Renamed to a title with no match", async () => {
  await givenMatched(HEAT);
  tmdb.entries = [];
  await openTab();
  await edit("Heat", "Title", "Heet");
  await expectCard("Heet", "can't find in TMDB", "Where to watch: unknown");
  expect(card("Heet")).not.toMatch(/1995|Crime|Netflix/);
  // "(Undo brings the old details back.)"
  await clickUndoBar("Undo");
  await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)", "Netflix");
  expect(card("Heat")).not.toContain("can't find in TMDB");
});

// Covers REQ-TITLE-13
test("TITLE-16: Type changed from Movie to Book", async () => {
  await givenMatched(DUNE, { notes: "Anna's favourite" });
  await openTab();
  expect(card("Dune")).toContain("Apple TV");
  await changeType("Dune", "Book");
  await waitFor(() => expect(card("Dune")).not.toMatch(/2021|Science Fiction|Where to watch|Apple TV/));
  expect(card("Dune")).not.toMatch(/not checked yet|pick a match|TMDB/);
  expect(card("Dune")).toContain("Anna's favourite");
});

// Covers REQ-TITLE-13
test("TITLE-17: Type changed to Movie", async () => {
  tmdb.entries = [DUNE];
  given({ title: "Dune", type: "Book", recommender: "Anna" });
  await openTab();
  await changeType("Dune", "Movie");
  await expectMatches("Dune (2021)");
  expect(tmdb.asked).toEqual(["Dune"]);
  expect(card("Dune")).toContain("pick a match");
});

// Covers REQ-TITLE-7
test("TITLE-18: The label shows the matches", async () => {
  tmdb.entries = [HEAT, { id: 3, title: "Heat", year: 1986 }];
  await givenChecked("Heat");
  await openTab();
  await click("Heat", "pick a match");
  await expectMatches("Heat (1995)", "Heat (1986)");
  await pick("Heat (1995)");
  await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
  expect(card("Heat")).not.toContain("pick a match");
});

// Covers REQ-TITLE-8
test("TITLE-19: A picked match isn't checked again", async () => {
  await givenMatched(HEAT);
  tmdb.entries = [{ ...HEAT, year: 1996 }];
  await openTab();
  await checked();
  expect(tmdb.asked).toEqual([]);
  await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
});

// Covers REQ-TITLE-7
test("TITLE-20: “Pick a match” isn’t checked automatically", async () => {
  tmdb.entries = [HEAT];
  await givenChecked("Heat");
  tmdb.entries = [{ id: 4, title: "Heat", year: 2026 }];
  await openTab();
  await checked();
  expect(tmdb.asked).toEqual([]);
  expect(card("Heat")).toContain("pick a match");
  await click("Heat", "pick a match");
  await expectMatches("Heat (2026)");
  expect(tmdb.asked).toEqual(["Heat"]);
});

// Covers REQ-TITLE-4
test("TITLE-21: All of TMDB’s genres are saved", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  await openTab();
  await addMovie("Heat");
  await pick("Heat (1995)");
  await expectCard("Heat", "Crime, Drama, Thriller (from TMDB)");
});

// Covers REQ-TITLE-13
test("TITLE-22: Renamed, matches not picked yet", async () => {
  await givenMatched(HEAT);
  tmdb.entries.push({ ...CASINO, services: { GB: { flatrate: ["MUBI"] } } }, CASINO_ROYALE);
  await openTab();
  await edit("Heat", "Title", "Casino");
  await expectMatches("Casino (1995)");
  await pressEscape();
  await expectCard("Casino", "1995 · Crime, Drama, Thriller (from TMDB)", "pick a match", MAY_BE_OLD);
  expect(whereToWatch("Casino", "United Kingdom")).toContain("Netflix");
  await click("Casino", "pick a match");
  await pick("Casino (1995)");
  await expectCard("Casino", "1995 · Drama, Crime (from TMDB)");
  expect(whereToWatch("Casino", "United Kingdom")).toMatch(/^United Kingdom MUBI ·/);
  expect(card("Casino")).not.toContain(MAY_BE_OLD);
  expect(card("Casino")).not.toContain("pick a match");
});

// Covers REQ-TITLE-13, REQ-TITLE-14
test("the old title's details aren't kept next to a year I type", async () => {
  await givenMatched(HEAT);
  tmdb.entries.push(CASINO, CASINO_ROYALE);
  await openTab();
  await edit("Heat", "Title", "Casino");
  await expectMatches("Casino (1995)");
  await pressEscape();
  await edit("Casino", "Year", "1950");
  await expectUnmatched("Casino", "1950 (added by me)", "pick a match");
  await clickUndoBar("Undo");
  await expectCard("Casino", "1995 · Crime, Drama, Thriller (from TMDB)", "pick a match", MAY_BE_OLD);
});

// Covers REQ-TITLE-13, REQ-TITLE-14
test("nor next to one I type before the new title is checked", async () => {
  const id = await givenMatched(HEAT);
  tmdb.entries.push(CASINO, CASINO_ROYALE);
  app.myList.edit(id, "title", "Casin");
  app.myList.edit(id, "year", "1950");
  await app.checks.check(id, false, {});
  const { year, tmdb: details } = app.myList.item(id)!;
  expect(year).toBe("1950");
  expect(details).toMatchObject({ label: "pick a match", match: null, year: "", genre: "" });
  expect(details.poster).toBeFalsy();
});

async function pressEscape() {
  expectQuestion("");
  await user.keyboard("{Escape}");
  await waitFor(expectNoQuestion);
}

// Covers REQ-TITLE-1
test.each<[string, string, Entry]>([
  ["TITLE-23: A misspelled title", "Litle Women", LITTLE_WOMEN_2019],
  ["TITLE-26: A typo in a one-word title", "Oppenhiemer", { id: 872585, title: "Oppenheimer", year: 2023 }],
  ["TITLE-27: A wrong small word", "Anatomy of the Fall", { id: 915935, title: "Anatomy of a Fall", year: 2023 }],
])("%s", async (_name, typed, entry) => {
  // "Heat" and "Little Big Women" would be offered if the second try weren't careful.
  tmdb.entries = [entry, HEAT, { id: 6, title: "Little Big Women", year: 2020 }, { id: 7, title: "Fall", year: 2022 }];
  await openTab();
  await addMovie(typed);
  const name = `${entry.title} (${entry.year})`;
  const matches = await expectMatches(name);
  expect(matches.getAllByRole("button")).toHaveLength(2);
  matches.getByText(`You typed “${typed}”. Did you mean:`);
  expect(tmdb.asked.length).toBeLessThanOrEqual(10);
  await pick(name);
  await expectTitles(TO_WATCH_READ, [entry.title]);
});

const AVATAR_5: Entry = { id: 393209, title: "Avatar 5", year: 2031, genres: ["Science Fiction"] };

// Covers REQ-TITLE-3, REQ-TITLE-4
test("TITLE-35: Only one match, with the same title", async () => {
  tmdb.entries = [AVATAR_5];
  await openTab();
  await addMovie("avatar 5");
  await expectCard("Avatar 5", "2031 · Science Fiction (from TMDB)");
  await settled();
  expectNoQuestion();
  expect(card("Avatar 5")).not.toContain("pick a match");
  // Adding it and picking the match are one change.
  await clickUndoBar("Undo");
  await expectTitles(TO_WATCH_READ, []);
});

// Covers REQ-TITLE-3
test("TITLE-36: Only one match, with a different title", async () => {
  tmdb.entries = [OPPENHEIMER];
  await openTab();
  await addMovie("Oppenhiemer");
  await expectMatches("Oppenheimer (2023)");
  expect(card("Oppenhiemer")).toContain("pick a match");
});

// Covers REQ-TITLE-3, REQ-TITLE-14
test("TITLE-37: The year I typed shows which match it is", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS, OPPENHEIMER];
  await openTab();
  await addMovie("Oppenheimer", { Year: "2023" });
  await expectCard("Oppenheimer", "2023 · Drama, History (from TMDB)");
  await settled();
  expectNoQuestion();
  expect(card("Oppenheimer")).not.toContain("pick a match");
});

// Covers REQ-TITLE-3
test("TITLE-41: TMDB uses another title", async () => {
  tmdb.entries = [{ ...DUNE, otherTitles: ["Dune: Part One"] }];
  await openTab();
  await addMovie("Dune: Part One", { Year: "2021" });
  await expectCard("Dune", "2021 · Science Fiction (from TMDB)");
  await settled();
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, ["Dune"]);

  // Only if it's the title I gave.
  await addMovie("Dune: Part", { Year: "2021" });
  await expectMatches("Dune (2021)");
});

const ODYSSEY: Entry = { id: 1368337, title: "The Odyssey", year: 2026, genres: ["Adventure"], popularity: 40 };

// Covers REQ-TITLE-3
test("TITLE-42: Same title and year, and one is much more popular", async () => {
  tmdb.entries = [
    { ...ODYSSEY, id: 1, genres: ["Documentary"], popularity: 4 }, ODYSSEY,
    { ...ODYSSEY, id: 2, genres: ["Animation"], popularity: 3 },
  ];
  await openTab();
  await addMovie("The Odyssey", { Year: "2026" });
  await expectCard("The Odyssey", "2026 · Adventure (from TMDB)");
  await settled();
  expectNoQuestion();
});

// 9.9 times as popular isn't enough.
// Covers REQ-TITLE-3
test("TITLE-43: Same title and year, and none is much more popular", async () => {
  tmdb.entries = [{ ...HEAT_1986, popularity: 9.9 }, { ...HEAT_1986, id: 2, kind: "tv", popularity: 1 }];
  await openTab();
  await addMovie("Heat", { Year: "1986" });
  await expectMatches("Heat (1986)", "Heat (1986, TV show)");
  expect(card("Heat")).toContain("pick a match");
});

// Covers REQ-TITLE-2, REQ-TITLE-3
test("a TV show is found by another title too", async () => {
  tmdb.entries = [{ ...DARK, otherTitles: ["Dark Secrets"] }];
  await openTab();
  await addMovie("Dark Secrets", { Year: "2017" });
  await expectCard("Dark", "2017 · Drama, Mystery (from TMDB)");
  await settled();
  expectNoQuestion();
});

// Covers REQ-TITLE-3, REQ-TITLE-6
test("if TMDB can't say what else a movie is called, I pick", async () => {
  tmdb.entries = [{ ...DUNE, otherTitles: ["Dune: Part One"] }];
  await openTab();
  vi.spyOn(app.tmdb, "otherTitles").mockRejectedValue(new Unreachable("connection"));
  await addMovie("Dune: Part One", { Year: "2021" });
  await pick("Dune (2021)");
  await expectCard("Dune", "2021 · Science Fiction (from TMDB)");
});

// Covers REQ-TITLE-3
test("a title I change while TMDB looks up other titles doesn't get the old title's match", async () => {
  tmdb.entries = [{ ...DUNE, otherTitles: ["Dune: Part One"] }];
  const added = app.myList.add({ title: "Dune: Part One", type: "Movie", year: "2021" }, [], { tab: "tab" });
  if (added.result !== "saved") throw new Error("It wasn't added");
  vi.spyOn(app.tmdb, "otherTitles").mockImplementationOnce(async () => {
    app.myList.edit(added.itemId, "title", "Casino");
    return ["Dune: Part One"];
  });
  const checked = await app.checks.check(added.itemId, false, { tab: "tab" }, added.change!);
  expect(checked).toMatchObject({ result: "matches", sure: null });
  expect(app.myList.item(added.itemId)).toMatchObject({ title: "Casino", tmdb: { match: null } });
});

const posterOn = (title: string) => row(title).querySelector("img.poster");

/** The movie from 1995 isn't there any more: no poster, genre or where to watch. */
const expectUnmatched = async (title: string, ...texts: string[]) => {
  await expectCard(title, ...texts, "Where to watch: unknown");
  expect(card(title)).not.toContain("from TMDB");
  expect(posterOn(title)).toBeNull();
};

// Covers REQ-TITLE-19
test("TITLE-39: I correct the year, and that one exists", async () => {
  const [from1980, ...others] = OTHER_OPPENHEIMERS;
  tmdb.entries = [{ ...from1980!, services: { GB: { flatrate: ["BBC iPlayer"] } } }, ...others];
  await givenMatched({ ...OPPENHEIMER, services: { GB: { flatrate: ["Netflix"] } } });
  await openTab();
  await checked();
  expect(posterOn("Oppenheimer")!.getAttribute("src")).toBe("/posters/872585.jpg");
  expect(whereToWatch("Oppenheimer", "United Kingdom")).toContain("Netflix");
  await edit("Oppenheimer", "Year", "1980");
  await expectCard("Oppenheimer", "1980 · Drama (from TMDB)");
  await checked();
  expectNoQuestion();
  expect(posterOn("Oppenheimer")!.getAttribute("src")).toBe("/posters/5834.jpg");
  expect(whereToWatch("Oppenheimer", "United Kingdom")).toMatch(/^United Kingdom BBC iPlayer ·/);
  expect(app.myList.lists().toWatchRead[0]!.tmdb.match).toMatchObject({ kind: "tv", id: 5834 });
  await expectTitles(TO_WATCH_READ, ["Oppenheimer"]);
  // The year and the match are one change.
  await clickUndoBar("Undo");
  await expectCard("Oppenheimer", "2023 · Drama, History (from TMDB)");
});

// Covers REQ-TITLE-19
test("TITLE-40: I change the year, and there's none from that year", async () => {
  tmdb.entries = [...OTHER_OPPENHEIMERS];
  await givenMatched(OPPENHEIMER);
  await openTab();
  const field = await edit("Oppenheimer", "Year", "1996");
  await expectQuestion("TMDB has no “Oppenheimer” from 1996. Are you sure?");
  await answer("No");
  await expectCard("Oppenheimer", "2023 · Drama, History (from TMDB)");
  expect(field.value).toBe("");
  expect(undoBar("Undo").disabled).toBe(true);

  await edit("Oppenheimer", "Year", "1996");
  await answer("Yes");
  await expectUnmatched("Oppenheimer", "1996 (added by me)", "can't find in TMDB");
  await clickUndoBar("Undo");
  await expectCard("Oppenheimer", "2023 · Drama, History (from TMDB)");
  await clickUndoBar("Redo");
  await expectUnmatched("Oppenheimer", "1996 (added by me)", "can't find in TMDB");

  // The right year finds it again. Another wrong one isn't asked about, because there's no match to lose.
  await edit("Oppenheimer", "Year", "1997");
  await expectUnmatched("Oppenheimer", "1997 (added by me)", "can't find in TMDB");
  await edit("Oppenheimer", "Year", "2023");
  await expectCard("Oppenheimer", "2023 · Drama, History (from TMDB)");
  await settled();
  expectNoQuestion();
});

// A movie never shows my year with the details of one from another year.
// Covers REQ-TITLE-15, REQ-TITLE-3, REQ-TITLE-14, REQ-TITLE-19
test("TITLE-7: My year differs from TMDB's", async () => {
  const title = BUDAPEST.title;
  tmdb.entries = [BUDAPEST];
  await openTab();
  await addMovie(title, { Year: "2015" });
  await expectMatches(`${title} (2014)`);
  await user.keyboard("{Escape}");
  await expectUnmatched(title, "2015 (added by me)", "pick a match");

  // I see the year of the one I pick, so the app doesn't ask about it.
  await click(title, "pick a match");
  await pick(`${title} (2014)`);
  await expectCard(title, "2014 · Comedy (from TMDB)");
  await settled();
  expectNoQuestion();
  expect(card(title)).not.toContain("2015");
  await checked();
  expect(posterOn(title)).not.toBeNull();

  await edit(title, "Year", "2015");
  await expectQuestion(`TMDB has no “${title}” from 2015. Are you sure?`);
  await answer("Yes");
  await expectUnmatched(title, "2015 (added by me)", "can't find in TMDB");
  await clickUndoBar("Undo");
  await expectCard(title, "2014 · Comedy (from TMDB)");
  await checked();
  expect(posterOn(title)).not.toBeNull();
});

// Covers REQ-TITLE-19
describe("changing a movie's year", () => {
  test("a year in the future gets only one question, and none if TMDB has it", async () => {
    tmdb.entries = [{ ...HEAT, id: 7, year: 2028 }];
    await givenMatched(HEAT);
    await openTab();
    await edit("Heat", "Year", "2055");
    await expectQuestion("TMDB has no “Heat” from 2055. Are you sure?");
    await answer("Yes");
    await expectUnmatched("Heat", "2055 (added by me)");
    await settled();
    expectNoQuestion();
    await clickUndoBar("Undo");
    await edit("Heat", "Year", "2028");
    await expectCard("Heat", "2028 · Crime, Drama, Thriller (from TMDB)");
    await settled();
    expectNoQuestion();
  });

  test("several with that title and year: I pick, or nothing changes", async () => {
    tmdb.entries = [HEAT_1986, { ...HEAT_1986, id: 3, kind: "tv", genres: ["Comedy"] }, { ...HEAT_1986, id: 4, title: "Heat Wave" }];
    await givenMatched(HEAT);
    await openTab();
    await edit("Heat", "Year", "1986");
    await expectMatches("Heat (1986)", "Heat (1986, TV show)");
    await user.keyboard("{Escape}");
    await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
    await edit("Heat", "Year", "1986");
    await pick("Heat (1986, TV show)");
    await expectCard("Heat", "1986 · Comedy (from TMDB)");
    await clickUndoBar("Undo");
    await edit("Heat", "Year", "1986");
    await pick("None of these");
    await expectUnmatched("Heat", "1986 (added by me)", "can't find in TMDB");
  });

  test("it finds a movie that's too far down in the normal search", async () => {
    tmdb.entries = [...Array.from({ length: 25 }, (_, id) => ({ id: 100 + id, title: `Heat ${id}`, year: 2000 })), HEAT_1986];
    await givenMatched(HEAT);
    await openTab();
    await edit("Heat", "Year", "1986");
    await expectCard("Heat", "1986 · Action (from TMDB)");
  });

  test("the match is picked as when I add a movie: by another title, or if it's much more popular", async () => {
    tmdb.entries = [
      { ...HEAT_1986, id: 3, title: "Heat Wave", otherTitles: ["Heat"], popularity: 10 }, { ...HEAT_1986, genres: ["Comedy"] },
    ];
    await givenMatched(HEAT);
    await openTab();
    await edit("Heat", "Year", "1986");
    await expectCard("Heat Wave", "1986 · Action (from TMDB)");
    await settled();
    expectNoQuestion();
  });

  /** The app remembers what it just searched for, until it starts again. */
  async function restartAndOpen() {
    await closeTab();
    await app.restart();
    await openTab();
  }

  test("deleting it when TMDB has no matches deletes only the year", async () => {
    await givenChecked("Zorblax", { year: "2021", genre: "War" });
    await openTab();
    await expectUnmatched("Zorblax", "2021 · War (added by me)", "can't find in TMDB");
    await edit("Zorblax", "Year", "");
    await settled();
    expectNoQuestion();
    await expectUnmatched("Zorblax", "War (added by me)", "can't find in TMDB");
    expect(card("Zorblax")).not.toContain("2021");
  });

  test("deleting the one Claude suggested when TMDB has no matches keeps TMDB's details", async () => {
    tmdb.entries = [OPPENHEIMER];
    await claude("add_item", { title: "Oppenheimer", year: "2023" });
    await restartAndOpen();
    await expectCard("Oppenheimer", "2023 (suggested by Claude)");
    tmdb.entries = [];
    await edit("Oppenheimer", "Year", "");
    await expectCard("Oppenheimer", "2023 · Drama, History (from TMDB)");
    await settled();
    expectNoQuestion();
    expect(posterOn("Oppenheimer")).not.toBeNull();
  });

  test("deleting it when TMDB can't be reached clears TMDB's details, and the movie is checked again later", async () => {
    tmdb.entries = [OPPENHEIMER];
    await claude("add_item", { title: "Oppenheimer", year: "2023" });
    await restartAndOpen();
    await expectCard("Oppenheimer", "2023 (suggested by Claude)", "Drama, History (from TMDB)");
    tmdb.state = "unreachable";
    await edit("Oppenheimer", "Year", "");
    await expectUnmatched("Oppenheimer", "not verified, TMDB unreachable");
    expect(card("Oppenheimer")).not.toMatch(/2023|Drama/);

    tmdb.state = "works";
    await reopenTab();
    await checked();
    await expectCard("Oppenheimer", "pick a match");
  });

  test("if TMDB can't be reached, the year is saved, and the movie is checked again later", async () => {
    await givenMatched(HEAT);
    tmdb.state = "unreachable";
    await openTab();
    await edit("Heat", "Year", "1986");
    await expectUnmatched("Heat", "1986 (added by me)", "not verified, TMDB unreachable");
    await expectMessage("Couldn't check “Heat”: TMDB can't be reached. I saved it anyway, and I'll check it again the next time you use your list.");
    // A year in the future still needs a yes.
    await edit("Heat", "Year", "2055");
    await expectQuestion("This year is in the future. Are you sure?");
    await answer("No");
    await expectCard("Heat", "1986 (added by me)");
  });

  test("it can turn it into a duplicate, so the app asks", async () => {
    await givenMatched(HEAT_1986, {}, DONE);
    await givenMatched(HEAT);
    await openTab();
    await edit("Heat", "Year", "1986");
    await expectQuestion("“Heat” is already on Done. Do you still want to change it?");
    await answer("No");
    await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
    await edit("Heat", "Year", "1986");
    await answer("Yes");
    await expectCard("Heat", "1986 · Action (from TMDB)");
  });

  test("a movie that still says “pick a match” gets the one from that year, and keeps the label if there's none", async () => {
    tmdb.entries = [HEAT, HEAT_1986];
    await givenChecked("Heat");
    await openTab();
    await edit("Heat", "Year", "1990");
    await expectCard("Heat", "1990 (added by me)", "pick a match");
    await edit("Heat", "Year", "1986");
    await expectCard("Heat", "1986 · Action (from TMDB)");
    expect(card("Heat")).not.toContain("pick a match");
  });

  test("TMDB's own year needs no search, and a book none at all", async () => {
    await givenMatched(HEAT);
    given({ title: "Piranesi", type: "Book" });
    await openTab();
    tmdb.asked = [];
    await edit("Heat", "Year", "1995");
    await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
    await edit("Piranesi", "Year", "2020");
    await expectCard("Piranesi", "2020 (added by me)");
    expect(tmdb.asked).toEqual([]);
  });

  test.each([
    ["TMDB has one from that year", [HEAT_1986, CASINO]], ["TMDB has none", [CASINO]],
  ])("a title changed elsewhere meanwhile isn't mixed up with the old one: %s", async (_what, entries) => {
    tmdb.entries = [...entries];
    const id = await givenMatched(HEAT);
    const search = vi.spyOn(app.tmdb, "searchInYear").mockImplementationOnce(async () => {
      app.myList.edit(id, "title", "Casino");
      return [];
    });
    await openTab();
    await edit("Heat", "Year", "1986");
    // What I typed isn't lost without a word.
    await expectUnsavedBox("1986");
    expect(search).toHaveBeenCalledOnce();
    expectNoQuestion();
    expect(app.myList.item(id)).toMatchObject({ title: "Casino", year: "" });
  });

  test("closing the tab: saved if there's nothing to ask, otherwise not", async () => {
    tmdb.entries = [HEAT_1986];
    await givenMatched(HEAT);
    await openTab();
    await typeInField("Heat", "Year", "1990");
    await reopenTab();
    await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
    await typeInField("Heat", "Year", "1986");
    await closeTab();
    await waitFor(() => expect(app.myList.lists().toWatchRead[0]).toMatchObject({ year: "", tmdb: { year: "1986", genre: "Action" } }));
  });
});

// Covers REQ-TITLE-3
test("I pick as usual if two matches have the same title and year, or none has the year I typed", async () => {
  tmdb.entries = [OPPENHEIMER, { ...OPPENHEIMER, id: 2, kind: "tv" }, ...OTHER_OPPENHEIMERS];
  await openTab();
  await addMovie("Oppenheimer", { Year: "2023" });
  await expectMatches(
    "Oppenheimer (2023)", "Oppenheimer (2023, TV show)", "Oppenheimer (1980, TV show)", "Oppenheimer: The Real Story (2023)",
  );
  await user.keyboard("{Escape}");
  await clickUndoBar("Undo");
  await expectTitles(TO_WATCH_READ, []);
  await addMovie("Oppenheimer", { Year: "2001" });
  await pick("Oppenheimer (1980, TV show)");
  await expectCard("Oppenheimer", "1980 · Drama (from TMDB)");
  await settled();
  expectNoQuestion();
});

// Covers REQ-TITLE-3
describe("the only match, with the same title", () => {
  test.each([
    ["HEAT", "Heat", true], ["amelie", "Amélie", true], ["spider man", "Spider-Man", true], ["spiderman", "Spider-Man", true],
    ["Grand Budapest Hotel", "The Grand Budapest Hotel", false], ["Heat 2", "Heat", false], ["???", "!!!", false],
  ])("is “%s” the same title as “%s”: %s", (typed, title, isSame) => {
    expect(isSameTitle(title, typed)).toBe(isSame);
  });

  test("I pick as usual if I typed another year, and don't if it's the same one", async () => {
    tmdb.entries = [HEAT];
    await openTab();
    await addMovie("Heat", { Year: "1986" });
    await pick("None of these");
    await expectCard("Heat", "1986", "can't find in TMDB");
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, []);
    await addMovie("Heat", { Year: "1995" });
    await expectCard("Heat", "Crime, Drama, Thriller (from TMDB)");
    await settled();
    expectNoQuestion();
  });

  test("a duplicate is still asked about, and No means it isn't added", async () => {
    await givenMatched(HEAT);
    await openTab();
    await addMovie("Heat");
    await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to add it\?/);
    await answer("No");
    await settled();
    await expectTitles(TO_WATCH_READ, ["Heat"]);
  });

  // Covers REQ-TITLE-6
  test("if TMDB goes away before it's saved, I can pick it later", async () => {
    tmdb.entries = [HEAT];
    await openTab();
    vi.spyOn(app.tmdb, "details").mockRejectedValueOnce(new Unreachable("connection"));
    await addMovie("Heat");
    await expectMessage("Couldn't save the match: TMDB can't be reached. Try again later.");
    await click("Heat", "pick a match");
    await pick("Heat (1995)");
    await expectCard("Heat", "Crime, Drama, Thriller (from TMDB)");
  });

  test("changing a title picks it too, and Undo brings back the old movie", async () => {
    await givenMatched(HEAT);
    tmdb.entries.push(CASINO);
    await openTab();
    await edit("Heat", "Title", "casino");
    await expectCard("Casino", "1995 · Drama, Crime (from TMDB)");
    await settled();
    expectNoQuestion();
    await clickUndoBar("Undo");
    await expectCard("Heat", "Crime, Drama, Thriller (from TMDB)");
  });

  test("No to a duplicate after changing a title puts the old title back", async () => {
    await givenMatched(HEAT);
    await givenMatched(CASINO);
    await openTab();
    await edit("Casino", "Title", "Heat");
    await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to change it\?/);
    await answer("No");
    await expectTitles(TO_WATCH_READ, ["Heat", "Casino"]);
    await expectCard("Casino", "Drama, Crime (from TMDB)");
  });
});

// Covers REQ-TITLE-1
test("a typo at the start of the longest word", async () => {
  tmdb.entries = [{ id: 9, title: "Casablanca Express", year: 1989 }, HEAT];
  await openTab();
  await addMovie("Csaablanca Express");
  await expectMatches("Casablanca Express (1989)");
});

// Covers REQ-TITLE-3. Showing the original title isn't in v1 (section 5).
test("a movie is also found by its original title, but that isn't shown", async () => {
  tmdb.entries = [{ id: 490, title: "The Seventh Seal", originalTitle: "Det sjunde inseglet", year: 1957 }];
  await openTab();
  await addMovie("sjunde inseglet");
  const matches = await expectMatches("The Seventh Seal (1957)");
  expect(matches.getByRole("button", { name: "The Seventh Seal (1957)" }).textContent).toBe("The Seventh Seal (1957)");
});

// Covers REQ-TITLE-3
test("the closest matches come first", async () => {
  tmdb.entries = [{ kind: "tv", id: 10, title: "WWE Heat", year: 1998 }, HEAT];
  await openTab();
  await addMovie("heat");
  const matches = await expectMatches("Heat (1995)");
  const names = matches.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
  expect(names).toEqual(["Heat (1995)", "WWE Heat (1998, TV show)", null]);
});

// Covers REQ-TITLE-3
test("at most 20 matches show", async () => {
  tmdb.entries = Array.from({ length: 25 }, (_, index) => ({ id: index + 1, title: "Heat", year: 1990 + index }));
  await openTab();
  await addMovie("Heat");
  const { getAllByRole } = await expectMatches("Heat (1990)", "Heat (2009)", "None of these");
  expect(getAllByRole("button")).toHaveLength(21);
});

// Covers REQ-TITLE-1, REQ-TITLE-3
test("at most 20 matches show when the app guesses, too", async () => {
  // Leaving out "Blue" finds some of these, and leaving out "Sea" finds the others.
  tmdb.entries = ["Quiet Blus Sea", "Quiet Blue See"].flatMap((title, group) =>
    Array.from({ length: 15 }, (_, index) => ({ id: group * 100 + index + 1, title, year: 1990 + index })));
  await openTab();
  await addMovie("Quiet Blue Sea");
  await expectQuestion(/Did you mean:/);
  const { getAllByRole } = await expectMatches("None of these");
  expect(getAllByRole("button")).toHaveLength(21);
});

// Covers REQ-TITLE-1
test("adult titles are found like any other", async () => {
  tmdb.entries = [{ ...HEAT, id: 77, title: "Late Night Heat", year: 1999, adult: true }, { id: 78, title: "Late Night Heat Wave", year: 2001 }];
  await openTab();
  await addMovie("Late Night Heat");
  await pick("Late Night Heat (1999)");
  await expectCard("Late Night Heat", "1999 · Crime, Drama, Thriller (from TMDB)");
});

// Covers REQ-TITLE-3
test("a match without a year or a poster can be picked too", async () => {
  tmdb.entries = [
    { id: 5, title: "Heat", hasPoster: false },
    { kind: "tv", id: 6, title: "Heat", hasPoster: false },
  ];
  await openTab();
  await addMovie("Heat");
  const { getByRole, queryAllByRole } = await expectMatches("Heat", "Heat (TV show)");
  expect(queryAllByRole("img", { hidden: true })).toEqual([]);
  expect(getByRole("button", { name: "Heat" }).querySelector("img")).toBeNull();
  await pick("Heat");
  await waitFor(() => expect(card("Heat")).not.toMatch(/pick a match|not checked/));
  expect(card("Heat")).not.toContain("from TMDB");
});

// Covers REQ-TITLE-6
test("TITLE-24: TMDB is busy", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  tmdb.timesBusy = 3;
  tmdb.isHeld = true;
  await openTab();
  await addMovie("Heat");
  for (const wait of [1_000, 2_000, 4_000]) {
    await waitFor(() => expect(tmdb.waits.at(-1)).toBe(wait));
    expect(card("Heat")).toContain("not checked yet");
    tmdb.goOn();
  }
  await expectMatches("Heat (1995)");
  expect(card("Heat")).not.toContain("not verified, TMDB unreachable");
  await pick("Heat (1995)");
  await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
});

// Covers REQ-TITLE-9
test("TITLE-25: The app stops during a check", async () => {
  tmdb.entries = [HEAT];
  tmdb.state = "never answers";
  await openTab();
  await addMovie("Heat");
  await expectCard("Heat", "not checked yet");
  await waitFor(() => expect(tmdb.asked).toEqual(["Heat"]));
  await app.stop();
  await closeTab();
  tmdb.state = "works";
  await app.start();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  await checked();
  expect(card("Heat")).toContain("pick a match");
});

// Covers REQ-TITLE-1, REQ-TITLE-5
test("TITLE-28: A title the app can't guess", async () => {
  tmdb.entries = [{ id: 244786, title: "Whiplash", year: 2014 }];
  await openTab();
  await addMovie("Wiplash");
  await expectCard("Wiplash", "can't find in TMDB");
  await expectMessage(NOT_IN_TMDB("Wiplash"));
  expectNoQuestion();
});

// --- Requirements without an example of their own ---

describe("the box with matches", () => {
  // Covers REQ-ADD-2, REQ-TITLE-3
  test("closing the tab without picking keeps the movie, marked “pick a match”", async () => {
    tmdb.entries = [HEAT, HEAT_1986];
    await openTab();
    await addMovie("Heat");
    await expectMatches("Heat (1995)");
    await closeTab();
    await openTab();
    await expectTitles(TO_WATCH_READ, ["Heat"]);
    expect(card("Heat")).toContain("pick a match");
  });

  // Covers REQ-TITLE-3
  test("clicking outside it closes it", async () => {
    tmdb.entries = [HEAT, HEAT_1986];
    await openTab();
    await add({ Title: "Heat" });
    const dialog = await expectQuestion(/Which one do you mean\?/);
    fireEvent.click(dialog.parentElement!);
    await expectCard("Heat", "pick a match");
  });

  // Covers REQ-TITLE-3
  test("Esc closes it too, and other keys don't", async () => {
    tmdb.entries = [HEAT, HEAT_1986];
    await openTab();
    await add({ Title: "Heat" });
    await expectQuestion(/Which one do you mean\?/);
    await user.keyboard("a");
    await expectQuestion(/Which one do you mean\?/);
    await user.keyboard("{Escape}");
    await expectCard("Heat", "pick a match");
  });

  // Covers REQ-ADD-2, REQ-TITLE-3
  test("closing it with Esc while adding, then Yes to the duplicate, keeps the movie to pick a match later", async () => {
    await givenMatched(HEAT);
    tmdb.entries.push(HEAT_1986);
    await openTab();
    await add({ Title: "Heat" });
    await expectMatches("Heat (1995)");
    await user.keyboard("{Escape}");
    await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to add it\?/);
    await answer("Yes");
    await settled();
    expectNoQuestion();
    await expectTitles(TO_WATCH_READ, ["Heat", "Heat"]);
    expect(card("Heat")).toContain("pick a match");
    expect(undoBar("Undo").disabled).toBe(false);
  });

  // Covers REQ-ADD-2, REQ-TITLE-3
  test("closing it while adding asks about a duplicate on Done too", async () => {
    await givenMatched(HEAT, {}, DONE);
    tmdb.entries.push(HEAT_1986);
    await openTab();
    await add({ Title: "heat", "Recommended by": "Anna" });
    await expectMatches("Heat (1995)");
    await user.keyboard("{Escape}");
    await expectQuestion(/“Heat” is already on Done\. Do you still want to add it\?/);
    await answer("No");
    await settled();
    await expectTitles(TO_WATCH_READ, []);
  });

  // Covers REQ-ADD-3, REQ-TITLE-3, REQ-TITLE-7
  test("closing it after changing a title or type, or from the label, asks nothing", async () => {
    await givenMatched(HEAT);
    tmdb.entries.push(HEAT_1986);
    await givenMatched(CASINO);
    await givenChecked("Heat");
    given({ title: "Heat", type: "Book", recommender: "Anna" });
    await openTab();
    await edit("Casino", "Title", "Heat");
    await expectMatches("Heat (1995)");
    await user.keyboard("{Escape}");
    await settled();
    expectNoQuestion();
    await changeType("Heat", "Movie");
    await expectMatches("Heat (1995)");
    await user.keyboard("{Escape}");
    await settled();
    expectNoQuestion();
    await click("Heat", "pick a match");
    await expectMatches("Heat (1995)");
    await user.keyboard("{Escape}");
    await settled();
    expectNoQuestion();
    expect(titles(TO_WATCH_READ)).toEqual(["Heat", "Heat", "Heat", "Heat"]);
  });

  // Covers REQ-TITLE-6
  test("if TMDB goes away while I pick, nothing changes and the app says so", async () => {
    tmdb.entries = [HEAT];
    await givenChecked("Heat");
    await openTab();
    await click("Heat", "pick a match");
    await expectMatches("Heat (1995)");
    tmdb.state = "unreachable";
    await pick("Heat (1995)");
    await expectMessage("Couldn't save the match: TMDB can't be reached. Try again later.");
    expect(card("Heat")).toContain("pick a match");
  });

  // Covers REQ-TITLE-7
  test("if TMDB can't be reached when I click the label, the label stays", async () => {
    tmdb.entries = [HEAT];
    await givenChecked("Heat");
    tmdb.state = "unreachable";
    await openTab();
    await click("Heat", "pick a match");
    await expectMessage("Couldn't check “Heat”: TMDB can't be reached. Try again later.");
    expect(card("Heat")).toContain("pick a match");
  });
});

describe("undo", () => {
  // Covers REQ-EDIT-5
  test("picking a match while adding is part of adding", async () => {
    tmdb.entries = [BUDAPEST];
    await openTab();
    await addMovie("Grand Budapest Hotel", { Year: "2015" });
    await pick("The Grand Budapest Hotel (2014)");
    await expectCard("The Grand Budapest Hotel", "2014 · Comedy (from TMDB)");
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, []);
    await clickUndoBar("Redo");
    await expectCard("The Grand Budapest Hotel", "2014 · Comedy (from TMDB)");
  });

  // Covers REQ-EDIT-5, REQ-TITLE-13
  test("picking a match while renaming is part of renaming", async () => {
    await givenMatched(HEAT);
    tmdb.entries.push(BUDAPEST);
    await openTab();
    await edit("Heat", "Title", "Grand Budapest Hotel");
    await pick("The Grand Budapest Hotel (2014)");
    await expectCard("The Grand Budapest Hotel", "2014 · Comedy (from TMDB)");
    await settled();
    await pressCmdZ();
    await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)", "Netflix");
    expect(undoBar("Undo").disabled).toBe(true);
  });

  // Covers REQ-EDIT-5
  test("picking a match later is a change of its own", async () => {
    tmdb.entries = [BUDAPEST];
    await givenChecked("Grand Budapest Hotel");
    await openTab();
    await click("Grand Budapest Hotel", "pick a match");
    await pick("The Grand Budapest Hotel (2014)");
    await expectTitles(TO_WATCH_READ, ["The Grand Budapest Hotel"]);
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, ["Grand Budapest Hotel"]);
    await expectCard("Grand Budapest Hotel", "pick a match");
  });

  // Covers REQ-EDIT-5, REQ-EDIT-7
  test("what the app checks by itself never stops an undo", async () => {
    await openTab();
    tmdb.state = "unreachable";
    await addMovie("Heat");
    await expectCard("Heat", "not verified, TMDB unreachable");
    tmdb.state = "works";
    tmdb.entries = [HEAT];
    await edit("Heat", "Notes", "Loud");
    await checked();
    expect(card("Heat")).toContain("pick a match");
    await clickUndoBar("Undo");
    await waitFor(() => expect(card("Heat")).not.toContain("Loud"));
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, []);
  });
});

describe("changing a title or type", () => {
  // Covers REQ-ADD-3
  test("No to the duplicate question puts the old title back", async () => {
    await givenMatched(HEAT);
    tmdb.entries.push(HEAT_1986);
    await givenMatched(CASINO);
    await openTab();
    await edit("Casino", "Title", "Heat");
    await pick("Heat (1995)");
    await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to change it\?/);
    await answer("No");
    await expectTitles(TO_WATCH_READ, ["Heat", "Casino"]);
    await expectCard("Casino", "Drama, Crime (from TMDB)");
    expect(card("Casino")).not.toContain("pick a match");
    expect(undoBar("Undo").disabled).toBe(true);
  });

  // Covers REQ-ADD-3
  test("Yes to the duplicate question keeps the new title and its match", async () => {
    await givenMatched(HEAT);
    tmdb.entries.push(HEAT_1986);
    await givenMatched(CASINO);
    await openTab();
    await edit("Casino", "Title", "Heat");
    await pick("Heat (1995)");
    await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to change it\?/);
    await answer("Yes");
    await expectTitles(TO_WATCH_READ, ["Heat", "Heat"]);
    await expectCard("Heat", "Crime, Drama, Thriller (from TMDB)");
    expect(card("Heat")).not.toContain("pick a match");
  });

  // Covers REQ-ADD-3, REQ-EDIT-3
  test.each(["No", "closing the tab"])("the same when the new title isn't in TMDB (%s)", async (way) => {
    await givenChecked("Anna's film");
    await givenChecked("Ana's film");
    await openTab();
    await edit("Ana's film", "Title", "Anna's film");
    await expectQuestion(/“Anna's film” is already on To watch \/ read\. Do you still want to change it\?/);
    if (way === "No") await answer("No");
    else {
      await closeTab();
      await openTab();
    }
    await expectTitles(TO_WATCH_READ, ["Anna's film", "Ana's film"]);
  });

  // Covers REQ-TITLE-12
  test("only the newest title counts, even if an older check answers later", async () => {
    tmdb.entries = [HEAT, CASINO, CASINO_ROYALE];
    await givenChecked("Zorblax");
    tmdb.timesBusy = 1;
    tmdb.isHeld = true;
    await openTab();
    await edit("Zorblax", "Title", "Heat");
    await waitFor(() => expect(tmdb.waits).toHaveLength(1));
    await edit("Heat", "Title", "Casino");
    // Only once it's saved: until then, Heat is still the newest title.
    await waitFor(() => expect(app.database.prepare("SELECT title FROM items").get()).toEqual({ title: "Casino" }));
    tmdb.goOn();
    const matches = await expectMatches("Casino (1995)");
    expect(matches.queryByRole("button", { name: "Heat (1995)" })).toBeNull();
    await pressEscape();
    await settled();
    expectNoQuestion();
  });

  // Covers REQ-TITLE-13
  test("what I typed myself stays when TMDB's details are cleared", async () => {
    await givenMatched(HEAT, { genre: "Best of all" });
    tmdb.state = "unreachable";
    await openTab();
    await edit("Heat", "Title", "Heet");
    await expectCard("Heet", "not verified, TMDB unreachable", "Best of all (added by me)", "Where to watch: unknown");
    expect(card("Heet")).not.toContain("1995");
  });
});

describe("when TMDB is busy", () => {
  // Covers REQ-TITLE-6
  test("the app says so, I can carry on, and after about 30 seconds it counts as unreachable", async () => {
    tmdb.timesBusy = 100;
    tmdb.isHeld = true;
    const tab = await openTab();
    await addMovie("Heat");
    await waitFor(() => expect(tmdb.waits).toEqual([1_000]));
    await act(async () => void tab.root.dispatchEvent(new Event("visibilitychange")));
    await expectMessage("TMDB is busy. Still checking “Heat”…");
    await add({ Title: "Piranesi", Type: "Book", "Recommended by": "Ben" });
    await expectTitles(TO_WATCH_READ, ["Heat", "Piranesi"]);
    tmdb.isHeld = false;
    tmdb.goOn();
    await expectCard("Heat", "not verified, TMDB unreachable");
    expect(tmdb.waits.slice(0, 5)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000]);
    await tab.catchUp();
    await expectMessage("Couldn't check “Heat”");
    expect(tab.root.textContent).not.toContain("Still checking");
  });
});

describe("when TMDB is busy and says how long to wait", () => {
  // Covers REQ-TITLE-6
  test.each([
    ["a little", 3, [3_000, 3_000, 4_000, 8_000, 13_000]],
    ["more than 16 seconds", 20, [20_000, 11_000]],
    ["more than 30 seconds", 60, [31_000]],
  ])("%s: the app keeps trying for about 30 seconds in all", async (_howLong, seconds, waits) => {
    tmdb.timesBusy = 100;
    tmdb.retryAfter = seconds;
    await openTab();
    await addMovie("Heat");
    await expectCard("Heat", "not verified, TMDB unreachable");
    expect(tmdb.waits.slice(0, waits.length)).toEqual(waits);
    // Once more after the last wait, and then it stops.
    expect(tmdb.asked.slice(0, waits.length + 1)).toEqual(Array(waits.length + 1).fill("Heat"));
  });

  // Covers REQ-TITLE-6
  test("if it can be reached again after that, the movie is checked", async () => {
    tmdb.entries = [HEAT, HEAT_1986];
    tmdb.timesBusy = 1;
    tmdb.retryAfter = 20;
    await openTab();
    await addMovie("Heat");
    await pick("Heat (1995)");
    await expectCard("Heat", "1995 · Crime, Drama, Thriller (from TMDB)");
    expect(tmdb.waits).toEqual([20_000]);
  });
});

// Covers REQ-TITLE-6
test.each(["broken", "unreadable"] as const)("if TMDB's answer is %s, it counts as unreachable", async (state) => {
  tmdb.entries = [HEAT];
  tmdb.state = state;
  await openTab();
  await addMovie("Heat");
  await expectCard("Heat", "not verified, TMDB unreachable");
  await expectMessage("Couldn't check “Heat”: TMDB can't be reached.");
  tmdb.state = "works";
  await edit("Heat", "Notes", "Loud");
  await checked();
  expect(card("Heat")).toContain("pick a match");
});

// Covers CON-5
test("the app refuses a match or a country it doesn't know", async () => {
  const id = await givenMatched(HEAT);
  const { listId } = await (await fetch(`${app.url}/api/lists`)).json() as { listId: string };
  const send = async (path: string, body: object) => {
    const response = await fetch(`${app.url}/api/items/${id}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tab: "x", list: listId, version: 0, confirmed: [], ...body }),
    });
    return [response.status, await response.json()];
  };
  for (const match of ["Heat", { kind: "person", id: 1 }, { kind: "movie" }, { kind: "movie", id: "949" }]) {
    expect((await send("match", { match }))[0]).toBe(400);
  }
  expect(await send("match", { match: { kind: "person", id: 1 } })).toEqual([400, { error: "unknown match" }]);
  expect(await send("look-up", { country: "Atlantis" })).toEqual([400, { error: "unknown country" }]);
  expect(tmdb.asked).toEqual([]);
});

describe("the TMDB key", () => {
  // Covers REQ-TITLE-6
  test.each([["missing", null], ["refused", "wrong"]])("when it's %s, the app says what to do", async (_why, key) => {
    tmdb.key = key;
    const tab = await openTab();
    await addMovie("Heat");
    await expectCard("Heat", "not verified, TMDB unreachable");
    await tab.catchUp();
    const warning = "The TMDB key is missing or doesn't work. Save it again with: npm run save-tmdb-key";
    await expectMessage(warning);
    // Once it's saved again, there's nothing to restart.
    tmdb.key = "pretend.tmdb.key";
    await edit("Heat", "Notes", "Loud");
    await checked();
    expect(card("Heat")).toContain("can't find in TMDB");
    expect(tab.root.textContent).not.toContain(warning);
  });
});

// Covers CON-10, REQ-TITLE-9
test("if TMDB's answer can't be saved, e.g. on a full disk, the movie keeps its label and is checked later", async () => {
  tmdb.entries = [HEAT];
  given({ title: "Heat" });
  app.database.exec(`CREATE TRIGGER full BEFORE UPDATE ON items BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  await openTab();
  await checked();
  expect(card("Heat")).toContain("not checked yet");
  app.database.exec("DROP TRIGGER full");
  await edit("Heat", "Notes", "Loud");
  await checked();
  expect(card("Heat")).toContain("pick a match");
});

// Covers REQ-TITLE-9. The movies that wait stay in the database, so a long list doesn't fill up the memory.
test("thousands of movies waiting to be checked are read one at a time", async () => {
  const insert = app.database.prepare(
    `INSERT INTO items (title, type, year, genre, recommender, link, notes, date_added, position, times_asked, tmdb)
     VALUES (?, 'Movie', '', '', '', '', '', '2026-12-18T12:00:00Z', ?, 1, json('{"label":"not checked yet","whereToWatch":[]}'))`,
  );
  app.database.exec("BEGIN");
  for (let index = 0; index < 3_000; index++) insert.run(`Movie ${index}`, index);
  app.database.exec("COMMIT");
  tmdb.entries = [{ id: 8, title: "Movie", year: 2000 }];
  app.checks.useMyList();
  await app.checks.finished();
  expect(tmdb.asked.length).toBeGreaterThanOrEqual(3_000);
  // While TMDB answers one, no other request may already be waiting.
  expect(tmdb.mostWaiting).toBe(0);
  const left = app.database.prepare("SELECT count(*) AS count FROM items WHERE tmdb LIKE '%not checked yet%'").get();
  expect(left).toEqual({ count: 0 });
}, 60_000);

// Covers REQ-TITLE-1
test("what I'm adding goes ahead of what the app checks by itself", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  for (const title of ["Aaa", "Bbb", "Ccc"]) given({ title });
  tmdb.timesBusy = 1;
  tmdb.isHeld = true;
  await openTab();
  await waitFor(() => expect(tmdb.waits).toHaveLength(1));
  await addMovie("Heat");
  await settledExceptChecks();
  tmdb.goOn();
  await pick("Heat (1995)");
  expect(tmdb.asked.indexOf("Heat")).toBeLessThan(tmdb.asked.indexOf("Bbb"));
});

const settledExceptChecks = () => waitFor(() => expect(card("Heat")).toContain("not checked yet"));

// Covers REQ-TITLE-5
test("no messages appear for what the app checks by itself", async () => {
  given({ title: "Zorblax" });
  await openTab();
  await checked();
  expect(card("Zorblax")).toContain("can't find in TMDB");
  expectNoMessages();
});
