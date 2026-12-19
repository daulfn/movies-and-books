import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect } from "vitest";
import { createApi } from "../browser/api.ts";
import { App } from "../browser/App.tsx";
import { type RunningApp, startApp } from "../server/app.ts";
import type { ListName, NewItem } from "../shared/types.ts";

// Every test uses the real screen, the real background program and a real
// (temporary) database file. Only the clock is fake.

export const TO_WATCH_READ = "To watch / read";
export const DONE = "Done";

let folder: string;
let running: RunningApp;
let requests: Promise<unknown>[] = [];
export let user: ReturnType<typeof userEvent.setup>;
export const clock = { now: new Date() };

/** The animations played so far. jsdom can't play them, so they're only written down. */
export let animations: { title: string; from: Keyframe }[] = [];
export const motion = { reduced: false };

beforeEach(async () => {
  animations = [];
  motion.reduced = false;
  Element.prototype.animate = function (keyframes) {
    const [from] = keyframes as Keyframe[];
    animations.push({ title: this.querySelector("h3")!.textContent, from: from! });
    return { cancel() {} } as Animation;
  };
  window.matchMedia = () => ({ matches: motion.reduced }) as MediaQueryList;
  folder = mkdtempSync(join(tmpdir(), "movies-and-books-test-"));
  clock.now = new Date("2026-12-18T12:00:00Z");
  user = userEvent.setup();
  await start();
});

afterEach(async () => {
  cleanup();
  await Promise.allSettled(requests);
  requests = [];
  await running.stop();
  rmSync(folder, { recursive: true, force: true });
});

async function start() {
  running = await startApp({
    databaseFile: join(folder, "list.sqlite"),
    port: 0,
    now: () => clock.now,
  });
}

export const app = {
  get database() {
    return running.database;
  },
  async restart() {
    await running.stop();
    await start();
  },
};

// --- Given: put items on my list without going through the screen ---

/** Adds an item. With no recommender, this counts as having skipped the question once. */
export function given(item: Partial<NewItem> & { title: string }, list: ListName = TO_WATCH_READ): number {
  const outcome = running.myList.add(item);
  if (outcome.result !== "saved") throw new Error(`Couldn't add ${item.title}`);
  if (list === DONE) givenDone(outcome.itemId);
  return outcome.itemId;
}

export function givenDone(id: number, extras: { rating?: string; dateWatchedRead?: string } = {}) {
  running.myList.markDone(id, { dateWatchedRead: "", rating: "", wouldRecommend: "", ...extras });
}

// --- The browser tab ---

export async function openTab() {
  const trackedFetch: typeof fetch = (...args) => {
    const request = fetch(...args);
    requests.push(request);
    return request;
  };
  render(<App api={createApi(running.url, trackedFetch)} />);
  await screen.findByRole("region", { name: TO_WATCH_READ });
}

export async function closeTab() {
  window.dispatchEvent(new Event("pagehide"));
  cleanup();
  await Promise.allSettled(requests);
}

export async function reopenTab() {
  await closeTab();
  await openTab();
}

// --- What I see ---

export function titles(list: ListName): string[] {
  const region = screen.getByRole("region", { name: list });
  return within(region)
    .queryAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);
}

export async function expectTitles(list: ListName, expected: string[]) {
  await waitFor(() => expect(titles(list)).toEqual(expected));
}

/** The item's row. With several of the same title, the last one. */
export function row(title: string, list: ListName = TO_WATCH_READ): HTMLElement {
  const region = screen.getByRole("region", { name: list });
  const heading = within(region).getAllByRole("heading", { level: 3, name: title }).at(-1);
  return heading!.closest("li")!;
}

export function expectNoQuestion() {
  expect(screen.queryByRole("dialog")).toBeNull();
}

export async function expectQuestion(text: string | RegExp) {
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveProperty("textContent", expect.stringMatching(text));
  return dialog;
}

export async function expectMessage(text: string) {
  await waitFor(() => expect(screen.getByRole("status", { name: "Messages" }).textContent).toContain(text));
}

// --- What I do ---

export async function answer(button: "Yes" | "No" | "Skip") {
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: button }));
  await waitFor(() => expect(dialog.isConnected).toBe(false));
}

export async function answerRecommender(name: string) {
  const dialog = await expectQuestion(/Who recommended this\?/);
  await user.type(within(dialog).getByRole("textbox"), name);
  await user.click(within(dialog).getByRole("button", { name: "Answer" }));
  await waitFor(() => expect(dialog.isConnected).toBe(false));
}

export function addForm() {
  return within(screen.getByRole("region", { name: "Add an item" }));
}

/** Fills in the Add form and clicks Add. Text is pasted, so long text is quick. */
export async function add(fields: Record<string, string>) {
  for (const [label, text] of Object.entries(fields)) {
    if (label === "Type") {
      await user.selectOptions(addForm().getByLabelText(label), text);
    } else {
      await user.click(addForm().getByLabelText(label));
      await user.paste(text);
    }
  }
  await user.click(addForm().getByRole("button", { name: "Add" }));
}

export async function click(title: string, button: string, list: ListName = TO_WATCH_READ) {
  await user.click(within(row(title, list)).getByRole("button", { name: button }));
}

const ROW_HEIGHT = 100;

/** jsdom doesn't lay out the page, so pretend every row on To watch / read is 100 pixels high. */
export function pretendLayout() {
  const rows = [...screen.getByRole("region", { name: TO_WATCH_READ }).querySelectorAll("li")];
  rows.forEach((element) => {
    element.getBoundingClientRect = () => {
      const index = [...element.parentElement!.children].indexOf(element);
      return new DOMRect(0, index * ROW_HEIGHT, 500, ROW_HEIGHT);
    };
  });
  return rows;
}

async function dragBy(title: string, distance: (from: number, count: number) => number) {
  const rows = pretendLayout();
  const from = rows.indexOf(row(title) as HTMLLIElement);
  const handle = within(row(title)).getByRole("button", { name: `Drag to move ${title}` });
  const start = from * ROW_HEIGHT + ROW_HEIGHT / 2;
  const end = start + distance(from, rows.length);
  const pointer = (y: number) => ({ clientX: 10, clientY: y, isPrimary: true, button: 0, pointerId: 1 });
  const step = async (action: () => void) => {
    await act(async () => {
      action();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  await step(() => fireEvent.pointerDown(handle, pointer(start)));
  await step(() => fireEvent.pointerMove(document, pointer((start + end) / 2)));
  await step(() => fireEvent.pointerMove(document, pointer(end)));
  await step(() => fireEvent.pointerUp(document, pointer(end)));
  await clicksWorkAgain();
}

/**
 * For a split second after a drop, the drag library ignores clicks, so that
 * letting go doesn't count as one. I can't click that fast, but a test can.
 */
async function clicksWorkAgain() {
  let arrived = false;
  const arrive = () => (arrived = true);
  document.body.addEventListener("click", arrive);
  await waitFor(() => {
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(arrived).toBe(true);
  });
  document.body.removeEventListener("click", arrive);
}

/** Drags an item and drops it where another one is. */
export async function drag(title: string, onto: string) {
  const target = pretendLayout().indexOf(row(onto) as HTMLLIElement);
  await dragBy(title, (from) => (target - from) * ROW_HEIGHT);
}

/** Drags an item beyond the first or last one. */
export async function dragPast(title: string, end: "top" | "bottom") {
  await dragBy(title, (from, count) => (end === "top" ? -(from + 1) : count - from) * ROW_HEIGHT);
}

/** Marks an item done. "Watched" opens the date and rating form, and "Watched" again finishes. */
export async function markDone(
  title: string,
  extras: Record<string, string> = {},
  button = "Watched",
) {
  await click(title, button);
  const form = within(within(row(title)).getByRole("form"));
  for (const [label, text] of Object.entries(extras)) {
    const field = form.getByLabelText(label);
    if (field instanceof HTMLSelectElement) {
      await user.selectOptions(field, text);
    } else {
      await user.clear(field);
      await user.type(field, text);
    }
  }
  await user.click(form.getByRole("button", { name: button }));
}

/** Opens Edit, replaces the text of one field, and stays in the field. */
export async function typeInField(title: string, label: string, text: string, list: ListName = TO_WATCH_READ) {
  if (!within(row(title, list)).queryByLabelText(label)) await click(title, "Edit", list);
  const field = within(row(title, list)).getByLabelText<HTMLInputElement>(label);
  await user.clear(field);
  if (text) await user.paste(text);
  return field;
}

/** Edits one field and leaves it. */
export async function edit(title: string, label: string, text: string, list: ListName = TO_WATCH_READ) {
  const field = await typeInField(title, label, text, list);
  await user.tab();
  return field;
}

/** Waits until the background program has answered every request so far. */
export async function settled() {
  let seen = -1;
  while (seen !== requests.length) {
    seen = requests.length;
    await Promise.allSettled(requests);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
