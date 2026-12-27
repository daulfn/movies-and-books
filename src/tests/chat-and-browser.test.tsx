import { within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, card, claudeChanges, click, clickInMessage, clickUndoBar, DONE, edit, editInOtherTab, expectMessage, expectNoMessages,
  expectTitles, expectUnsavedBox, given, openTab, pressCmdZ, row, settled, switchTo, titles, TO_WATCH_READ, typeInField,
  undoBar, user,
} from "./harness.tsx";

// What the browser does when Claude changes the same list.

const givenItems = (...items: string[]) => items.forEach((title) => given({ title, recommender: "Anna" }));

// Covers REQ-EDIT-5
test("EDIT-10: Undo in the browser after a change through Claude", async () => {
  givenItems("A", "B", "C");
  const tab = await openTab();
  await claudeChanges("move_item", "C", { to: "top" });
  await tab.catchUp();
  expect(undoBar("Undo").disabled).toBe(true);
  await pressCmdZ();
  expect(titles(TO_WATCH_READ)).toEqual(["C", "A", "B"]);
});

// Covers REQ-EDIT-5, REQ-EDIT-7
test("EDIT-16: Undo after Claude changed a different item", async () => {
  given({ title: "Heat", notes: "Old" });
  given({ title: "Dune", notes: "Sand" });
  const tab = await openTab();
  await edit("Heat", "Notes", "Ben");
  await settled();
  await claudeChanges("edit_item", "Dune", { field: "notes", value: "Claude's" });
  await tab.catchUp();
  await pressCmdZ();
  expect(card("Heat")).toContain("Old");
  expect(card("Dune")).toContain("Claude's");
});

// Covers REQ-EDIT-7
test("EDIT-17: Undo after Claude changed the same item", async () => {
  given({ title: "Dune", notes: "Short" });
  given({ title: "Heat", notes: "Old" });
  const tab = await openTab();
  await edit("Dune", "Notes", "Long");
  await edit("Heat", "Notes", "Ben");
  await settled();
  await claudeChanges("edit_item", "Heat", { field: "notes", value: "Anna" });
  await tab.catchUp();
  for (let times = 0; times < 2; times++) {
    await pressCmdZ();
    await expectMessage("Can't undo your edit to Heat: Claude changed it since");
    expect(card("Heat")).toContain("Anna");
    expect(card("Dune")).toContain("Long");
  }
  await clickInMessage("Undo my earlier edit to Dune instead");
  expect(card("Dune")).toContain("Short");
  expect(card("Heat")).toContain("Anna");
});

// Covers REQ-EDIT-7
test("EDIT-18: Undo before the browser shows Claude's change", async () => {
  given({ title: "Heat", notes: "Old" });
  await openTab({ behind: true });
  await edit("Heat", "Notes", "Ben");
  await settled();
  await claudeChanges("edit_item", "Heat", { field: "notes", value: "Anna" });
  expect(card("Heat")).toContain("Ben");
  await pressCmdZ();
  await expectMessage("Can't undo your edit to Heat: Claude changed it since");
  expect(card("Heat")).toContain("Anna");
});

// Covers REQ-EDIT-6
test("EDIT-19: Changes to different fields are both saved", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab = await openTab();
  await typeInField("Heat", "Notes", "Anna loved it");
  await claudeChanges("edit_item", "Heat", { field: "genre", value: "Thriller" });
  await tab.catchUp();
  await user.tab();
  await settled();
  expect(card("Heat")).toContain("Anna loved it");
  expect(card("Heat")).toContain("Thriller");
  expect(within(row("Heat")).queryByRole("alert")).toBeNull();
  expectNoMessages();
});

// Covers REQ-EDIT-7
test("EDIT-21: Undo works when Claude changed a different field", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab = await openTab();
  await edit("Heat", "Notes", "Ben");
  await settled();
  await claudeChanges("edit_item", "Heat", { field: "genre", value: "Thriller" });
  await tab.catchUp();
  await pressCmdZ();
  expect(card("Heat")).toContain("Old");
  expect(card("Heat")).toContain("Thriller");
});

// Covers REQ-EDIT-6
test("EDIT-22: Claude changes the field I'm typing in", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab = await openTab();
  const field = await typeInField("Heat", "Notes", "Anna loved it");
  await claudeChanges("edit_item", "Heat", { field: "notes", value: "Ben's pick" });
  await tab.catchUp();
  expect(within(row("Heat")).getByRole("alert").textContent).toBe(
    "Claude just changed this note. The text you're typing here won't be saved. Copy it now if you want to keep it.",
  );
  expect(field.value).toBe("Anna loved it");
  await user.tab();
  await settled();
  expect(field.value).toBe("Ben's pick");
  await expectUnsavedBox("Anna loved it");
});

// Covers REQ-EDIT-6
test("EDIT-23: Moving an item that changed elsewhere", async () => {
  givenItems("Dune", "Heat");
  await openTab({ behind: true });
  await claudeChanges("mark_done", "Heat");
  await click("Heat", "Move to top");
  await expectMessage("Heat was changed elsewhere. Here's the latest.");
  await expectTitles(DONE, ["Heat"]);
  expect(titles(TO_WATCH_READ)).toEqual(["Dune"]);
});

// Covers REQ-EDIT-7
test.each([
  ["marking Heat done", TO_WATCH_READ, "Mark as watched"],
  ["moving Heat", TO_WATCH_READ, "Move to top"],
  ["moving Heat back to To watch / read", DONE, "Move back to To watch / read"],
] as const)("undoing %s is refused after Claude changed it", async (what, list, button) => {
  givenItems("A");
  given({ title: "Heat", recommender: "Anna" }, list);
  const tab = await openTab();
  await click("Heat", button, list);
  await settled();
  const now = () => [titles(TO_WATCH_READ), titles(DONE)];
  const before = now();
  await claudeChanges("edit_item", "Heat", { field: "notes", value: "Anna's pick" });
  await tab.catchUp();
  await clickUndoBar("Undo");
  await expectMessage(`Can't undo ${what}: Claude changed it since.`);
  expect(now()).toEqual(before);
});

// Covers REQ-EDIT-7
test("EDIT-24: Undo an add after Claude changed the item", async () => {
  const tab = await openTab();
  await add({ Title: "Heat", Type: "Book", "Recommended by": "Ben" });
  await settled();
  await claudeChanges("edit_item", "Heat", { field: "notes", value: "Anna's pick" });
  await tab.catchUp();
  await pressCmdZ();
  await expectMessage("Can't undo adding Heat: Claude changed it since.");
  expect(titles(TO_WATCH_READ)).toEqual(["Heat"]);
  expect(card("Heat")).toContain("Anna's pick");
});

// Covers REQ-EDIT-6, REQ-EDIT-7
test("the messages name whoever changed it last", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab1 = await openTab({ behind: true });
  await edit("Heat", "Notes", "Ben");
  await settled();
  await claudeChanges("edit_item", "Heat", { field: "notes", value: "Claude's" });
  const tab2 = await openTab();
  await edit("Heat", "Notes", "Mine");
  await settled();
  switchTo(tab1);
  await pressCmdZ();
  await expectMessage("Can't undo your edit to Heat: it was changed in another tab since.");
  await typeInField("Heat", "Notes", "Anna loved it");
  await editInOtherTab(tab2, "Heat", "Notes", "Mine again");
  await tab1.catchUp();
  expect(within(row("Heat")).getByRole("alert").textContent).toContain("This note was just changed in another tab.");
});
