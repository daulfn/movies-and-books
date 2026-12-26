import { fireEvent, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, addForm, addNewButton, answer, click, DONE, expectMessage, expectNoQuestion, expectTitles, given, isAddFormOpen,
  markDone, openTab, reopenTab, row, settled, TO_WATCH_READ, user,
} from "./harness.tsx";

// Asked for by Daniela on 2026-12-26

const titleField = () => addForm().getByLabelText<HTMLInputElement>("Title");

test("my list comes first: the Add form is closed until I click Add new, and closes once the item is added", async () => {
  given({ title: "A" });
  await openTab();
  expect(isAddFormOpen()).toBe(false);
  await user.click(addNewButton());
  expect(document.activeElement).toBe(titleField());
  await add({ Title: "Piranesi", Type: "Book", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["A", "Piranesi"]);
  await settled();
  expect(isAddFormOpen()).toBe(false);
  await user.click(addNewButton());
  expect(titleField().value).toBe("");
});

test("after adding, the keyboard is back on Add new, also when there was a question", async () => {
  await openTab();
  await add({ Title: "Piranesi", Type: "Book" });
  await settled();
  expect(document.activeElement).toBe(addNewButton());
  await add({ Title: "Piranesi", Type: "Book" });
  await answer("Yes");
  await settled();
  expect(document.activeElement).toBe(addNewButton());
});

test("the Add form stays open when the item can't be added", async () => {
  await openTab();
  await add({ Notes: "Anna loved it" });
  await expectMessage("A title is needed.");
  expect(addForm().getByLabelText<HTMLTextAreaElement>("Notes").value).toBe("Anna loved it");
});

test.each([
  ["Close", () => user.click(addForm().getByRole("button", { name: "Close" }))],
  ["Add new again", () => user.click(addNewButton())],
  ["Esc", () => user.keyboard("{Escape}")],
])("closing the Add form with %s keeps what I typed, until I close the tab", async (_way, close) => {
  await openTab();
  await user.click(addNewButton());
  await user.type(titleField(), "Past Li");
  await close();
  expect(isAddFormOpen()).toBe(false);
  expect(document.activeElement).toBe(addNewButton());
  await user.click(addNewButton());
  expect(titleField().value).toBe("Past Li");
  await expectTitles(TO_WATCH_READ, []);
  await reopenTab();
  await user.click(addNewButton());
  expect(titleField().value).toBe("");
});

test("closing the Add form asks nothing about a year in the future, but adding still does", async () => {
  await openTab();
  await user.click(addNewButton());
  await user.type(titleField(), "Dune: Part Three");
  await user.type(addForm().getByLabelText("Year"), "2028");
  await user.click(addForm().getByRole("button", { name: "Close" }));
  await settled();
  expectNoQuestion();
  await add({});
  await answer("Yes");
  await expectTitles(TO_WATCH_READ, ["Dune: Part Three"]);
});

test("every button shows a word, or shows its name when I hover over it or reach it with the keyboard", async () => {
  given({ title: "A" });
  given({ title: "B" });
  given({ title: "C" }, DONE);
  await openTab();
  await user.click(addNewButton());
  const buttons = [...document.querySelectorAll("button")];
  const icons = buttons.filter((button) => !button.textContent.trim());
  const names = icons.map((button) => button.dataset.tip);
  expect(names).toEqual([
    "Undo", "Redo", "Add new", "Close",
    "Move to bottom", "Drag to move", "Edit", "Delete",
    "Move to top", "Drag to move", "Edit", "Delete",
    "Edit", "Delete",
  ]);
  for (const button of icons) expect(button.getAttribute("aria-label")).toContain(button.dataset.tip);
});

// Asked for by Daniela on 2026-12-27
test("when nothing is on To watch / read, it says so and has its own Add new button, until I add something", async () => {
  await openTab();
  const list = within(document.querySelector<HTMLElement>(`[aria-label="${TO_WATCH_READ}"]`)!);
  const done = within(document.querySelector<HTMLElement>(`[aria-label="${DONE}"]`)!);
  expect(list.getByText("Your list is empty")).toBeTruthy();
  expect(done.getByText("What you've watched or read will show here.")).toBeTruthy();

  await user.click(list.getByRole("button", { name: "Add new" }));
  expect(document.activeElement).toBe(titleField());
  expect(list.queryByRole("button", { name: "Add new" })).toBeNull();

  await add({ Title: "Piranesi", Type: "Book", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["Piranesi"]);
  expect(list.queryByText("Your list is empty")).toBeNull();
});

test("the empty list shows again once everything on it is done", async () => {
  given({ title: "A", recommender: "Anna" });
  await openTab();
  await markDone("A");
  await expectTitles(DONE, ["A"]);
  expect(document.body.textContent).toContain("Your list is empty");
  expect(document.body.textContent).not.toContain("What you've watched or read will show here.");
});

test("the plus and the pencil tell screen readers whether their form is open", async () => {
  given({ title: "A" });
  await openTab();
  const isExpanded = (button: HTMLElement) => button.getAttribute("aria-expanded");
  expect(isExpanded(addNewButton())).toBe("false");
  await user.click(addNewButton());
  expect(isExpanded(addNewButton())).toBe("true");

  expect(isExpanded(within(row("A")).getByRole("button", { name: "Edit" }))).toBe("false");
  await click("A", "Edit");
  expect(isExpanded(within(row("A")).getByRole("button", { name: "Close" }))).toBe("true");
});

test("while the Edit form is open, the pencil is a Close button", async () => {
  given({ title: "A" });
  await openTab();
  await click("A", "Edit");
  expect(within(row("A")).queryByRole("button", { name: "Edit" })).toBeNull();
  fireEvent.click(within(row("A")).getByRole("button", { name: "Close" }));
  await settled();
  expect(within(row("A")).getByRole("button", { name: "Edit" })).toBeTruthy();
});
