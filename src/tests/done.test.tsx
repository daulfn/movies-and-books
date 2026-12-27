import { fireEvent, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  add, answer, click, clickUndoBar, clock, closeTab, DONE, edit, expectMessage, expectQuestion, expectTitles, given,
  givenDone, justDone, mark, markDone, motion, openTab, row, scrolls, settled, titles, TO_WATCH_READ, user,
} from "./harness.tsx";

/** Whether the optional fields are open on an item I just marked done. */
const isOpen = (title: string) => within(row(title, DONE)).queryByRole("group", { name: /^Date, rating/ }) !== null;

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
  expect(shown("A", "Date watched / read")).toBe("18 December 2026");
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
  const fields = await mark("A");
  await user.type(fields.getByLabelText("Rating"), rating);
  await user.keyboard("{Enter}");
  await expectMessage("The rating must be 1 to 5.");
  expect(titles(DONE)).toEqual(["A"]);
  expect(shown("A", "Rating")).toBeNull();
  // It stays open, so I can correct it.
  expect((await justDone("A")).getByLabelText<HTMLInputElement>("Rating").value).toBe("");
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
  const fields = await mark("Heat");
  const rating = fields.getByLabelText<HTMLInputElement>("Rating");
  expect(rating.value).toBe("4");
  await user.clear(rating);
  await user.type(rating, "5");
  await click("Heat", "Close", DONE);
  await settled();
  expect(shown("Heat", "Rating")).toBe("5");
});

// Covers REQ-DONE-2, REQ-DONE-3
test("DONE-8: One click is enough", async () => {
  given({ title: "A" });
  given({ title: "B" });
  given({ title: "C" }, DONE);
  await openTab();
  await click("A", "Mark as watched");
  await expectTitles(DONE, ["C", "A"]);
  await closeTab();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["B"]);
  await expectTitles(DONE, ["C", "A"]);
  expect(shown("A", "Date watched / read")).toBe("18 December 2026");
});

// Covers REQ-DONE-3
test("DONE-9: Another date, or none", async () => {
  given({ title: "Heat" });
  await openTab();
  const fields = await mark("Heat");
  const date = fields.getByLabelText<HTMLInputElement>("Date watched / read");
  expect(date.type).toBe("date");
  expect(date.value).toBe("2026-12-18");
  expect(shown("Heat", "Date watched / read")).toBe("18 December 2026");
  fireEvent.change(date, { target: { value: "2026-12-20" } });
  await click("Heat", "Close", DONE);
  await settled();
  expect(shown("Heat", "Date watched / read")).toBe("20 December 2026");
  await edit("Heat", "Date watched / read", "", DONE);
  await settled();
  expect(shown("Heat", "Date watched / read")).toBeNull();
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

// Covers REQ-DONE-3, REQ-EDIT-3
test("closing the tab right after marking done saves what I was typing", async () => {
  given({ title: "Heat" });
  await openTab();
  const fields = await mark("Heat");
  await user.type(fields.getByLabelText("Rating"), "4");
  await closeTab();
  await openTab();
  await expectTitles(DONE, ["Heat"]);
  expect(shown("Heat", "Rating")).toBe("4");
});

// Covers REQ-DONE-3
test("the page goes to the item on Done, and stays there when I close its optional fields", async () => {
  for (const title of ["A", "B", "C"]) given({ title });
  await openTab();
  const fields = await mark("B");
  expect(scrolls).toEqual(["B"]);
  expect(document.activeElement).toBe(fields.getByLabelText("Date watched / read"));
  // Close is where the pencil was.
  expect(within(row("B", DONE)).queryByRole("button", { name: "Edit" })).toBeNull();
  await click("B", "Close", DONE);
  expect(isOpen("B")).toBe(false);
  await settled();
  expect(scrolls).toEqual(["B"]);
  await click("B", "Edit", DONE);
  expect(within(row("B", DONE)).getByLabelText("Notes")).toBeTruthy();
});

// Covers REQ-DONE-3
test("marking another item closes the optional fields of the one before", async () => {
  for (const title of ["A", "B"]) given({ title });
  await openTab();
  await mark("A");
  // Longer than a double click.
  await new Promise((resolve) => setTimeout(resolve, 600));
  await mark("B");
  expect(isOpen("A")).toBe(false);
  expect(isOpen("B")).toBe(true);
  await expectTitles(DONE, ["A", "B"]);
});

// Covers REQ-DONE-3
test("Enter closes the optional fields too, and saves what I typed", async () => {
  given({ title: "Heat" });
  await openTab();
  const fields = await mark("Heat");
  await user.type(fields.getByLabelText("Rating"), "4{Enter}");
  await waitFor(() => expect(isOpen("Heat")).toBe(false));
  expect(shown("Heat", "Rating")).toBe("4");
  expect(document.activeElement).toBe(within(row("Heat", DONE)).getByRole("button", { name: "Edit" }));
  expect(scrolls).toEqual(["Heat"]);
});

// Covers REQ-DONE-3
test("clicking outside the card closes the optional fields, and the page stays where it is", async () => {
  given({ title: "Heat" });
  await openTab();
  await mark("Heat");
  await user.click(document.querySelector("h1")!);
  await waitFor(() => expect(isOpen("Heat")).toBe(false));
  expect(scrolls).toEqual(["Heat"]);
  await expectTitles(DONE, ["Heat"]);
});

// Covers REQ-DONE-4
test("the page follows an item I move back, and undo brings me back to Done", async () => {
  for (const title of ["A", "B"]) given({ title });
  for (const title of ["C", "D"]) given({ title }, DONE);
  await openTab();
  window.scrollY = 900;
  await click("C", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  await waitFor(() => expect(scrolls).toEqual(["C"]));
  await clickUndoBar("Undo");
  await expectTitles(DONE, ["C", "D"]);
  await waitFor(() => expect(scrolls).toEqual(["C", 900]));
  window.scrollY = 0;
});

// Covers REQ-ADD-3, REQ-DONE-4
test("the page stays where it is when I say No to moving back a duplicate", async () => {
  given({ title: "Heat" }, DONE);
  given({ title: "Heat" });
  await openTab();
  await click("Heat", "Move back to To watch / read", DONE);
  await answer("No");
  await settled();
  await expectTitles(DONE, ["Heat"]);
  expect(scrolls).toEqual([]);
});

// Covers REQ-DONE-4
test("a double click moves only one item back", async () => {
  for (const title of ["A", "B"]) given({ title }, DONE);
  await openTab();
  await click("A", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["A"]);
  await click("B", "Move back to To watch / read", DONE);
  await settled();
  expect(titles(DONE)).toEqual(["B"]);
});

// Covers REQ-DONE-2
test("a double click marks only one item", async () => {
  given({ title: "A" });
  given({ title: "B" });
  await openTab();
  await click("A", "Mark as watched");
  await expectTitles(DONE, ["A"]);
  await click("B", "Mark as watched");
  await settled();
  expect(titles(TO_WATCH_READ)).toEqual(["B"]);
});

// Covers REQ-DONE-4
test("marking done again uses the new day's date", async () => {
  givenDone(given({ title: "Heat" }), { rating: "4", dateWatchedRead: "1 January 2020" });
  await openTab();
  await click("Heat", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  await markDone("Heat");
  expect(shown("Heat", "Date watched / read")).toBe("18 December 2026");
  expect(shown("Heat", "Rating")).toBe("4");
});

// Covers REQ-DONE-3
test("today is the day on my laptop's clock, also late in the evening", async () => {
  vi.stubEnv("TZ", "America/New_York");
  // Already 19 December in London.
  clock.now = new Date("2026-12-19T02:00:00Z");
  given({ title: "Heat" });
  await openTab();
  await markDone("Heat");
  expect(shown("Heat", "Date watched / read")).toBe("18 December 2026");
  vi.unstubAllEnvs();
});

// Covers REQ-DONE-3
test("half a date isn't saved: the one from before stays", async () => {
  given({ title: "Heat" });
  await openTab();
  const date = (await mark("Heat")).getByLabelText<HTMLInputElement>("Date watched / read");
  // What a browser says when I've deleted only the day. jsdom doesn't.
  Object.defineProperty(date, "validity", { value: { badInput: true } });
  fireEvent.change(date, { target: { value: "" } });
  await user.tab();
  await settled();
  expect(date.value).toBe("2026-12-18");
  expect(shown("Heat", "Date watched / read")).toBe("18 December 2026");
});

test("with “reduce motion” on, the page goes to the item at once instead of sliding", async () => {
  motion.reduced = true;
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  given({ title: "Heat" });
  await openTab();
  await markDone("Heat");
  expect(scroll).toHaveBeenLastCalledWith({ block: "center", behavior: "instant" });
  motion.reduced = false;
  await click("Heat", "Move back to To watch / read", DONE);
  await waitFor(() => expect(scroll).toHaveBeenLastCalledWith({ block: "center", behavior: "smooth" }));
  scroll.mockRestore();
});

// Covers REQ-DONE-3
test("a rough date from before the calendar stays until I pick another", async () => {
  givenDone(given({ title: "Heat" }), { dateWatchedRead: "summer 2019" });
  await openTab();
  await click("Heat", "Edit", DONE);
  const date = within(row("Heat", DONE)).getByLabelText<HTMLInputElement>("Date watched / read");
  expect(date.value).toBe("");
  expect(within(row("Heat", DONE)).getByText("Now: summer 2019")).toBeTruthy();
  await user.click(date);
  await user.tab();
  await settled();
  expect(shown("Heat", "Date watched / read")).toBe("summer 2019");
  await edit("Heat", "Date watched / read", "2019-07-06", DONE);
  await settled();
  expect(shown("Heat", "Date watched / read")).toBe("6 July 2019");
  expect(within(row("Heat", DONE)).queryByText(/^Now:/)).toBeNull();
});

// Covers REQ-DONE-3
test("a day that doesn't exist, typed before the calendar, counts as a rough date", async () => {
  givenDone(given({ title: "Heat" }), { dateWatchedRead: "31 February 2019" });
  await openTab();
  await click("Heat", "Edit", DONE);
  expect(within(row("Heat", DONE)).getByText("Now: 31 February 2019")).toBeTruthy();
});

// Covers REQ-DONE-3
test.each([1, 4, 5])("a rating of %i shows that many stars out of 5", async (rating) => {
  givenDone(given({ title: "Heat", recommender: "Anna" }), { rating: String(rating) });
  await openTab();
  const stars = within(row("Heat", DONE)).getByTitle(`Rating: ${rating} out of 5`);
  expect(stars.querySelectorAll(".icon")).toHaveLength(5);
  expect(stars.querySelectorAll(".given")).toHaveLength(rating);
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
test("the date, rating and would recommend can be changed later, and any day is saved", async () => {
  given({ title: "Heat" }, DONE);
  await openTab();
  await edit("Heat", "Date watched / read", "2031-01-01", DONE);
  await edit("Heat", "Rating", "3", DONE);
  await user.selectOptions(within(row("Heat", DONE)).getByLabelText("Would recommend"), "No");
  await settled();
  expect(shown("Heat", "Date watched / read")).toBe("1 January 2031");
  expect(shown("Heat", "Rating")).toBe("3");
  expect(shown("Heat", "Would recommend")).toBe("No");
});

// Covers REQ-ADD-3
test("moving back asks about a duplicate, and No or closing the tab changes nothing", async () => {
  given({ title: "Heat" }, DONE);
  await openTab();
  await add({ Title: "Heat" });
  await answer("Yes");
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
