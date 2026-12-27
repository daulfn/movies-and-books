import { waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  answer, click, closeTab, DONE, edit, expectMessage, expectNoQuestion, expectQuestion, expectTitles, given,
  openTab, reopenTab, row, settled, TO_WATCH_READ, typeInField, user,
} from "./harness.tsx";

// Covers REQ-EDIT-1, REQ-EDIT-3
test("EDIT-1: Edit a field", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await edit("Past Lives", "Notes", "Anna says watch it in a cinema");
  await settled();
  await reopenTab();
  expect(within(row("Past Lives")).getByText("Anna says watch it in a cinema")).toBeTruthy();
});

// Covers REQ-EDIT-4
test("EDIT-14: Clearing an item's title", async () => {
  given({ title: "Heat" });
  await openTab();
  const field = await edit("Heat", "Title", "");
  await expectMessage("A title is needed.");
  expect(field.value).toBe("Heat");
  await expectTitles(TO_WATCH_READ, ["Heat"]);
});

// Covers CON-10
test("EDIT-29: A too-long title edit is cut", async () => {
  given({ title: "Heat" });
  await openTab();
  await edit("Heat", "Title", "t".repeat(300) + "EXTRA");
  await expectMessage("Titles can be up to 300 characters.");
  await expectTitles(TO_WATCH_READ, ["t".repeat(300)]);
});

// Covers CON-10
test("EDIT-30: A year in the future", async () => {
  given({ title: "Dune: Part Three" });
  await openTab();
  await edit("Dune: Part Three", "Year", "2028");
  await expectQuestion(/This year is in the future\. Are you sure\?/);
  await answer("Yes");
  await within(row("Dune: Part Three")).findByText("2028 (added by me)");
});

// Covers CON-10
test("EDIT-31: A year that isn't a number", async () => {
  given({ title: "Piranesi", type: "Book" });
  await openTab();
  await edit("Piranesi", "Year", "abc");
  await expectMessage("The year isn’t a whole number.");
  await within(row("Piranesi")).findByText("abc (added by me)");
});

// --- Requirements without an example of their own ---

// Covers CON-10
test("a year in the future: No, or closing the tab, doesn't save it", async () => {
  given({ title: "Dune: Part Three", year: "2026" });
  await openTab();
  const field = await edit("Dune: Part Three", "Year", "2028");
  await answer("No");
  expect(field.value).toBe("2026");
  await edit("Dune: Part Three", "Year", "2028");
  await expectQuestion(/This year is in the future/);
  await reopenTab();
  expect(within(row("Dune: Part Three")).getByText("2026 (added by me)")).toBeTruthy();
});

// Covers REQ-EDIT-3
test("closing the tab while typing saves my text", async () => {
  given({ title: "Heat" });
  await openTab();
  await typeInField("Heat", "Notes", "Anna loved it");
  await reopenTab();
  expect(within(row("Heat")).getByText("Anna loved it")).toBeTruthy();
});

// Covers REQ-EDIT-3
test("closing the tab while typing something that needs a question changes nothing", async () => {
  given({ title: "Heat" });
  given({ title: "Heet", year: "1995" });
  await openTab();
  await typeInField("Heet", "Title", "Heat");
  await closeTab();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Heat", "Heet"]);
  await typeInField("Heet", "Year", "2028");
  await reopenTab();
  expect(within(row("Heet")).getByText("1995 (added by me)")).toBeTruthy();
});

// Covers REQ-EDIT-2 (its Undo is slice 1b)
test("deleting happens at once, with no question", async () => {
  given({ title: "A" });
  given({ title: "B" });
  given({ title: "C" }, DONE);
  await openTab();
  await click("B", "Delete");
  await expectTitles(TO_WATCH_READ, ["A"]);
  await click("C", "Delete", DONE);
  await expectTitles(DONE, []);
  expectNoQuestion();
});

// Covers REQ-EDIT-1, REQ-TITLE-9, REQ-TITLE-16
test("only movies are marked “not checked yet”, also after changing the type", async () => {
  given({ title: "Dune" });
  await openTab();
  expect(within(row("Dune")).getByText("not checked yet")).toBeTruthy();
  await click("Dune", "Edit");
  await user.selectOptions(within(row("Dune")).getByLabelText("Type"), "Book");
  await waitFor(() => expect(within(row("Dune")).queryByText("not checked yet")).toBeNull());
});

// Covers REQ-ADD-3
test("changing the type to make a duplicate asks first", async () => {
  given({ title: "Dune" });
  given({ title: "Dune", type: "Book" });
  await openTab();
  await click("Dune", "Edit");
  const type = within(row("Dune")).getByLabelText<HTMLSelectElement>("Type");
  await user.selectOptions(type, "Movie");
  await expectQuestion(/“Dune” is already on To watch \/ read\. Do you still want to change it\?/);
  await answer("No");
  expect(type.value).toBe("Book");
});

// Covers CON-10
test.each([
  ["Recommended by", 100, "Recommenders can be up to 100 characters."],
  ["Genre", 100, "Genres can be up to 100 characters."],
  ["Link", 2000, "Links can be up to 2,000 characters."],
  ["Notes", 10_000, "Notes can be up to 10,000 characters."],
])("%s over the limit is cut", async (label, limit, message) => {
  given({ title: "Heat" });
  await openTab();
  const field = await edit("Heat", label, "x".repeat(limit + 1));
  await expectMessage(message);
  await waitFor(() => expect(field.value).toBe("x".repeat(limit)));
});
