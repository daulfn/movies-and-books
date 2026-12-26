import { within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, checked, click, DONE, edit, expectNoQuestion, expectTitles, markDone, openTab, row, settled, TO_WATCH_READ,
} from "./harness.tsx";

// The recommender is an optional field like any other (REQ-ADD-1). Until
// 2026-12-27 the app asked for it in a dialog, and Daniela found that annoying.

test.each([
  ["Movie", "Mark as watched"],
  ["Book", "Mark as read"],
])("no dialog asks who recommended it, when adding or marking done (%s)", async (type, button) => {
  await openTab();
  await add({ Title: "Piranesi", Type: type });
  await expectTitles(TO_WATCH_READ, ["Piranesi"]);
  await checked();
  await settled();
  expectNoQuestion();
  await markDone("Piranesi", {}, button);
  await expectTitles(DONE, ["Piranesi"]);
  await settled();
  expectNoQuestion();
  expect(within(row("Piranesi", DONE)).queryByText(/Recommended by/)).toBeNull();
});

test("I can fill in who recommended it when adding", async () => {
  await openTab();
  await add({ Title: "Piranesi", Type: "Book", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["Piranesi"]);
  expect(within(row("Piranesi")).getByText("Recommended by Anna")).toBeTruthy();
});

test("I can add who recommended it later, and clear it, and no dialog asks for it again", async () => {
  await openTab();
  await add({ Title: "Piranesi", Type: "Book" });
  await expectTitles(TO_WATCH_READ, ["Piranesi"]);
  await edit("Piranesi", "Recommended by", "Anna");
  await within(row("Piranesi")).findByText("Recommended by Anna");
  await edit("Piranesi", "Recommended by", "");
  await settled();
  expect(within(row("Piranesi")).queryByText(/Recommended by Anna/)).toBeNull();
  await click("Piranesi", "Close");
  await markDone("Piranesi", {}, "Mark as read");
  await expectTitles(DONE, ["Piranesi"]);
  await settled();
  expectNoQuestion();
});
