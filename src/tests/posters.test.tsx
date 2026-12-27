import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, app, card, checked, click, clickUndoBar, clock, DONE, edit, expectMatches, expectTitles, folder, given,
  givenMatched, openTab, pick, places, reopenTab, row, settled, tmdb, TO_WATCH_READ, user,
} from "./harness.tsx";
import { CASINO, CASINO_ROYALE, HEAT, HEAT_1986 } from "./pretend-tmdb.ts";

const postersFolder = () => join(folder, "Posters");
const savedPosters = () => (existsSync(postersFolder()) ? readdirSync(postersFolder()).sort() : []);

const posterOn = (title: string, list = TO_WATCH_READ as typeof TO_WATCH_READ | typeof DONE) =>
  row(title, list).querySelector<HTMLImageElement>("img.poster");

/** The card has a poster, and the app itself, not TMDB, gives the browser this picture. */
async function expectPoster(title: string, picture: string, list?: typeof TO_WATCH_READ | typeof DONE) {
  await waitFor(async () => {
    await checked();
    expect(posterOn(title, list)).not.toBeNull();
  });
  const address = posterOn(title, list)!.getAttribute("src")!;
  expect(address).toMatch(/^\/posters\//);
  const response = await fetch(app.url + address);
  expect(response.headers.get("content-type")).toBe("image/jpeg");
  expect(await response.text()).toBe(picture);
}

const HEATS_POSTER = "picture 1 of /949.jpg";

// Covers REQ-TITLE-18
test("TITLE-29: The card shows the poster", async () => {
  tmdb.entries = [HEAT, HEAT_1986];
  await openTab();
  await add({ Title: "Heat", "Recommended by": "Anna" });
  await pick("Heat (1995)");
  await expectPoster("Heat", HEATS_POSTER);
});

// Covers REQ-TITLE-18
test("TITLE-30: TMDB has no poster", async () => {
  tmdb.entries = [{ ...HEAT, hasPoster: false }, HEAT_1986];
  await openTab();
  await add({ Title: "Heat", "Recommended by": "Anna" });
  await pick("Heat (1995)");
  await checked();
  expect(card("Heat")).toMatch(/1995 · Crime, Drama, Thriller \(from TMDB\).*Netflix, Apple TV/);
  expect(posterOn("Heat")).toBeNull();
  expect(tmdb.picturesAsked).toEqual([]);
  // It knows there is none, so it doesn't keep asking.
  tmdb.asked = [];
  await reopenTab();
  await checked();
  expect(tmdb.asked).toEqual([]);
});

// Covers REQ-TITLE-18, REQ-WATCH-4
test("TITLE-31: Movies I matched before posters were added", async () => {
  clock.now = new Date("2026-12-11T12:00:00Z");
  await givenMatched(HEAT);
  await givenMatched(CASINO, {}, DONE);
  clock.now = new Date("2026-12-18T12:00:00Z");
  app.database.exec("UPDATE items SET tmdb = json_remove(tmdb, '$.poster')");
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  await expectPoster("Casino", "picture 1 of /524.jpg", DONE);
  // Only the poster is new: where to watch isn't looked up again by itself yet.
  expect(card("Heat")).toContain("checked 11 December 2026");
});

// Covers REQ-TITLE-18
test("TITLE-32: The poster is saved", async () => {
  await givenMatched(HEAT);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  expect(tmdb.picturesAsked).toEqual(["/949.jpg"]);
  tmdb.state = "unreachable";
  await reopenTab();
  await expectPoster("Heat", HEATS_POSTER);
  await app.restart();
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  expect(tmdb.picturesAsked).toEqual(["/949.jpg"]);
});

// Covers REQ-TITLE-18, REQ-TITLE-13
test("TITLE-33: The poster goes when the title no longer matches", async () => {
  await givenMatched(HEAT);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  await edit("Heat", "Title", "Zorblax");
  await expectTitles(TO_WATCH_READ, ["Zorblax"]);
  await checked();
  expect(card("Zorblax")).toContain("can't find in TMDB");
  expect(card("Zorblax")).not.toContain("from TMDB");
  expect(posterOn("Zorblax")).toBeNull();
  // Undo brings it back, without asking TMDB again.
  await clickUndoBar("Undo");
  await expectPoster("Heat", HEATS_POSTER);
  expect(tmdb.picturesAsked).toEqual(["/949.jpg"]);
});

// Covers REQ-TITLE-18
test.each(["unreachable", "not found", "not a picture"] as const)(
  "TITLE-34: The poster couldn't be loaded yet (%s)",
  async (pictures) => {
    tmdb.entries = [HEAT, HEAT_1986];
    tmdb.pictures = pictures;
    await openTab();
    await add({ Title: "Heat", "Recommended by": "Anna" });
    await pick("Heat (1995)");
    await checked();
    expect(tmdb.picturesAsked).not.toEqual([]);
    expect(card("Heat")).toMatch(/1995 · Crime, Drama, Thriller \(from TMDB\).*Netflix, Apple TV/);
    expect(posterOn("Heat")).toBeNull();
    expect(savedPosters()).toEqual([]);
    tmdb.pictures = "work";
    await edit("Heat", "Notes", "Loud");
    await expectPoster("Heat", HEATS_POSTER);
  },
);

// Covers REQ-TITLE-18
test("if a saved picture is gone, no broken picture shows, and the app gets it again", async () => {
  await givenMatched(HEAT);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  rmSync(postersFolder(), { recursive: true });
  expect((await fetch(`${app.url}/posters/949.jpg`)).status).toBe(404);
  // The browser says so.
  fireEvent.error(posterOn("Heat")!);
  expect(posterOn("Heat")).toBeNull();
  await edit("Heat", "Notes", "Loud");
  await expectPoster("Heat", HEATS_POSTER);
});

// Covers REQ-TITLE-18, REQ-WATCH-6
test("a poster more than 6 months old is loaded again, and the old one shows until then", async () => {
  clock.now = new Date("2026-06-01T12:00:00Z");
  await givenMatched(HEAT);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  tmdb.edition = 2;
  clock.now = new Date("2026-11-30T12:00:00Z");
  await reopenTab();
  await expectPoster("Heat", HEATS_POSTER);
  clock.now = new Date("2026-12-02T12:00:00Z");
  tmdb.state = "unreachable";
  await reopenTab();
  await expectPoster("Heat", HEATS_POSTER);
  tmdb.state = "works";
  await reopenTab();
  await expectPoster("Heat", "picture 2 of /949.jpg");
});

// Covers REQ-TITLE-18, REQ-TITLE-13
test("renamed with matches not picked yet, the old poster stays until I pick one", async () => {
  await givenMatched(HEAT);
  tmdb.entries.push(CASINO, CASINO_ROYALE);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  await edit("Heat", "Title", "Casino");
  await expectMatches("Casino (1995)");
  await user.keyboard("{Escape}");
  await settled();
  await expectPoster("Casino", HEATS_POSTER);
  expect(card("Casino")).toContain("These details may be for the old title.");
  await click("Casino", "pick a match");
  await pick("Casino (1995)");
  await expectPoster("Casino", "picture 1 of /524.jpg");
});

// Covers REQ-TITLE-18, REQ-TITLE-13
test("the poster goes when a movie becomes a book, and a book never has one", async () => {
  await givenMatched(HEAT);
  given({ title: "Piranesi", type: "Book" });
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  expect(posterOn("Piranesi")).toBeNull();
  await click("Heat", "Edit");
  await user.selectOptions(row("Heat").querySelector("select")!, "Book");
  await waitFor(() => expect(posterOn("Heat")).toBeNull());
});

// Covers REQ-TITLE-18, REQ-WATCH-6
test("pictures that no movie needs any more are removed", async () => {
  await givenMatched(HEAT);
  await givenMatched(CASINO);
  await openTab();
  await expectPoster("Casino", "picture 1 of /524.jpg");
  expect(savedPosters()).toEqual(["524.jpg", "949.jpg"]);
  await click("Heat", "Delete");
  await expectTitles(TO_WATCH_READ, ["Casino"]);
  await checked();
  // Undo may still need it.
  expect(savedPosters()).toEqual(["524.jpg", "949.jpg"]);
  app.database.exec("DELETE FROM changes");
  await edit("Casino", "Notes", "Loud");
  await checked();
  expect(savedPosters()).toEqual(["524.jpg"]);
});

// Covers REQ-TITLE-18
test("saved pictures aren't part of the backups", async () => {
  await givenMatched(HEAT);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  await app.backups.finished();
  const backups = readdirSync(join(places.googleDrive()!, "Movies and Books Ideas backups"));
  expect(backups).toEqual(["list 2026-12-18.sqlite"]);
});

// Covers CON-5
test("the app gives only posters, and only to its own page", async () => {
  await givenMatched(HEAT);
  await openTab();
  await expectPoster("Heat", HEATS_POSTER);
  for (const path of ["/posters/1.jpg", "/posters/..%2Flist.sqlite", "/posters/", "/posters/list.sqlite"]) {
    expect((await fetch(app.url + path)).status).toBe(404);
  }
  const fromAWebsite = { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" } };
  expect((await fetch(`${app.url}/posters/949.jpg`, fromAWebsite)).status).toBe(403);
});

// Covers REQ-TITLE-18, CON-10
test("a poster that arrives while the box of matches is open doesn't get in the way of my pick", async () => {
  await givenMatched(HEAT);
  tmdb.entries.push(CASINO, CASINO_ROYALE);
  await openTab();
  await edit("Heat", "Title", "Casino");
  await expectMatches("Casino (1995)");
  await settled();
  app.database.exec("UPDATE items SET tmdb = json_remove(tmdb, '$.poster')");
  tmdb.picturesAsked = [];
  app.checks.useMyList();
  await app.checks.finished();
  await pick("Casino (1995)");
  await expectPoster("Casino", "picture 1 of /524.jpg");
  expect(card("Casino")).not.toContain("pick a match");
});
