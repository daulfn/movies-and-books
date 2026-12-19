import { within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  add, answer, answerRecommender, click, DONE, edit, expectNoQuestion, expectQuestion, expectTitles, given,
  markDone, openTab, reopenTab, row, settled, TO_WATCH_READ,
} from "./harness.tsx";

// Covers REQ-NUDGE-1, REQ-NUDGE-2
test("NUDGE-1: Asked when adding, can skip", async () => {
  await openTab();
  await add({ Title: "Past Lives" });
  await expectQuestion(/Who recommended this\?/);
  await answer("Skip");
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  expect(within(row("Past Lives")).queryByText(/Recommended by/)).toBeNull();
  await markDone("Past Lives");
  await expectQuestion(/Who recommended this\?/);
});

// Covers REQ-NUDGE-1
test("NUDGE-2: No question when I gave a recommender", async () => {
  await openTab();
  await add({ Title: "Perfect Days", "Recommended by": "Anna" });
  await expectTitles(TO_WATCH_READ, ["Perfect Days"]);
  await settled();
  expectNoQuestion();
  expect(within(row("Perfect Days")).getByText("Recommended by Anna")).toBeTruthy();
});

// Covers REQ-NUDGE-1, REQ-NUDGE-2
test("NUDGE-3: Asked again when done, then never again", async () => {
  await openTab();
  await add({ Title: "Past Lives" });
  await answer("Skip");
  await markDone("Past Lives");
  await expectQuestion(/Who recommended this\?/);
  await answer("Skip");
  await expectTitles(DONE, ["Past Lives"]);
  await click("Past Lives", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  await markDone("Past Lives");
  await expectTitles(DONE, ["Past Lives"]);
  await settled();
  expectNoQuestion();
});

// Covers REQ-NUDGE-1
test("NUDGE-4: Answering the second question", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await markDone("Past Lives");
  await answerRecommender("Anna");
  await expectTitles(DONE, ["Past Lives"]);
  await within(row("Past Lives", DONE)).findByText("Recommended by Anna");
});

// Covers REQ-NUDGE-2
test("NUDGE-5: Recommender added by editing", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await edit("Past Lives", "Recommended by", "Anna");
  await within(row("Past Lives")).findByText("Recommended by Anna");
  await markDone("Past Lives");
  await expectTitles(DONE, ["Past Lives"]);
  await settled();
  expectNoQuestion();
});

// Covers REQ-NUDGE-3
test("NUDGE-6: Asked again after I cleared the recommender", async () => {
  await openTab();
  await add({ Title: "Past Lives" });
  await answerRecommender("Anna");
  await within(row("Past Lives")).findByText("Recommended by Anna");
  await edit("Past Lives", "Recommended by", "");
  await settled();
  expect(within(row("Past Lives")).queryByText(/Recommended by Anna/)).toBeNull();
  await markDone("Past Lives");
  await expectQuestion(/Who recommended this\?/);
});

// --- Requirements without an example of their own ---

// Covers REQ-NUDGE-2
test("once asked twice, it never asks again, even if I clear the recommender", async () => {
  given({ title: "Past Lives" });
  await openTab();
  await markDone("Past Lives");
  await answerRecommender("Anna");
  await click("Past Lives", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  await edit("Past Lives", "Recommended by", "");
  await markDone("Past Lives");
  await expectTitles(DONE, ["Past Lives"]);
  await settled();
  expectNoQuestion();
});

// Covers REQ-NUDGE-2
test("no answer when adding counts as a Skip", async () => {
  await openTab();
  await add({ Title: "Past Lives" });
  await expectQuestion(/Who recommended this\?/);
  await reopenTab();
  await markDone("Past Lives");
  await expectQuestion(/Who recommended this\?/);
  await reopenTab();
  await click("Past Lives", "Move back to To watch / read", DONE);
  await expectTitles(TO_WATCH_READ, ["Past Lives"]);
  await markDone("Past Lives");
  await expectTitles(DONE, ["Past Lives"]);
  await settled();
  expectNoQuestion();
});
