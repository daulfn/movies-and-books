import { fireEvent, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, addForm, addNewButton, answer, click, DONE, expectMessage, expectNoQuestion, expectTitles, given, isAddFormOpen,
  openTab, reopenTab, row, settled, TO_WATCH_READ, user,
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

test("after adding and answering, the keyboard is back on Add new", async () => {
  await openTab();
  await add({ Title: "Piranesi", Type: "Book" });
  await answer("Skip");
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
  await answer("Skip");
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

test("while the Edit form is open, the pencil is a Close button", async () => {
  given({ title: "A" });
  await openTab();
  await click("A", "Edit");
  expect(within(row("A")).queryByRole("button", { name: "Edit" })).toBeNull();
  fireEvent.click(within(row("A")).getByRole("button", { name: "Close" }));
  await settled();
  expect(within(row("A")).getByRole("button", { name: "Edit" })).toBeTruthy();
});
