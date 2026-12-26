import { fireEvent, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, answer, answerRecommender, card, checked, closeTab, DONE, edit, expectMessage, expectNoQuestion, expectQuestion, expectTitles,
  given, givenChecked, givenMatched, openTab, pick, row, settled, tmdb, TO_WATCH_READ, undoBar,
} from "./harness.tsx";
import { HEAT, LITTLE_WOMEN_1994, LITTLE_WOMEN_2019 } from "./pretend-tmdb.ts";

// Covers REQ-ORDER-3, REQ-DONE-1
test("ADD-1: New items go to the bottom", async () => {
  given({ title: "A" });
  given({ title: "B" });
  await openTab();
  await add({ Title: "Past Lives" });
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["A", "B", "Past Lives"]);
});

// Covers REQ-ADD-1
test("ADD-2: Type defaults to Movie", async () => {
  await openTab();
  await add({ Title: "Past Lives" });
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  expect(within(row("Past Lives")).getByText("Movie")).toBeTruthy();
});

// Covers REQ-ADD-1
test("ADD-3: Blank title is refused", async () => {
  await openTab();
  await add({});
  await expectMessage("A title is needed.");
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, []);
});

// Covers REQ-ADD-1
test("ADD-4: Title of only spaces is refused", async () => {
  await openTab();
  await add({ Title: "   " });
  await expectMessage("A title is needed.");
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, []);
});

// Covers REQ-DONE-1
test("ADD-5: First item on an empty list", async () => {
  await openTab();
  await expectTitles(TO_WATCH_READ, []);
  await add({ Title: "Past Lives" });
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  await expectTitles(DONE, []);
});

// Covers REQ-ADD-2
test("ADD-6: Duplicate, then no", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await add({ Title: "past lives" });
  await expectQuestion(/“Past Lives” is already on To watch \/ read\. Do you still want to add it\?/);
  await answer("No");
  await settled();
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
});

// Covers REQ-ADD-2
test.each([
  ["No", ["Piranesi"]],
  ["Yes", ["Piranesi", "piranesi"]],
] as const)("a duplicate that isn't a movie (%s)", async (reply, left) => {
  given({ title: "Piranesi", type: "Book" });
  await openTab();
  await add({ Title: "piranesi", Type: "Book", "Recommended by": "Ben" });
  await expectQuestion(/“Piranesi” is already on To watch \/ read\. Do you still want to add it\?/);
  await answer(reply);
  await settled();
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, [...left]);
  expect(undoBar("Undo").disabled).toBe(reply === "No");
});

// Covers REQ-ADD-2, REQ-NUDGE-1
test("a book with no recommender still gets the question who recommended it", async () => {
  await openTab();
  await add({ Title: "Piranesi", Type: "Book" });
  await answerRecommender("Ben");
  await expectTitles(TO_WATCH_READ, ["Piranesi"]);
  await waitFor(() => expect(card("Piranesi")).toContain("Ben"));
});

// Covers REQ-ADD-2, REQ-TITLE-15
test("a year that differs from TMDB's is asked about before duplicates", async () => {
  await givenMatched(HEAT);
  await openTab();
  await add({ Title: "Heat", Year: "1996" });
  await pick("Heat (1995)");
  await expectQuestion(/TMDB has 1995\. Do you want to replace your 1996\?/);
  await answer("Yes");
  await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to add it\?/);
  await answer("Yes");
  await expectQuestion(/Who recommended this\?/);
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["Heat", "Heat"]);
  expect(card("Heat")).toContain("1995 · Crime, Drama, Thriller (from TMDB)");
});

// Covers REQ-ADD-2
test("ADD-7: Duplicate on Done, then yes", async () => {
  given({ title: "A" });
  given({ title: "Past Lives" }, DONE);
  await openTab();
  await add({ Title: "Past Lives" });
  await expectQuestion(/“Past Lives” is already on Done\. Do you still want to add it\?/);
  await answer("Yes");
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["A", "Past Lives"]);
  await expectTitles(DONE, ["Past Lives"]);
});

// Covers CON-10
test("ADD-9: Notes over the limit are cut", async () => {
  await openTab();
  await add({ Title: "Past Lives", Notes: "n".repeat(10_000) + "EXTRA" });
  await answer("Skip");
  await expectMessage("Notes can be up to 10,000 characters.");
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  expect(within(row("Past Lives")).getByText(/^n+$/).textContent).toBe("n".repeat(10_000));
});

// Covers REQ-ADD-2
test("ADD-11: Closing the tab before answering", async () => {
  given({ title: "A" });
  given({ title: "Past Lives" }, DONE);
  await openTab();
  await add({ Title: "Past Lives" });
  await expectQuestion(/already on Done/);
  await answer("Yes");
  await expectQuestion(/Who recommended this\?/);
  await closeTab();
  await openTab();
  await expectTitles(DONE, ["Past Lives"]);
  await expectTitles(TO_WATCH_READ, ["A", "Past Lives"]);
  expect(within(row("Past Lives")).queryByText(/Recommended by/)).toBeNull();
});

// Covers CON-10
test("ADD-12: Title over the limit", async () => {
  await openTab();
  await add({ Title: "t".repeat(300) + "EXTRA" });
  await answer("Skip");
  await expectMessage("Titles can be up to 300 characters.");
  await expectTitles(TO_WATCH_READ, ["t".repeat(300)]);
});

// Covers REQ-ADD-3
test("ADD-14: Renaming to a title already on my list", async () => {
  given({ title: "Piranesi", type: "Book" });
  given({ title: "Piranesy", type: "Book" });
  await openTab();
  await edit("Piranesy", "Title", "Piranesi");
  await expectQuestion(/“Piranesi” is already on To watch \/ read\. Do you still want to change it\?/);
  await answer("Yes");
  await expectTitles(TO_WATCH_READ, ["Piranesi", "Piranesi"]);
});

// Covers REQ-ADD-2
test("ADD-16: A space at the end doesn’t hide a duplicate", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await add({ Title: "Past Lives " });
  await expectQuestion(/“Past Lives” is already on To watch \/ read\. Do you still want to add it\?/);
  await answer("Yes");
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["Past Lives", "Past Lives"]);
});

// Covers REQ-ADD-2, REQ-TITLE-3
test("ADD-17: Closing the matches box", async () => {
  await givenMatched(HEAT);
  await openTab();
  await add({ Title: "Heat" });
  const dialog = await expectQuestion(/Which one do you mean\?/);
  fireEvent.click(dialog.parentElement!);
  await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to add it\?/);
  await answer("No");
  await settled();
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  expect(undoBar("Undo").disabled).toBe(true);
});

// Covers REQ-ADD-2
test("ADD-8: Same title, different year is not a duplicate", async () => {
  await givenMatched(LITTLE_WOMEN_1994);
  tmdb.entries = [LITTLE_WOMEN_2019, LITTLE_WOMEN_1994];
  await openTab();
  await add({ Title: "Little Women", "Recommended by": "Anna" });
  await pick("Little Women (2019)");
  await waitFor(() => expect(card("Little Women")).toContain("2019 · Drama, Romance (from TMDB)"));
  await settled();
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, ["Little Women", "Little Women"]);
});

// Covers REQ-ADD-2
test("ADD-10: The questions come in order", async () => {
  tmdb.entries = [LITTLE_WOMEN_2019, LITTLE_WOMEN_1994];
  await openTab();
  await add({ Title: "Little Women" });
  await expectQuestion(/Which one do you mean\?/);
  await pick("Little Women (2019)");
  await expectQuestion(/Who recommended this\?/);
  await answer("Skip");
});

// Covers REQ-ADD-2
test("ADD-15: A movie with no TMDB year is compared by title", async () => {
  tmdb.state = "unreachable";
  await givenChecked("Heat");
  await openTab();
  await checked();
  tmdb.state = "works";
  tmdb.entries = [HEAT];
  await add({ Title: "Heat" });
  await pick("Heat (1995)");
  await expectQuestion(/“Heat” is already on To watch \/ read\. Do you still want to add it\?/);
  await answer("No");
  await settled();
  expectNoQuestion();
  await expectTitles(TO_WATCH_READ, ["Heat"]);
  expect(card("Heat")).not.toContain("1995");
  expect(undoBar("Undo").disabled).toBe(true);
});

// --- Requirements without an example of their own ---

// Covers REQ-ADD-2
test("a duplicate question I didn't answer counts as Yes for a matched movie too", async () => {
  await givenMatched(HEAT);
  await openTab();
  await add({ Title: "Heat", "Recommended by": "Anna" });
  await pick("Heat (1995)");
  await expectQuestion(/already on To watch \/ read/);
  await closeTab();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Heat", "Heat"]);
});

// Covers REQ-ADD-2
test("a duplicate question I didn't answer counts as Yes", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await add({ Title: "Past Lives" });
  await expectQuestion(/already on To watch \/ read/);
  await closeTab();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Past Lives", "Past Lives"]);
});

// Covers REQ-ADD-2
test("the same title with a different type is not a duplicate", async () => {
  given({ title: "Dune", type: "Book", recommender: "Anna" });
  await openTab();
  await add({ Title: "Dune", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["Dune", "Dune"]);
  expectNoQuestion();
});

// Covers REQ-ADD-2
test("capitals don't matter in other alphabets either", async () => {
  given({ title: "Време разделно" });
  await openTab();
  await add({ Title: "ВРЕМЕ РАЗДЕЛНО" });
  await expectQuestion(/“Време разделно” is already on/);
});

// Covers REQ-ADD-3
test("renaming to a duplicate: No, or closing the tab, changes nothing", async () => {
  given({ title: "Piranesi", type: "Book" });
  given({ title: "Piranesy", type: "Book" });
  await openTab();
  const field = await edit("Piranesy", "Title", "Piranesi");
  await answer("No");
  expect(field.value).toBe("Piranesy");
  await edit("Piranesy", "Title", "Piranesi");
  await expectQuestion(/already on/);
  await closeTab();
  await openTab();
  await expectTitles(TO_WATCH_READ, ["Piranesi", "Piranesy"]);
});

// Covers REQ-ADD-1
test("only web addresses are clickable links", async () => {
  given({ title: "Video", link: "https://example.com/v" });
  given({ title: "Shelf", link: "top shelf" });
  given({ title: "Script", link: "javascript:alert(1)" });
  await openTab();
  expect(within(row("Video")).getByRole("link").getAttribute("href")).toBe("https://example.com/v");
  expect(within(row("Shelf")).getByText("top shelf")).toBeTruthy();
  expect(within(row("Shelf")).queryByRole("link")).toBeNull();
  expect(within(row("Script")).queryByRole("link")).toBeNull();
});

// Covers CON-10
test("a future year typed while adding is asked about once, then added", async () => {
  await openTab();
  await add({ Title: "Dune: Part Three", "Recommended by": "Anna", Year: "2028" });
  await expectQuestion(/This year is in the future\. Are you sure\?/);
  await answer("Yes");
  await expectTitles(TO_WATCH_READ, ["Dune: Part Three"]);
  expect(within(row("Dune: Part Three")).getByText(/2028/)).toBeTruthy();
  expectNoQuestion();
});
