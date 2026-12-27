import { fireEvent, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  answer, app, card, checked, click, clickInMessage, edit, expectMatches, expectMessage, expectQuestion, expectTitles,
  given, givenMatched, openTab, pick, row, settled, tmdb, TO_WATCH_READ, typeInField,
  user,
} from "./harness.tsx";
import { CASINO, CASINO_ROYALE, HEAT } from "./pretend-tmdb.ts";

const isOpen = (title: string) => within(row(title)).queryByLabelText("Title") !== null;

const expectClosed = (title: string) => waitFor(() => expect(isOpen(title)).toBe(false));

async function expectStillOpen(title: string) {
  await settled();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(isOpen(title)).toBe(true);
}

/** The page's own heading: part of no card, and it does nothing when clicked. */
const clickOutside = () => user.click(document.querySelector("h1")!);

// Covers REQ-EDIT-8
test("EDIT-35: The Edit form closes when I'm finished", async () => {
  given({ title: "RoboCop" });
  await openTab();
  await typeInField("RoboCop", "Title", "Helsig");
  await user.keyboard("{Enter}");
  await expectTitles(TO_WATCH_READ, ["Helsig"]);
  await expectClosed("Helsig");
  expect(within(row("Helsig")).getByRole("button", { name: "Edit" })).toBe(document.activeElement);
  await checked();
  expect(card("Helsig")).toContain("can't find in TMDB");
  expect(isOpen("Helsig")).toBe(false);
});

// Covers REQ-EDIT-8
test("clicking outside the card saves what I typed and closes the form", async () => {
  given({ title: "Heat" });
  given({ title: "Dune" });
  await openTab();
  await typeInField("Heat", "Notes", "Loud");
  await clickOutside();
  await expectClosed("Heat");
  expect(card("Heat")).toContain("Loud");
  // Without typing anything too, and when what I click is on another card.
  await click("Heat", "Edit");
  await click("Dune", "Edit");
  await expectClosed("Heat");
  expect(isOpen("Dune")).toBe(true);
});

// Covers REQ-EDIT-8
test("the form stays open while I go from field to field, and click in the card", async () => {
  given({ title: "Heat" });
  await openTab();
  await edit("Heat", "Year", "1995");
  await user.click(within(row("Heat")).getByLabelText("Genre"));
  await user.paste("Crime");
  await user.click(within(row("Heat")).getByRole("heading"));
  await user.selectOptions(within(row("Heat")).getByLabelText("Type"), "Video");
  await expectStillOpen("Heat");
  await click("Heat", "Close");
  expect(isOpen("Heat")).toBe(false);
});

// Covers REQ-EDIT-8
test("in Notes, Enter starts a new line", async () => {
  given({ title: "Heat" });
  await openTab();
  const notes = await typeInField("Heat", "Notes", "Loud");
  await user.keyboard("{Enter}Long");
  expect(notes.value).toBe("Loud\nLong");
  await expectStillOpen("Heat");
});

// Covers REQ-EDIT-8, REQ-EDIT-4
test.each(["Enter", "a click outside"])("the form stays open if the title is empty (%s)", async (way) => {
  given({ title: "Heat" });
  await openTab();
  const finish = () => (way === "Enter" ? user.keyboard("{Enter}") : clickOutside());
  await typeInField("Heat", "Title", "");
  await finish();
  await expectMessage("A title is needed.");
  await expectStillOpen("Heat");
  // Closing the message isn't a click outside the card. The next click there closes the form.
  await clickInMessage("Close message");
  await expectStillOpen("Heat");
  await clickOutside();
  await expectClosed("Heat");
});

// Covers REQ-EDIT-8, CON-10
test("a year in the future: the form closes after Yes, and stays open after No", async () => {
  given({ title: "Dune" });
  await openTab();
  await typeInField("Dune", "Year", "2028");
  await user.keyboard("{Enter}");
  await expectQuestion(/This year is in the future/);
  await answer("No");
  await expectStillOpen("Dune");
  await typeInField("Dune", "Year", "2029");
  await clickOutside();
  await expectQuestion(/This year is in the future/);
  await answer("Yes");
  await expectClosed("Dune");
  expect(card("Dune")).toContain("2029 (added by me)");
});

// Covers REQ-EDIT-8
test("if it couldn't be saved, the form stays open with what I typed", async () => {
  given({ title: "Heat" });
  await openTab();
  const notes = await typeInField("Heat", "Notes", "Loud");
  await app.stop();
  await user.click(within(row("Heat")).getByLabelText("Genre"));
  await settled();
  await user.keyboard("{Enter}");
  await clickOutside();
  await expectStillOpen("Heat");
  expect(notes.value).toBe("Loud");
  await app.start();
});

// Covers REQ-EDIT-8, REQ-TITLE-12
test("after changing a movie's title, the matches still come, and picking one works", async () => {
  await givenMatched(HEAT);
  tmdb.entries.push(CASINO, CASINO_ROYALE);
  await openTab();
  await typeInField("Heat", "Title", "Casino");
  await user.keyboard("{Enter}");
  await expectMatches("Casino (1995)");
  await pick("Casino (1995)");
  await expectClosed("Casino");
});

// Covers REQ-EDIT-8
test("Enter that only finishes a word in another alphabet doesn't close the form", async () => {
  given({ title: "Heat" });
  await openTab();
  const title = await typeInField("Heat", "Title", "火");
  fireEvent.keyDown(title, { key: "Enter", isComposing: true });
  await expectStillOpen("Heat");
});

// Covers REQ-EDIT-8
test("Enter closes the form in a field where I choose from a list too", async () => {
  given({ title: "Piranesi" });
  await openTab();
  await click("Piranesi", "Edit");
  await user.selectOptions(within(row("Piranesi")).getByLabelText("Type"), "Book");
  await expectStillOpen("Piranesi");
  within(row("Piranesi")).getByLabelText("Type").focus();
  await user.keyboard("{Enter}");
  await expectClosed("Piranesi");
  expect(card("Piranesi")).toContain("Book");
});

// Covers REQ-EDIT-8, REQ-EDIT-4
test("the form stays open if the title is refused before I let go of the mouse button", async () => {
  given({ title: "Heat" });
  await openTab();
  await typeInField("Heat", "Title", "");
  const outside = document.querySelector("h1")!;
  await user.pointer({ keys: "[MouseLeft>]", target: outside });
  await expectMessage("A title is needed.");
  await user.pointer({ keys: "[/MouseLeft]", target: outside });
  await expectStillOpen("Heat");
});

// Covers REQ-EDIT-8
test("when a form above closes, what I clicked stays where it was on the screen", async () => {
  given({ title: "Heat" });
  given({ title: "Dune" });
  await openTab();
  await click("Heat", "Edit");
  const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
  const button = within(row("Dune")).getByRole("button", { name: "Edit" });
  // jsdom doesn't lay out the page, so pretend the form is 600 pixels high.
  button.getBoundingClientRect = () => new DOMRect(0, isOpen("Heat") ? 700 : 100, 50, 20);
  await user.click(button);
  await expectClosed("Heat");
  expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -600, behavior: "instant" });
  scrollBy.mockRestore();
});
