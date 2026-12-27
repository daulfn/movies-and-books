import { waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  app, card, checked, click, clock, DONE, edit, expectMessage, expectTitles, given, givenMatched, markDone, openTab, row,
  tmdb, user, watchBox, whereToWatch,
} from "./harness.tsx";
import { BUDAPEST, type Entry, HEAT } from "./pretend-tmdb.ts";

const OLD = "These details are more than 6 months old. TMDB couldn't be reached to update them.";

/** Says what day it was when the movie was matched, and goes back to today. */
async function matchedOn(day: string, entry: Entry) {
  const today = clock.now;
  clock.now = new Date(`${day}T12:00:00Z`);
  const id = await givenMatched(entry);
  clock.now = today;
  return id;
}

async function askAbout(title: string, country: string) {
  if (!within(row(title)).queryByLabelText("Another country")) await click(title, "Edit");
  await user.selectOptions(within(row(title)).getByLabelText("Another country"), country);
  await waitFor(() => whereToWatch(title, country));
}

// Covers REQ-WATCH-1, REQ-WATCH-4, REQ-WATCH-5
test("WATCH-1: Three countries", async () => {
  await givenMatched({ ...HEAT, services: { GB: { flatrate: ["Netflix"] } } });
  await openTab();
  expect(whereToWatch("Heat", "United Kingdom")).toBe("United Kingdom Netflix · checked 18 December 2026");
  expect(whereToWatch("Heat", "Spain")).toBe("Spain not found · checked 18 December 2026");
  expect(whereToWatch("Heat", "Bulgaria")).toBe("Bulgaria not found · checked 18 December 2026");
  const countries = watchBox("Heat").querySelectorAll("dt");
  expect([...countries].map((name) => name.textContent)).toEqual(["United Kingdom", "Spain", "Bulgaria"]);
});

// Covers REQ-WATCH-3
test("WATCH-2: Another country on demand", async () => {
  await matchedOn("2026-12-11", { ...HEAT, services: { FR: { flatrate: ["Canal+"] } } });
  await openTab();
  await askAbout("Heat", "France");
  expect(whereToWatch("Heat", "France")).toBe("France Canal+ · checked 18 December 2026");
  expect(whereToWatch("Heat", "Spain")).toContain("checked 11 December 2026");
});

// Covers REQ-WATCH-4
test("WATCH-3: Refresh", async () => {
  await matchedOn("2026-12-11", HEAT);
  tmdb.entries = [{ ...HEAT, services: { GB: { free: ["BBC iPlayer"] } } }];
  await openTab();
  expect(whereToWatch("Heat", "United Kingdom")).toContain("checked 11 December 2026");
  await click("Heat", "Edit");
  await click("Heat", "Refresh");
  await waitFor(() =>
    expect(whereToWatch("Heat", "United Kingdom")).toBe("United Kingdom BBC iPlayer · checked 18 December 2026"));
});

// Covers REQ-WATCH-4
test("Refresh also updates the year and genre from TMDB, but my genre stays", async () => {
  await matchedOn("2026-12-11", HEAT);
  await givenMatched(BUDAPEST);
  await openTab();
  await edit(BUDAPEST.title, "Genre", "Adventure");
  await waitFor(() => expect(card(BUDAPEST.title)).toContain("Adventure (added by me)"));
  tmdb.entries = [{ ...HEAT, year: 1996, genres: ["Crime"] }, { ...BUDAPEST, year: 2016, genres: ["Drama"] }];
  expect(card("Heat")).toContain("1995 · Crime, Drama, Thriller (from TMDB)");
  await click(BUDAPEST.title, "Refresh");
  await click("Heat", "Edit");
  await click("Heat", "Refresh");
  await waitFor(() => expect(card("Heat")).toContain("1996 · Crime (from TMDB)"));
  await waitFor(() => expect(card(BUDAPEST.title)).toContain("TMDB calls this Drama"));
  expect(card(BUDAPEST.title)).toContain("2016 (from TMDB)");
  expect(card(BUDAPEST.title)).toContain("Adventure (added by me)");
});

// Covers REQ-WATCH-4
test("WATCH-4: Refresh fails", async () => {
  await matchedOn("2026-12-11", HEAT);
  tmdb.state = "unreachable";
  await openTab();
  await click("Heat", "Edit");
  await click("Heat", "Refresh");
  await expectMessage("Couldn't refresh where to watch Heat: TMDB can't be reached. Try again later.");
  expect(whereToWatch("Heat", "United Kingdom")).toBe("United Kingdom Netflix, Apple TV · checked 11 December 2026");
});

// Covers REQ-WATCH-6
test("WATCH-5: JustWatch is credited", async () => {
  await givenMatched(HEAT);
  await openTab();
  await click("Heat", "Where to watch");
  const results = within(watchBox("Heat"));
  expect(results.getByRole("link", { name: "JustWatch" }).getAttribute("href")).toBe("https://www.justwatch.com/");
});

// Covers REQ-WATCH-2
test("WATCH-6: Streaming by subscription and to rent is shown together", async () => {
  await givenMatched(HEAT);
  await openTab();
  expect(whereToWatch("Heat", "United Kingdom")).toContain("Netflix, Apple TV");
  expect(card("Heat")).not.toContain("Sky Store");
});

// Covers REQ-WATCH-4
test("WATCH-7: Refresh covers every country shown", async () => {
  const today = clock.now;
  clock.now = new Date("2026-12-11T12:00:00Z");
  await givenMatched({ ...HEAT, services: { FR: { rent: ["Canal+"] } } });
  await openTab();
  await askAbout("Heat", "France");
  clock.now = today;
  const countries = ["United Kingdom", "Spain", "Bulgaria", "France"];
  for (const country of countries) expect(whereToWatch("Heat", country)).toContain("checked 11 December 2026");
  await click("Heat", "Refresh");
  await waitFor(() => {
    for (const country of countries) expect(whereToWatch("Heat", country)).toContain("checked 18 December 2026");
  });
});

// Covers REQ-WATCH-4, REQ-WATCH-6
test("WATCH-8: TMDB details older than 6 months are looked up again", async () => {
  await matchedOn("2026-05-18", HEAT);
  tmdb.entries = [{ ...HEAT, genres: ["Crime"], services: { GB: { free: ["BBC iPlayer"] } } }];
  await openTab();
  await checked();
  expect(whereToWatch("Heat", "United Kingdom")).toBe("United Kingdom BBC iPlayer · checked 18 December 2026");
  expect(card("Heat")).toContain("Crime (from TMDB)");
  expect(card("Heat")).not.toContain(OLD);
});

// Covers REQ-WATCH-6
test("WATCH-9: TMDB is credited", async () => {
  const tab = await openTab();
  const line = "This product uses the TMDB API but is not endorsed or certified by TMDB.";
  const about = within(tab.root).getByText("About").closest("details")!;
  expect(about.open).toBe(false);
  await user.click(within(about).getByText("About"));
  expect(about.open).toBe(true);
  within(about).getByText(line);
  const logo = within(about).getByRole<HTMLImageElement>("img", { name: "The Movie Database (TMDB)" });
  expect(logo.src).toMatch(/tmdb-logo|^data:image\/svg/);
  expect(logo.closest("a")!.href).toBe("https://www.themoviedb.org/");
});

// Covers REQ-WATCH-6
test("WATCH-10: Old details when TMDB can't be reached", async () => {
  await matchedOn("2026-05-18", HEAT);
  tmdb.state = "unreachable";
  await openTab();
  await checked();
  expect(card("Heat")).toContain(OLD);
  expect(card("Heat")).toContain("1995 · Crime, Drama, Thriller (from TMDB)");
  expect(whereToWatch("Heat", "United Kingdom")).toBe("United Kingdom Netflix, Apple TV · checked 18 May 2026");
  tmdb.state = "works";
  await edit("Heat", "Notes", "Loud");
  await checked();
  expect(whereToWatch("Heat", "United Kingdom")).toContain("checked 18 December 2026");
  expect(card("Heat")).not.toContain(OLD);
});

// --- Requirements without an example of their own ---

// Covers REQ-WATCH-2
test("a service shows once, however many ways it's offered", async () => {
  await givenMatched({
    ...BUDAPEST,
    services: {
      GB: {
        flatrate: ["Netflix", "Netflix Standard with Ads", "BBC iPlayer", "BFI Player", "BFI Player Amazon Channel", "MUBI Amazon Channel"],
        free: ["BBC iPlayer"],
        ads: ["YouTube"],
      },
    },
  });
  await openTab();
  expect(whereToWatch(BUDAPEST.title, "United Kingdom")).toContain("United Kingdom Netflix, BBC iPlayer, BFI Player, MUBI Amazon Channel, YouTube ·");
});

// Covers REQ-WATCH-6
test("copies kept for undo don't keep TMDB's details longer than 6 months either", async () => {
  await matchedOn("2026-05-18", HEAT);
  const kept = () =>
    app.database.prepare("SELECT count(*) AS count FROM changes WHERE after LIKE '%Netflix%'").get()!.count;
  expect(kept()).toBe(1);
  await openTab();
  await checked();
  expect(kept()).toBe(0);
});

// Asked for by Daniela on 2026-12-27
test("the Where to watch button opens and closes a box, one card at a time", async () => {
  await givenMatched(HEAT);
  await givenMatched(BUDAPEST);
  await openTab();
  const button = () => within(row("Heat")).getByRole("button", { name: "Where to watch" });
  expect(watchBox("Heat").hidden).toBe(true);
  expect(watchBox(BUDAPEST.title).hidden).toBe(true);
  expect(button().getAttribute("aria-expanded")).toBe("false");
  expect(button().getAttribute("aria-controls")).toBe(watchBox("Heat").id);

  await user.click(button());
  expect(watchBox("Heat").hidden).toBe(false);
  expect(watchBox(BUDAPEST.title).hidden).toBe(true);
  expect(button().getAttribute("aria-expanded")).toBe("true");

  await user.click(button());
  expect(watchBox("Heat").hidden).toBe(true);
});

test("where to watch is on the Done list too, closed", async () => {
  await givenMatched(HEAT);
  await openTab();
  await markDone("Heat");
  await expectTitles(DONE, ["Heat"]);
  expect(watchBox("Heat", DONE).hidden).toBe(true);
  await click("Heat", "Where to watch", DONE);
  expect(watchBox("Heat", DONE).hidden).toBe(false);
  expect(watchBox("Heat", DONE).textContent).toContain("Netflix, Apple TV");
});

test("a card has no Where to watch button when there's nothing to open", async () => {
  given({ title: "Unmatched" });
  given({ title: "Piranesi", type: "Book" });
  await openTab();
  expect(card("Unmatched")).toContain("Where to watch: unknown");
  expect(card("Piranesi")).not.toContain("Where to watch");
  expect(within(row("Unmatched")).queryByRole("button", { name: "Where to watch" })).toBeNull();
});

test.each([
  ["looking it up again", () => click("Heat", "Refresh")],
  ["asking about another country", () => askAbout("Heat", "France")],
])("%s opens where to watch, so I see the answer", async (_what, lookUp) => {
  await givenMatched(HEAT);
  await openTab();
  await click("Heat", "Edit");
  await lookUp();
  await waitFor(() => expect(watchBox("Heat").hidden).toBe(false));
});

// Covers REQ-TITLE-14
test("if only the year or the genre is from TMDB, each says where it came from", async () => {
  const { year: _year, ...withoutYear } = HEAT;
  await givenMatched(withoutYear, { year: "1996" });
  await givenMatched(BUDAPEST, { genre: "Adventure" });
  await openTab();
  // TMDB has no year for it, so mine stays.
  await waitFor(() => expect(card("Heat")).toContain("1996 (added by me)"));
  expect(card("Heat")).toContain("Crime, Drama, Thriller (from TMDB)");
  expect(card(BUDAPEST.title)).toContain("2014 (from TMDB)");
  expect(card(BUDAPEST.title)).toContain("Adventure (added by me)");
});
