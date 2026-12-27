import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import {
  animations, app, click, clickUndoBar, clock, closeTab, DONE, drag, dragPast, expectMessage, expectTitles, given,
  givenDone, motion, openTab, pretendLayout, reopenTab, row, scrolls, settled, TO_WATCH_READ,
} from "./harness.tsx";

let ids: number[];

beforeEach(() => {
  ids = ["A", "B", "C"].map((title) => given({ title }));
});

// Covers REQ-ORDER-2
test("ORDER-1: Move an item up", async () => {
  await openTab();
  await drag("C", "B");
  await expectTitles(TO_WATCH_READ, ["A", "C", "B"]);
  await drag("C", "A");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await closeTab();
  await app.restart();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
});

// Covers REQ-ORDER-2
test("ORDER-2: Move an item down", async () => {
  await openTab();
  await drag("A", "B");
  await expectTitles(TO_WATCH_READ, ["B", "A", "C"]);
});

// Covers REQ-ORDER-2
test("ORDER-3: Top item can't go higher", async () => {
  await openTab();
  await dragPast("A", "top");
  await settled();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  expect(screen.getByRole("status", { name: "Messages" }).textContent).toBe("");
});

// Covers REQ-ORDER-4
test("ORDER-4: Done list is newest at the bottom", async () => {
  clock.now = new Date("2026-12-17T12:00:00Z");
  givenDone(ids[0]!, { dateWatchedRead: "18 December 2026" });
  clock.now = new Date("2026-12-18T12:00:00Z");
  givenDone(ids[1]!, { dateWatchedRead: "1 January 2020" });
  await openTab();
  await expectTitles(DONE, ["A", "B"]);
});

// Covers REQ-ORDER-2
test("ORDER-5: Bottom item can't go lower", async () => {
  await openTab();
  await dragPast("C", "bottom");
  await settled();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  expect(screen.getByRole("status", { name: "Messages" }).textContent).toBe("");
});

// Covers REQ-ORDER-2
test("ORDER-7: Straight to the top or bottom", async () => {
  await openTab();
  await click("C", "Move to top");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await settled();
  await reopenTab();
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await click("C", "Move to bottom");
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  await settled();
  await reopenTab();
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
});

/** The "Move to…" buttons on an item's card. */
function moveButtons(title: string) {
  return within(row(title))
    .queryAllByRole("button", { name: /^Move to/ })
    .map((button) => button.getAttribute("aria-label"));
}

// Covers REQ-ORDER-2
test("ORDER-8: No button that does nothing", async () => {
  await openTab();
  expect(moveButtons("A")).toEqual(["Move to bottom"]);
  expect(moveButtons("B")).toEqual(["Move to top", "Move to bottom"]);
  expect(moveButtons("C")).toEqual(["Move to top"]);
  await click("C", "Move to top");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  expect(moveButtons("C")).toEqual(["Move to bottom"]);
  expect(moveButtons("B")).toEqual(["Move to top"]);
});

// --- Requirements without an example of their own ---

// Covers REQ-ORDER-2
test("an item can be dragged past several others, up or down, and the order is saved", async () => {
  given({ title: "D" });
  await openTab();
  await drag("D", "B");
  await expectTitles(TO_WATCH_READ, ["A", "D", "B", "C"]);
  await drag("A", "C");
  await expectTitles(TO_WATCH_READ, ["D", "B", "C", "A"]);
  await reopenTab();
  await expectTitles(TO_WATCH_READ, ["D", "B", "C", "A"]);
});

// Covers REQ-ORDER-2, CON-10
test("a move that can't be saved goes back to where it was", async () => {
  await openTab();
  app.database.exec("PRAGMA query_only = ON");
  await drag("C", "A");
  await expectMessage("Couldn’t save: something went wrong.");
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
});

// Covers REQ-ORDER-4
test("items on Done can't be dragged", async () => {
  givenDone(ids[0]!);
  await openTab();
  expect(within(row("A", DONE)).queryByRole("button", { name: "Drag to move A" })).toBeNull();
  expect(within(row("B")).getByRole("button", { name: "Drag to move B" })).toBeTruthy();
});

// Asked for by Daniela on 2026-12-18
test("the only card on the list has no buttons to move it", async () => {
  givenDone(ids[0]!);
  givenDone(ids[1]!);
  await openTab();
  expect(moveButtons("C")).toEqual([]);
});

// Asked for by Daniela on 2026-12-18
test("the grip and the move buttons are together in one group", async () => {
  await openTab();
  const group = within(row("B")).getByRole("group", { name: "Move B" });
  const names = within(group)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent);
  expect(names).toEqual(["Move to top", "Move to bottom", "Drag to move B"]);
});

const slides = () =>
  animations.filter(({ from }) => from.transform).map(({ title, from }) => `${title} from ${from.transform}`);
const highlighted = () => animations.filter(({ from }) => from.backgroundColor).map(({ title }) => title);

// Asked for by Daniela on 2026-12-18
test("after Move to top, the cards slide to their new places and the moved one is highlighted", async () => {
  await openTab();
  pretendLayout();
  await click("C", "Move to top");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await settled();
  expect(slides()).toEqual(["C from translateY(200px)", "A from translateY(-100px)", "B from translateY(-100px)"]);
  expect(highlighted()).toEqual(["C"]);
});

// Asked for by Daniela on 2026-12-18
test("with “reduce motion” on, the moved card is highlighted but nothing slides", async () => {
  motion.reduced = true;
  await openTab();
  pretendLayout();
  await click("A", "Move to bottom");
  await expectTitles(TO_WATCH_READ, ["B", "C", "A"]);
  expect(slides()).toEqual([]);
  expect(highlighted()).toEqual(["A"]);
});

// Asked for by Daniela on 2026-12-27
test.each([["Move to bottom", "A", ["B", "C", "A"]], ["Move to top", "C", ["C", "A", "B"]]] as const)(
  "the page goes to where the item is now after %s, and after undoing it",
  async (button, title, order) => {
    await openTab();
    await click(title, button);
    await expectTitles(TO_WATCH_READ, [...order]);
    await settled();
    expect(scrolls).toEqual([title]);
    await clickUndoBar("Undo");
    await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
    await waitFor(() => expect(scrolls).toEqual([title, title]));
  },
);

// Asked for by Daniela on 2026-12-27
test("the page goes to the item's new place, not to where it still looks to be while it slides", async () => {
  await openTab();
  pretendLayout();
  let slidesBefore = -1;
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementationOnce(() => void (slidesBefore = slides().length));
  await click("A", "Move to bottom");
  await expectTitles(TO_WATCH_READ, ["B", "C", "A"]);
  expect(slidesBefore).toBe(0);
  expect(slides()).toHaveLength(3);
  vi.restoreAllMocks();
});

// Asked for by Daniela on 2026-12-27
test("if a move can't be saved, the page goes back too", async () => {
  await openTab();
  window.scrollY = 300;
  app.database.exec("PRAGMA query_only = ON");
  await click("A", "Move to bottom");
  await expectMessage("Couldn’t save: something went wrong.");
  await expectTitles(TO_WATCH_READ, ["A", "B", "C"]);
  await waitFor(() => expect(scrolls).toEqual(["A", 300]));
});

// Asked for by Daniela on 2026-12-18
test("a dragged card is already in place, so nothing slides", async () => {
  await openTab();
  await drag("C", "A");
  await expectTitles(TO_WATCH_READ, ["C", "A", "B"]);
  await settled();
  expect(animations).toEqual([]);
});
