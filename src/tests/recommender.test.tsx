import { within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, checked, DONE, edit, expectNoQuestion, expectTitles, given, markDone, openTab, row, settled, TO_WATCH_READ,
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

test("I can add who recommended it later", async () => {
  given({ title: "Piranesi", type: "Book" }, DONE);
  await openTab();
  await edit("Piranesi", "Recommended by", "Anna", DONE);
  expect(await within(row("Piranesi", DONE)).findByText("Recommended by Anna")).toBeTruthy();
});
