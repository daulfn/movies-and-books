import { beforeEach, expect, test } from "vitest";
import { screen } from "@testing-library/react";
import {
  app, click, clock, closeTab, DONE, expectTitles, given, givenDone, openTab, settled, TO_WATCH_READ,
} from "./harness.tsx";

let ids: number[];

beforeEach(() => {
  ids = ["A", "B", "C"].map((title) => given({ title }));
});

// Covers REQ-ORDER-2
test("ORDER-1: Move an item up", async () => {
  await openTab();
  await click("C", "Move up");
  await expectTitles(TO_WATCH_READ, ["A", "C", "B"]);
  await click("C", "Move up");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await closeTab();
  await app.restart();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
});

// Covers REQ-ORDER-2
test("ORDER-2: Move an item down", async () => {
  await openTab();
  await click("A", "Move down");
  await expectTitles(TO_WATCH_READ, ["B", "A", "C"]);
});

// Covers REQ-ORDER-2
test("ORDER-3: Top item can't go higher", async () => {
  await openTab();
  await click("A", "Move up");
  await settled();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  expect(screen.getByRole("status").textContent).toBe("");
});

// Covers REQ-ORDER-4
test("ORDER-4: Done list is newest at the bottom", async () => {
  clock.now = new Date("2026-12-17T12:00:00Z");
  givenDone(ids[0]!, { dateWatchedRead: "18 December 2026" });
  clock.now = new Date("2026-12-18T12:00:00Z");
  givenDone(ids[1]!, { dateWatchedRead: "1 January 2020" });
  await openTab();
  await expectTitles(DONE, ["A", "B"]);
});

// Covers REQ-ORDER-2
test("ORDER-5: Bottom item can't go lower", async () => {
  await openTab();
  await click("C", "Move down");
  await settled();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  expect(screen.getByRole("status").textContent).toBe("");
});

// --- Requirements without an example of their own ---

// Covers REQ-ORDER-2
test("an item can go straight to the top", async () => {
  await openTab();
  await click("C", "Move to top");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
});
