import { fireEvent, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, answer, card, claude, click, closeTab, DONE, drag, edit, editInOtherTab, expectMessage,
  expectNoMessages, expectQuestion, expectTitles, expectUnsavedBox, given, givenDone, mark, markDone, openTab, read, row,
  settled, switchTo, titles, TO_WATCH_READ, typeInField, user,
} from "./harness.tsx";

function givenItems(...names: string[]) {
  return names.map((title) => given({ title, recommender: "Anna" }));
}

const alertIn = (title: string) => within(row(title)).findByRole("alert");

// Covers REQ-ORDER-2
test("ORDER-6: Moving in a tab that hasn’t caught up", async () => {
  givenItems("A", "B", "C");
  const tab1 = await openTab({ behind: true });
  const tab2 = await openTab();
  await click("C", "Move to top");
  await settled();
  switchTo(tab1);
  expect(titles(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
  await drag("B", "A");
  await expectTitles(TO_WATCH_READ, ["C", "B", "A"]);
  expectNoMessages();
  switchTo(tab2);
  await tab2.catchUp();
  expect(titles(TO_WATCH_READ)).toEqual(["C", "B", "A"]);
});

// Covers REQ-ORDER-2
test("ORDER-9: The item I drop next to is gone", async () => {
  givenItems("A", "B", "C");
  const tab1 = await openTab({ behind: true });
  await openTab();
  await click("A", "Delete");
  await settled();
  switchTo(tab1);
  await drag("B", "A");
  await expectMessage("A was changed elsewhere. Here's the latest.");
  expect(titles(TO_WATCH_READ)).toEqual(["B", "C"]);
});

// Covers REQ-EDIT-6
test("EDIT-11: Another tab updates on its own", async () => {
  givenItems("A", "B", "C");
  const tab2 = await openTab();
  await openTab();
  await click("B", "Delete");
  switchTo(tab2);
  expect(titles(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
  await waitFor(() => expect(titles(TO_WATCH_READ)).toEqual(["A", "C"]), { timeout: 5_000 });
}, 10_000);

// Covers REQ-EDIT-6
test("EDIT-13: Editing an item deleted in another tab", async () => {
  givenItems("A", "B", "C");
  const tab1 = await openTab();
  const tab2 = await openTab({ behind: true });
  switchTo(tab1);
  await click("B", "Delete");
  await settled();
  switchTo(tab2);
  await typeInField("B", "Notes", "Anna loved it");
  await tab2.catchUp();
  expect((await alertIn("B")).textContent).toBe(
    "This item was deleted elsewhere. The text you're typing won't be saved. Copy it now if you want to keep it.",
  );
  expect(titles(TO_WATCH_READ)).toEqual(["A", "B", "C"]);
  await user.tab();
  await expectTitles(TO_WATCH_READ, ["A", "C"]);
  const box = await expectUnsavedBox("Anna loved it");
  await user.click(box.getByRole("button", { name: "Copy" }));
  expect(await navigator.clipboard.readText()).toBe("Anna loved it");
  await user.click(box.getByRole("button", { name: "Close box" }));
  expect(tab2.root.textContent).not.toContain("Anna loved it");
});

// Covers REQ-EDIT-6
test("leaving the field before the tab has caught up saves nothing either", async () => {
  givenItems("A", "B");
  const tab1 = await openTab();
  const tab2 = await openTab({ behind: true });
  switchTo(tab1);
  await click("B", "Delete");
  await settled();
  switchTo(tab2);
  await edit("B", "Notes", "Anna loved it");
  await expectTitles(TO_WATCH_READ, ["A"]);
  await expectUnsavedBox("Anna loved it");
});

// Covers REQ-EDIT-6
test("EDIT-20: Another tab changes the field I'm typing in", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab1 = await openTab();
  const tab2 = await openTab();
  const field = await typeInField("Heat", "Notes", "Anna loved it");
  await editInOtherTab(tab1, "Heat", "Notes", "Ben's pick");
  await tab2.catchUp();
  expect((await alertIn("Heat")).textContent).toBe(
    "This note was just changed in another tab. The text you're typing here won't be saved. Copy it now if you want to keep it.",
  );
  expect(field.value).toBe("Anna loved it");
  await user.tab();
  await waitFor(() => expect(field.value).toBe("Ben's pick"));
  await expectUnsavedBox("Anna loved it");
  expect(within(row("Heat")).queryByRole("alert")).toBeNull();

  // Pasting my text back in is a new edit, saved as usual.
  await edit("Heat", "Notes", "Anna loved it");
  await settled();
  expect(field.value).toBe("Anna loved it");
  switchTo(tab1);
  await tab1.catchUp();
  expect(card("Heat")).toContain("Anna loved it");
});

// Covers REQ-EDIT-6
test("closing the tab doesn't save over a change made elsewhere", async () => {
  given({ title: "Heat", notes: "Old" });
  const tab1 = await openTab({ behind: true });
  await openTab();
  await edit("Heat", "Notes", "Ben's pick");
  await settled();
  switchTo(tab1);
  await typeInField("Heat", "Notes", "Anna loved it");
  await closeTab();
  await openTab();
  expect(card("Heat")).toContain("Ben's pick");
});

// Covers REQ-EDIT-6
test("changes to different fields in two tabs are both saved", async () => {
  given({ title: "Heat", recommender: "Anna", notes: "Old" });
  const tab1 = await openTab();
  const tab2 = await openTab();
  const field = await typeInField("Heat", "Notes", "Anna loved it");
  const cursor = document.activeElement;
  await editInOtherTab(tab1, "Heat", "Genre", "Thriller");
  await tab2.catchUp();
  expect(document.activeElement).toBe(cursor);
  expect(field.value).toBe("Anna loved it");
  await user.tab();
  await settled();
  expect(card("Heat")).toContain("Anna loved it");
  expect(card("Heat")).toContain("Thriller");
  expectNoMessages();
});

// Covers REQ-EDIT-6
test("the card I'm typing in stays put when the item is marked done elsewhere, and my text is saved", async () => {
  const [, heat] = givenItems("A", "Heat", "C");
  const tab = await openTab();
  const field = await typeInField("Heat", "Notes", "Anna loved it");
  givenDone(heat!);
  await tab.catchUp();
  expect(titles(TO_WATCH_READ)).toEqual(["A", "Heat", "C"]);
  expect(titles(DONE)).toEqual([]);
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe("Anna loved it");
  await user.tab();
  await expectTitles(DONE, ["Heat"]);
  expect(titles(TO_WATCH_READ)).toEqual(["A", "C"]);
  expect(card("Heat", DONE)).toContain("Anna loved it");
});

// Covers REQ-EDIT-6
test.each([
  ["Move to top", () => click("Heat", "Move to top")],
  ["Delete", () => click("Heat", "Delete")],
  ["Mark as watched", () => click("Heat", "Mark as watched")],
])("%s isn't made when the item was marked done elsewhere", async (_button, change) => {
  givenItems("A", "Heat");
  const tab1 = await openTab({ behind: true });
  await openTab();
  await markDone("Heat", { Rating: "5" });
  await settled();
  switchTo(tab1);
  await change();
  await expectMessage("Heat was changed elsewhere. Here's the latest.");
  expect(titles(TO_WATCH_READ)).toEqual(["A"]);
  expect(titles(DONE)).toEqual(["Heat"]);
  expect(card("Heat", DONE)).toContain("5");
});

// Covers REQ-EDIT-6
test("an item isn't moved back again when it was already moved back and moved up elsewhere", async () => {
  givenItems("A");
  givenDone(given({ title: "Heat", recommender: "Anna" }));
  const tab1 = await openTab({ behind: true });
  await openTab();
  await click("Heat", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["A", "Heat"]);
  await click("Heat", "Move to top");
  await settled();
  switchTo(tab1);
  await click("Heat", "Move back to To watch / read", DONE);
  await expectMessage("Heat was changed elsewhere. Here's the latest.");
  expect(titles(TO_WATCH_READ)).toEqual(["Heat", "A"]);
});

// Covers REQ-EDIT-6
test.each(["Move to top", "Delete", "Mark as watched"])("%s isn't made when the item was moved elsewhere", async (button) => {
  givenItems("A", "B", "Heat");
  const tab1 = await openTab({ behind: true });
  await openTab();
  await drag("Heat", "B");
  await settled();
  switchTo(tab1);
  await click("Heat", button);
  await expectMessage("Heat was changed elsewhere. Here's the latest.");
  expect(titles(TO_WATCH_READ)).toEqual(["A", "Heat", "B"]);
  expect(titles(DONE)).toEqual([]);
});

// Covers REQ-DONE-3, REQ-EDIT-6
test("a date I pick right after marking done doesn't replace one Claude just saved", async () => {
  givenItems("Heat");
  const tab1 = await openTab();
  const date = (await mark("Heat")).getByLabelText<HTMLInputElement>("Date watched / read");
  fireEvent.change(date, { target: { value: "2026-12-20" } });
  const { id, version } = await read("Heat");
  await claude("edit_item", { id, version, field: "dateWatchedRead", value: "2026-12-05" });
  await tab1.catchUp();
  await user.tab();
  // One box, with the date the way it's shown everywhere.
  await expectUnsavedBox("20 December 2026");
  expect(date.value).toBe("2026-12-05");
  expect(card("Heat", DONE)).toContain("5 December 2026");
});

// Covers REQ-EDIT-6: a change to another field doesn't count
test("deleting works when only the note was changed elsewhere", async () => {
  givenItems("A", "Heat");
  const tab1 = await openTab({ behind: true });
  await openTab();
  await edit("Heat", "Notes", "New");
  await settled();
  switchTo(tab1);
  await click("Heat", "Delete");
  await expectTitles(TO_WATCH_READ, ["A"]);
  await expectMessage("Deleted Heat");
});

// Covers REQ-EDIT-6
test("typing again while my own edit is being saved isn't mistaken for a change elsewhere", async () => {
  given({ title: "Heat", notes: "Old" });
  await openTab();
  const field = await typeInField("Heat", "Notes", "one");
  await user.tab();
  await user.click(field);
  await user.paste(" two");
  await user.tab();
  await settled();
  expect(field.value).toBe("one two");
  expect(card("Heat")).toContain("one two");
  expect(within(row("Heat")).queryByRole("group", { name: /^The .* you typed for/ })).toBeNull();
});

// Covers REQ-ADD-2 with an item added elsewhere meanwhile
test("the duplicate question sees what another tab just added", async () => {
  const tab1 = await openTab({ behind: true });
  await openTab();
  await add({ Title: "Heat", "Recommended by": "Anna" });
  await settled();
  switchTo(tab1);
  expect(titles(TO_WATCH_READ)).toEqual([]);
  await add({ Title: "Heat", "Recommended by": "Ben" });
  await expectQuestion(/already on To watch \/ read/);
  await answer("No");
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  expect(card("Heat")).toContain("Recommended by Anna");
});
