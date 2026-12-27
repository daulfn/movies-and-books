import { fireEvent, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import {
  add, addForm, addNewButton, answer, card, claude, click, DONE, expectMessage, expectNoQuestion, expectQuestion, expectTitles,
  given, givenMatched, isAddFormOpen, markDone, openTab, pick, row, scrolls, settled, titles, tmdb, TO_WATCH_READ,
  user,
} from "./harness.tsx";
import { CASINO, HEAT, HEAT_1986 } from "./pretend-tmdb.ts";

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

// Asked for by Daniela on 2026-12-27
describe("the page goes to what I just added", () => {
  test("once, whether or not the app asks something about it", async () => {
    tmdb.entries = [HEAT, HEAT_1986, CASINO];
    given({ title: "Piranesi", type: "Book" });
    await openTab();
    await add({ Title: "casino" });
    await waitFor(() => expect(card("Casino")).toContain("1995"));
    await settled();
    expect(scrolls).toHaveLength(1);
    expect(scrolls[0]).toMatch(/casino/i);
    await add({ Title: "Heat" });
    await pick("Heat (1995)");
    await settled();
    expect(scrolls.slice(1)).toEqual(["Heat"]);
    await add({ Title: "Emma", Type: "Book" });
    await settled();
    expect(scrolls.slice(2)).toEqual(["Emma"]);
    expect(titles(TO_WATCH_READ)).toEqual(["Piranesi", "Casino", "Heat", "Emma"]);
  });

  test("and back to where I was if I don't want a duplicate after all", async () => {
    await givenMatched(HEAT);
    given({ title: "Emma", type: "Book" });
    await openTab();
    window.scrollY = 40;
    await add({ Title: "Heat" });
    await expectQuestion(/already on To watch/);
    await answer("No");
    await waitFor(() => expect(scrolls).toEqual(["Heat", 40]));
    // A book isn't added before I answer, so the page stays.
    await add({ Title: "Emma", Type: "Book" });
    await answer("No");
    await settled();
    expect(scrolls).toEqual(["Heat", 40]);
  });

  test("but it stays if nothing is added, or if Claude adds something", async () => {
    const tab = await openTab();
    await add({ Title: " " });
    await settled();
    await claude("add_item", { title: "Emma", type: "Book" });
    await tab.catchUp();
    await expectTitles(TO_WATCH_READ, ["Emma"]);
    expect(scrolls).toEqual([]);
  });

  test("and the keyboard going back to Add new doesn't stop it on its way", async () => {
    await openTab();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await add({ Title: "Emma", Type: "Book" });
    await settled();
    await waitFor(() => expect(document.activeElement!.getAttribute("aria-label")).toBe("Add new"));
    const afterAdding = focus.mock.calls.filter((_, index) => focus.mock.contexts[index] === document.activeElement);
    expect(afterAdding.length).toBeGreaterThan(0);
    for (const call of afterAdding.slice(-2)) expect(call).toEqual([{ preventScroll: true }]);
    focus.mockRestore();
  });
});

test("the Add form stays open when the item can't be added", async () => {
  await openTab();
  await add({ Notes: "Anna loved it" });
  await expectMessage("A title is needed.");
  expect(addForm().getByLabelText<HTMLTextAreaElement>("Notes").value).toBe("Anna loved it");
});

/** Every field, so none of them can be left behind. */
const TYPED = {
  Title: "Crucible", Type: "Video", "Recommended by": "Anna", Year: "2011", Genre: "Drama", Link: "example.com", Notes: "test",
};
const inAddForm = () =>
  Object.fromEntries(Object.keys(TYPED).map((label) => [label, addForm().getByLabelText<HTMLInputElement>(label).value]));

async function typeEverything() {
  await user.click(addNewButton());
  for (const [label, text] of Object.entries(TYPED)) {
    if (label === "Type") await user.selectOptions(addForm().getByLabelText(label), text);
    else await user.type(addForm().getByLabelText(label), text);
  }
  expect(inAddForm()).toEqual(TYPED);
}

// Covers REQ-EDIT-3
test.each([
  ["X", () => user.click(addForm().getByRole("button", { name: "Close" }))],
  ["the plus", () => user.click(addNewButton())],
  ["Esc", () => user.keyboard("{Escape}")],
])("ADD-18: Closing the Add form without adding (%s)", async (_way, close) => {
  await openTab();
  await typeEverything();
  await close();
  expect(isAddFormOpen()).toBe(false);
  expect(document.activeElement).toBe(addNewButton());
  await user.click(addNewButton());
  const empty = Object.fromEntries(Object.keys(TYPED).map((label) => [label, ""]));
  expect(inAddForm()).toEqual({ ...empty, Type: "Movie" });
  await settled();
  await expectTitles(TO_WATCH_READ, []);
});

// Covers REQ-EDIT-3
test("clicking outside the Add form doesn't close it", async () => {
  given({ title: "A" });
  await openTab();
  await typeEverything();
  await user.click(row("A"));
  await user.click(document.body);
  expect(inAddForm()).toEqual(TYPED);
  await expectTitles(TO_WATCH_READ, ["A"]);
});

test("closing the Add form asks nothing about a year in the future, but adding still does", async () => {
  await openTab();
  await user.click(addNewButton());
  await user.type(titleField(), "Dune: Part Three");
  await user.type(addForm().getByLabelText("Year"), "2028");
  await user.click(addForm().getByRole("button", { name: "Close" }));
  await settled();
  expectNoQuestion();
  await add({ Title: "Dune: Part Three", Year: "2028" });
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
