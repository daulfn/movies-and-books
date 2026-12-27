import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  add, answer, app, card, click, clickInMessage, clickUndoBar, DONE, drag, edit, expectMessage,
  expectNoMessages, expectNoQuestion, expectTitles, given, mark, markDone, openTab, pressCmdZ, reopenTab, row, scrolls,
  settled, switchTo, titles, TO_WATCH_READ, typeInField, undoBar, user,
} from "./harness.tsx";

function givenItems(...names: string[]) {
  return names.map((title) => given({ title, recommender: "Anna" }));
}

/** Undo, with the button and then with the keys: each example allows both. */
const WAYS = [["the Undo button", () => clickUndoBar("Undo")], ["Cmd+Z", () => pressCmdZ()]] as const;

// Covers REQ-EDIT-5
test.each(WAYS)("DONE-5: Undo right after marking done (%s)", async (_way, undo) => {
  givenItems("A", "B", "C");
  await openTab();
  await mark("B");
  await undo();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  expect(titles(DONE)).toEqual([]);
  expect(app.database.prepare("SELECT date_watched_read AS date FROM items WHERE title = 'B'").get()).toEqual({ date: "" });
  // The page follows B back too.
  await waitFor(() => expect(scrolls).toEqual(["B", "B"]));
});

// Covers REQ-DONE-3, REQ-EDIT-5
test.each(WAYS)("undo takes back a rating first, and then marking done (%s)", async (_way, undo) => {
  givenItems("A");
  await openTab();
  await markDone("A", { Rating: "4" });
  expect(within(row("A", DONE)).getByTitle("Rating: 4 out of 5")).toBeTruthy();
  await undo();
  await settled();
  expect(titles(DONE)).toEqual(["A"]);
  // It's still on Done, so the page stays there.
  expect(scrolls).toEqual(["A"]);
  expect(app.database.prepare("SELECT rating FROM items").get()).toEqual({ rating: null });
  await undo();
  await expectTitles(TO_WATCH_READ, ["A"]);
});

// Covers REQ-EDIT-5
test.each(WAYS)("the page follows an item wherever undo and redo put it, but not when only a field changes (%s)", async (way, undo) => {
  const redo = () => (way === "Cmd+Z" ? pressCmdZ({ shift: true }) : clickUndoBar("Redo"));
  givenItems("A", "B", "C");
  await openTab();
  await drag("C", "A");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  expect(scrolls).toEqual([]);
  await undo();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  await waitFor(() => expect(scrolls).toEqual(["C"]));
  await redo();
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await waitFor(() => expect(scrolls).toEqual(["C", "C"]));

  await markDone("A");
  await undo();
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await redo();
  await expectTitles(DONE, ["A"]);
  await waitFor(() => expect(scrolls.slice(2)).toEqual(["A", "A", "A"]));

  await edit("B", "Notes", "Loud");
  await user.click(document.querySelector("h1")!);
  await undo();
  await waitFor(() => expect(card("B")).not.toContain("Loud"));
  await settled();
  expect(scrolls).toHaveLength(5);
});

// Covers REQ-EDIT-5
test("the page goes to an item I deleted once it's back, also with Undo in the message", async () => {
  givenItems("A", "B");
  await openTab();
  await click("A", "Delete");
  await expectTitles(TO_WATCH_READ, ["B"]);
  await clickInMessage("Undo");
  await expectTitles(TO_WATCH_READ, ["A", "B"]);
  await waitFor(() => expect(scrolls).toEqual(["A"]));
});

// Covers REQ-DONE-3, REQ-EDIT-5
test("the optional fields don't open again when I redo marking done", async () => {
  givenItems("A");
  await openTab();
  await mark("A");
  await pressCmdZ();
  await expectTitles(TO_WATCH_READ, ["A"]);
  await clickUndoBar("Redo");
  await expectTitles(DONE, ["A"]);
  expect(within(row("A", DONE)).queryByLabelText("Rating")).toBeNull();
});

// Covers REQ-EDIT-5
test("Cmd+Z in the calendar, after picking another day, takes back that day", async () => {
  givenItems("A");
  await openTab();
  const date = (await mark("A")).getByLabelText<HTMLInputElement>("Date watched / read");
  fireEvent.change(date, { target: { value: "2026-12-05" } });
  await pressCmdZ();
  await waitFor(() => expect(undoBar("Redo").disabled).toBe(false));
  await settled();
  expect(date.value).toBe("2026-12-18");
  expect(card("A", DONE)).toContain("18 December 2026");
});

// Covers REQ-EDIT-2, REQ-EDIT-5
test.each(WAYS)("EDIT-2: Delete, then undo (%s)", async (_way, undo) => {
  givenItems("A", "B", "C");
  await openTab();
  await click("B", "Delete");
  await expectTitles(TO_WATCH_READ, ["A", "C"]);
  await undo();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
});

// Covers REQ-EDIT-2
test("EDIT-3: Delete happens at once", async () => {
  givenItems("A", "C");
  await openTab();
  await click("C", "Delete");
  await expectTitles(TO_WATCH_READ, ["A"]);
  expectNoQuestion();
  await expectMessage("Deleted C ·Undo");
  await clickInMessage("Undo");
  await expectTitles(TO_WATCH_READ, ["A", "C"]);
});

// Covers REQ-EDIT-2
test("the deleted message goes after my next change, or 10 seconds", async () => {
  givenItems("A", "B", "C", "D");
  await openTab();
  await click("D", "Delete");
  await expectMessage("Deleted D");
  await click("C", "Move to top");
  await settled();
  expectNoMessages();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  try {
    fireEvent.click(within(row("A")).getByRole("button", { name: "Delete" }));
    await expectMessage("Deleted A");
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    await expectMessage("Deleted A");
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expectNoMessages();
  } finally {
    vi.useRealTimers();
  }
});

// Covers REQ-EDIT-5
test("EDIT-4: Undo ends when the tab closes", async () => {
  givenItems("A", "C");
  await openTab();
  await click("C", "Delete");
  await expectTitles(TO_WATCH_READ, ["A"]);
  await reopenTab();
  expect(titles(TO_WATCH_READ)).toEqual(["A"]);
  expect(undoBar("Undo").disabled).toBe(true);
  await pressCmdZ();
  expect(titles(TO_WATCH_READ)).toEqual(["A"]);
});

// Covers REQ-EDIT-5
test.each(WAYS)("EDIT-5: Undo a reorder (%s)", async (_way, undo) => {
  givenItems("A", "B", "C");
  await openTab();
  await click("C", "Move to top");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await undo();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
});

// Covers REQ-EDIT-5
test.each(WAYS)("EDIT-6: Undo an add (%s)", async (_way, undo) => {
  givenItems("A", "B");
  await openTab();
  await add({ Title: "C", "Recommended by": "Ben" });
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  await undo();
  await expectTitles(TO_WATCH_READ, ["A", "B"]);
  await clickUndoBar("Redo");
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  expect(card("C")).toContain("Recommended by Ben");
});

// Covers REQ-EDIT-5
test("EDIT-7: Undo a text edit", async () => {
  given({ title: "Past Lives", notes: "watch it in a cinema" });
  await openTab();
  await typeInField("Past Lives", "Notes", "skip it");
  // Clicking Undo is what leaves the field.
  await clickUndoBar("Undo");
  await waitFor(() => expect(card("Past Lives")).toContain("watch it in a cinema"));
  expect(card("Past Lives")).not.toContain("skip it");
});

// Covers REQ-EDIT-5
test.each([["the Redo button", () => clickUndoBar("Redo")], ["Cmd+Shift+Z", () => pressCmdZ({ shift: true })]])(
  "EDIT-8: Redo (%s)",
  async (_way, redo) => {
    givenItems("A", "B", "C");
    await openTab();
    await click("B", "Delete");
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
    await redo();
    await expectTitles(TO_WATCH_READ, ["A", "C"]);
    await expectMessage("Redid: deleted B");
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  },
);

// Covers REQ-EDIT-5
test("EDIT-9: A new change clears redo", async () => {
  givenItems("A", "B", "C");
  await openTab();
  await click("B", "Delete");
  await clickUndoBar("Undo");
  expect(undoBar("Redo").disabled).toBe(false);
  await click("C", "Move to top");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await settled();
  expect(undoBar("Redo").disabled).toBe(true);
  await pressCmdZ({ shift: true });
  expect(titles(TO_WATCH_READ)).toEqual(["C", "A", "B"]);
});

// Covers REQ-EDIT-5
test("EDIT-15: Undo two edits in a row", async () => {
  given({ title: "Heat", notes: "Old" });
  await openTab();
  await edit("Heat", "Notes", "Ben");
  await edit("Heat", "Notes", "Anna");
  await waitFor(() => expect(card("Heat")).toContain("Anna"));
  await pressCmdZ();
  await waitFor(() => expect(card("Heat")).toContain("Ben"));
  await pressCmdZ();
  await waitFor(() => expect(card("Heat")).toContain("Old"));
});

// Covers REQ-EDIT-5
test("EDIT-25: Undo remembers the last 100 changes", async () => {
  given({ title: "Heat", notes: "0" });
  await openTab();
  await click("Heat", "Edit");
  const field = within(row("Heat")).getByLabelText<HTMLInputElement>("Notes");
  for (let number = 1; number <= 101; number++) {
    fireEvent.change(field, { target: { value: String(number) } });
    fireEvent.blur(field);
    await act(settled);
  }
  for (let times = 0; times < 100; times++) await pressCmdZ();
  expect(field.value).toBe("1");
  await pressCmdZ();
  expect(field.value).toBe("1");
  await expectMessage("Nothing more to undo: only your last 100 changes are kept.");
}, 30_000);

// Covers REQ-EDIT-5
test("EDIT-26: Each tab undoes only its own changes", async () => {
  given({ title: "Heat", notes: "Old" });
  given({ title: "Dune", notes: "Short" });
  const tab1 = await openTab();
  await edit("Heat", "Notes", "Ben");
  const tab2 = await openTab();
  await edit("Dune", "Notes", "Long");
  await settled();
  switchTo(tab1);
  await pressCmdZ();
  await waitFor(() => expect(card("Heat")).toContain("Old"));
  expect(card("Dune")).toContain("Long");
  switchTo(tab2);
  await pressCmdZ();
  await waitFor(() => expect(card("Dune")).toContain("Short"));
  expect(card("Heat")).toContain("Old");
});

// Covers REQ-EDIT-5
test("EDIT-27: Undoing a move after other items moved", async () => {
  givenItems("A", "B", "C", "D");
  const tab1 = await openTab();
  await click("D", "Move to top");
  await expectTitles(TO_WATCH_READ, ["D", "A", "B", "C"]);
  await settled();
  await openTab();
  await click("A", "Move to bottom");
  await settled();
  expect(titles(TO_WATCH_READ)).toEqual(["D", "B", "C", "A"]);
  switchTo(tab1);
  await pressCmdZ();
  await expectTitles(TO_WATCH_READ, ["B", "C", "D", "A"]);
});

// Covers REQ-EDIT-5
test("EDIT-28: Undo says what it undid", async () => {
  givenItems("Heat");
  await openTab();
  await click("Heat", "Delete");
  await pressCmdZ();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  await expectMessage("Undid: deleted Heat");
});

// Covers REQ-EDIT-5
test("EDIT-32: Undo brings back a duplicate without asking", async () => {
  givenItems("Heat");
  const tab1 = await openTab();
  await click("Heat", "Delete");
  await settled();
  await openTab();
  await add({ Title: "Heat", "Recommended by": "Anna" });
  await settled();
  switchTo(tab1);
  await clickUndoBar("Undo");
  await expectTitles(TO_WATCH_READ, ["Heat", "Heat"]);
  expectNoQuestion();
});

// Covers REQ-EDIT-5
test("EDIT-33: Undo when the item above is gone", async () => {
  givenItems("A", "B", "C");
  const tab1 = await openTab();
  await click("C", "Move to top");
  await settled();
  await openTab();
  await click("B", "Delete");
  await settled();
  switchTo(tab1);
  await clickUndoBar("Undo");
  await expectTitles(TO_WATCH_READ, ["A", "C"]);
});

// Covers REQ-EDIT-5
test("EDIT-34: Cmd+Z in a field I haven't typed in", async () => {
  given({ title: "Heat", genre: "Crime" });
  await openTab();
  await edit("Heat", "Genre", "Drama");
  await settled();
  expect(document.activeElement).toBe(within(row("Heat")).getByLabelText("Link"));
  await pressCmdZ();
  expect(card("Heat")).toContain("Crime");

  // Once I've typed, the browser's own undo works on the text.
  await user.keyboard("abc");
  await pressCmdZ({ shift: true });
  expect(card("Heat")).toContain("Crime");
});

// Covers REQ-EDIT-5
test("Cmd+Z while I'm typing is left to the browser, and doesn't undo an earlier change", async () => {
  given({ title: "Heat", genre: "Crime" });
  await openTab();
  await edit("Heat", "Genre", "Drama");
  await settled();
  const field = await typeInField("Heat", "Notes", "abc");
  // False would mean that the app took the key for itself.
  expect(fireEvent.keyDown(field, { key: "z", code: "KeyZ", metaKey: true })).toBe(true);
  await settled();
  expect(card("Heat")).toContain("Drama");
  expect(field.value).toBe("abc");
});

// Covers REQ-EDIT-7, which has no example of its own for two tabs
test("undo after a change in another tab changes nothing, says why, and offers an earlier change", async () => {
  given({ title: "Dune", notes: "Short" });
  given({ title: "Heat", notes: "Old" });
  const tab1 = await openTab({ behind: true });
  await edit("Dune", "Notes", "Long");
  await edit("Heat", "Notes", "Ben");
  await settled();
  const tab2 = await openTab();
  await edit("Heat", "Notes", "Anna's");
  await settled();
  switchTo(tab1);
  for (let times = 0; times < 2; times++) {
    await pressCmdZ();
    await expectMessage("Can't undo your edit to Heat: it was changed in another tab since.");
    expect(card("Heat")).toContain("Anna's");
    expect(card("Dune")).toContain("Long");
  }
  await clickInMessage("Undo my earlier edit to Dune instead");
  expect(card("Dune")).toContain("Short");
  expect(card("Heat")).toContain("Anna's");

  // Putting the note back in the other tab is another change, so undo still refuses.
  switchTo(tab2);
  await pressCmdZ();
  expect(card("Heat")).toContain("Ben");
  switchTo(tab1);
  await pressCmdZ();
  await expectMessage("Can't undo your edit to Heat: it was changed in another tab since.");
});

// Covers REQ-EDIT-7
test("undoing an add is refused after any change elsewhere, and an earlier move can be undone instead", async () => {
  givenItems("A", "B");
  const tab1 = await openTab();
  await drag("B", "A");
  await add({ Title: "Heat", "Recommended by": "Anna" });
  await settled();
  await openTab();
  await edit("Heat", "Genre", "Crime");
  await settled();
  switchTo(tab1);
  await clickUndoBar("Undo");
  await expectMessage("Can't undo adding Heat: it was changed in another tab since.");
  expect(titles(TO_WATCH_READ)).toEqual(["B", "A", "Heat"]);
  await clickInMessage("Undo my earlier change to B instead");
  expect(titles(TO_WATCH_READ)).toEqual(["A", "B", "Heat"]);
});

// Covers REQ-EDIT-7
test("undo still works when another tab changed a different field", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab1 = await openTab();
  await edit("Heat", "Notes", "Ben");
  await settled();
  await openTab();
  await edit("Heat", "Genre", "Thriller");
  await settled();
  switchTo(tab1);
  await pressCmdZ();
  expect(card("Heat")).toContain("Old");
  expect(card("Heat")).toContain("Thriller");
});

// Covers REQ-EDIT-5
test("a duplicate I decide not to add leaves nothing to undo", async () => {
  givenItems("Heat");
  await openTab();
  await add({ Title: "Heat" });
  await answer("No");
  await settled();
  expect(titles(TO_WATCH_READ)).toEqual(["Heat"]);
  expect(undoBar("Undo").disabled).toBe(true);
});

// Covers REQ-EDIT-5
test("moving back can be undone: the item returns to its place on Done", async () => {
  given({ title: "A" }, DONE);
  given({ title: "B" }, DONE);
  await openTab();
  await click("A", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["A"]);
  await clickUndoBar("Undo");
  await expectTitles(DONE, ["A", "B"]);
  expect(titles(TO_WATCH_READ)).toEqual([]);
});

// Covers REQ-EDIT-5
test("undo still works after the app was stopped and started with the tab open", async () => {
  givenItems("A", "B");
  await openTab();
  await click("B", "Delete");
  await settled();
  const port = Number(new URL(app.url).port);
  await app.stop();
  await app.start(port);
  await clickUndoBar("Undo");
  await expectTitles(TO_WATCH_READ, ["A", "B"]);
});
