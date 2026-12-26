import { within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, answer, click, closeTab, DONE, edit, expectMessage, expectQuestion, expectTitles, given, givenDone,
  markDone, openTab, row, settled, TO_WATCH_READ, user,
} from "./harness.tsx";

/** What the row shows for a label such as "Rating". Null if it isn't shown at all. */
function shown(title: string, label: string) {
  const term = within(row(title, DONE)).queryByText(label, { selector: "dt" });
  return term && term.nextElementSibling!.textContent;
}

// Covers REQ-DONE-2, REQ-DONE-3
test("DONE-1: Done with rating", async () => {
  given({ title: "B", recommender: "Anna" });
  await openTab();
  await markDone("B", { Rating: "4", "Would recommend": "Yes" });
  await expectTitles(TO_WATCH_READ, []);
  await expectTitles(DONE, ["B"]);
  expect(shown("B", "Rating")).toBe("4");
  expect(shown("B", "Would recommend")).toBe("Yes");
});

// Covers REQ-DONE-3
test("DONE-2: Done with no extras", async () => {
  given({ title: "A", recommender: "Anna" });
  await openTab();
  await markDone("A");
  await expectTitles(DONE, ["A"]);
  await expectTitles(TO_WATCH_READ, []);
  expect(shown("A", "Date watched / read")).toBeNull();
  expect(shown("A", "Rating")).toBeNull();
  expect(shown("A", "Would recommend")).toBeNull();
});

// Covers REQ-DONE-4
test("DONE-3: Move back to To watch / read", async () => {
  given({ title: "A" });
  given({ title: "B" }, DONE);
  given({ title: "C" });
  await openTab();
  await click("B", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["A", "C", "B"]);
  await expectTitles(DONE, []);
});

// Covers REQ-DONE-3, CON-10
test.each(["0", "6"])("DONE-4: Rating outside 1–5 is refused (%s)", async (rating) => {
  given({ title: "A", recommender: "Anna" });
  await openTab();
  await markDone("A", { Rating: rating });
  await expectTitles(DONE, ["A"]);
  expect(shown("A", "Rating")).toBeNull();
  await expectMessage("The rating must be 1 to 5.");
});

// Covers REQ-NUDGE-2
test("DONE-6: Closing the tab before answering the nudge", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await markDone("Past Lives");
  await expectQuestion(/Who recommended this\?/);
  await closeTab();
  await openTab();
  await expectTitles(DONE, ["Past Lives"]);
  expect(within(row("Past Lives", DONE)).queryByText(/Recommended by/)).toBeNull();
});

// Covers REQ-DONE-4
test("DONE-7: A moved-back item keeps its rating, hidden", async () => {
  givenDone(given({ title: "Heat", recommender: "Anna" }), { rating: "4" });
  await openTab();
  await click("Heat", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  expect(within(row("Heat")).queryByText("Rating")).toBeNull();
  await click("Heat", "Edit");
  expect(within(row("Heat")).queryByLabelText("Rating")).toBeNull();
  await click("Heat", "Mark as watched");
  const form = within(within(row("Heat")).getByRole("form"));
  const rating = form.getByLabelText<HTMLInputElement>("Rating");
  expect(rating.value).toBe("4");
  await user.clear(rating);
  await user.type(rating, "5");
  await user.click(form.getByRole("button", { name: "Mark as watched" }));
  await expectTitles(DONE, ["Heat"]);
  expect(shown("Heat", "Rating")).toBe("5");
});

// --- Requirements without an example of their own ---

// Covers the definition of Done
test.each([
  ["Movie", "Mark as watched", "Watched"],
  ["Video", "Mark as watched", "Watched"],
  ["Podcast", "Mark as watched", "Watched"],
  ["Book", "Mark as read", "Read"],
  ["Other", "Mark as done", "Done"],
] as const)("for type %s, the button says %s, and then the card says %s", async (type, button, word) => {
  given({ title: "A", type, recommender: "Anna" });
  await openTab();
  await markDone("A", {}, button);
  await expectTitles(DONE, ["A"]);
  expect(within(row("A", DONE)).getByText(word)).toBeTruthy();
});

// Covers REQ-EDIT-3
test("closing the tab before I finish marking done changes nothing", async () => {
  given({ title: "Heat" });
  await openTab();
  await click("Heat", "Mark as watched");
  await user.type(within(within(row("Heat")).getByRole("form")).getByLabelText("Rating"), "4");
  await closeTab();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  await expectTitles(DONE, []);
  await click("Heat", "Mark as watched");
  const form = within(within(row("Heat")).getByRole("form"));
  expect(form.getByLabelText<HTMLInputElement>("Rating").value).toBe("");
});

// Covers REQ-DONE-3
test.each([1, 4, 5])("a rating of %i shows that many stars out of 5", async (rating) => {
  givenDone(given({ title: "Heat", recommender: "Anna" }), { rating: String(rating) });
  await openTab();
  const stars = within(row("Heat", DONE)).getByTitle(`Rating: ${rating} out of 5`);
  expect(stars.querySelectorAll(".icon")).toHaveLength(5);
  expect(stars.querySelectorAll(".given")).toHaveLength(rating);
});

test("Cancel closes the Mark as watched form and changes nothing", async () => {
  given({ title: "Heat", recommender: "Anna" });
  await openTab();
  await click("Heat", "Mark as watched");
  const form = within(within(row("Heat")).getByRole("form"));
  await user.type(form.getByLabelText("Rating"), "4");
  await user.click(form.getByRole("button", { name: "Cancel" }));
  expect(within(row("Heat")).queryByRole("form")).toBeNull();
  await settled();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  await expectTitles(DONE, []);
});

// Covers CON-10
test("a refused rating leaves the old rating, when editing and when marking done again", async () => {
  givenDone(given({ title: "Heat", recommender: "Anna" }), { rating: "4" });
  await openTab();
  const field = await edit("Heat", "Rating", "6", DONE);
  await expectMessage("The rating must be 1 to 5.");
  expect(field.value).toBe("4");
  expect(shown("Heat", "Rating")).toBe("4");
  await click("Heat", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  await markDone("Heat", { Rating: "6" });
  await expectTitles(DONE, ["Heat"]);
  expect(shown("Heat", "Rating")).toBe("4");
});

// Covers REQ-DONE-3
test("the date, rating and would recommend can be changed later, and any date is saved", async () => {
  given({ title: "Heat" }, DONE);
  await openTab();
  await edit("Heat", "Date watched / read", "sometime last summer", DONE);
  await edit("Heat", "Rating", "3", DONE);
  await user.selectOptions(within(row("Heat", DONE)).getByLabelText("Would recommend"), "No");
  await settled();
  expect(shown("Heat", "Date watched / read")).toBe("sometime last summer");
  expect(shown("Heat", "Rating")).toBe("3");
  expect(shown("Heat", "Would recommend")).toBe("No");
});

// Covers REQ-ADD-3
test("moving back asks about a duplicate, and No or closing the tab changes nothing", async () => {
  given({ title: "Heat" }, DONE);
  await openTab();
  await add({ Title: "Heat" });
  await answer("Yes");
  await answer("Skip");
  await click("Heat", "Move back to To watch / read", DONE);
  await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to move it back\?/);
  await answer("No");
  await expectTitles(DONE, ["Heat"]);
  await click("Heat", "Move back to To watch / read", DONE);
  await expectQuestion(/already on/);
  await closeTab();
  await openTab();
  await expectTitles(DONE, ["Heat"]);
  await click("Heat", "Move back to To watch / read", DONE);
  await answer("Yes");
  await expectTitles(TO_WATCH_READ, ["Heat", "Heat"]);
});
