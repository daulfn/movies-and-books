import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect } from "vitest";
import { createApi } from "../browser/api.ts";
import { App } from "../browser/App.tsx";
import { type RunningApp, startApp } from "../server/app.ts";
import type { Tmdb } from "../server/tmdb.ts";
import type { Answer } from "../server/claude.ts";
import type { ClaudeActionName } from "../shared/claude-actions.ts";
import type { ListName, NewItem } from "../shared/types.ts";
import { type Entry, PretendTmdb } from "./pretend-tmdb.ts";

// Every test uses the real screen, the real background program and a real
// (temporary) database file. Only the clock and TMDB are fake.

export const TO_WATCH_READ = "To watch / read";
export const DONE = "Done";

export let folder: string;
let running: RunningApp;
let requests: Promise<unknown>[] = [];
export let user: ReturnType<typeof userEvent.setup>;
export const clock = { now: new Date() };
/** Knows no titles at all, unless a test gives it some. */
export let tmdb: PretendTmdb;

/** The animations played so far. jsdom can't play them, so they're only written down. */
export let animations: { title: string; from: Keyframe }[] = [];
export const motion = { reduced: false };
/** Where the page scrolled to: a card's title, or how far down the page. jsdom can't scroll, so it's only written down. */
export let scrolls: (string | number)[] = [];

beforeEach(async () => {
  animations = [];
  motion.reduced = false;
  Element.prototype.animate = function (keyframes) {
    const [from] = keyframes as Keyframe[];
    animations.push({ title: this.querySelector("h3")!.textContent, from: from! });
    return { cancel() {} } as Animation;
  };
  scrolls = [];
  window.scrollY = 0;
  Element.prototype.scrollIntoView = function () {
    scrolls.push(this.querySelector("h3")!.textContent);
  };
  window.scrollTo = ((to: ScrollToOptions) => void scrolls.push(to.top!)) as typeof window.scrollTo;
  window.matchMedia = () => ({ matches: motion.reduced }) as MediaQueryList;
  folder = mkdtempSync(join(tmpdir(), "movies-and-books-test-"));
  mkdirSync(join(folder, "My Drive"));
  drive.folder = join(folder, "My Drive");
  clock.now = new Date("2026-12-18T12:00:00Z");
  user = userEvent.setup();
  tmdb = new PretendTmdb();
  await start();
});

afterEach(async () => {
  cleanup();
  await Promise.allSettled(requests);
  requests = [];
  await running.stop();
  rmSync(folder, { recursive: true, force: true });
});

/** A pretend Google Drive, in a temporary folder. Null means it isn't available. */
export const drive: { folder: string | null } = { folder: null };

export const places = {
  get databaseFile() {
    return join(folder, "list.sqlite");
  },
  get laptopFolder() {
    return join(folder, "Backups");
  },
  googleDrive: () => drive.folder,
};

let client: Tmdb;

async function start(port = 0) {
  client = tmdb.connect();
  running = await startApp({
    databaseFile: places.databaseFile,
    backupPlaces: places,
    port,
    tmdb: client,
    now: () => clock.now,
  });
  // A test's list doesn't have to survive a power cut. Waiting for the disk at
  // every save made one test slow down the ones that ran at the same time.
  running.database.exec("PRAGMA synchronous = OFF");
}

export const app = {
  get database() {
    return running.database;
  },
  get url() {
    return running.url;
  },
  get backups() {
    return running.backups;
  },
  /** The app's side of the conversation with TMDB. */
  get tmdb() {
    return client;
  },
  get checks() {
    return running.checks;
  },
  get myList() {
    return running.myList;
  },
  async stop() {
    await running.stop();
  },
  start,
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

/** Adds a movie that's already matched in TMDB. */
export async function givenMatched(entry: Entry, item: Partial<NewItem> = {}, list: ListName = TO_WATCH_READ) {
  const { kind = "movie", id: tmdbId, title } = entry;
  if (!tmdb.entries.includes(entry)) tmdb.entries.push(entry);
  const id = given({ title, recommender: "Anna", ...item }, list);
  const outcome = await running.checks.pick(id, { kind, id: tmdbId }, { confirmed: ["duplicate"], replaceYear: false }, {});
  if (outcome.result !== "saved") throw new Error(`Couldn't match ${title}: ${outcome.result}`);
  tmdb.asked = [];
  return id;
}

/** Adds a movie that was checked in TMDB before I opened the tab. */
export async function givenChecked(title: string, item: Partial<NewItem> = {}) {
  const id = given({ title, recommender: "Anna", ...item });
  await running.checks.check(id, false, {});
  tmdb.asked = [];
  return id;
}

// --- The browser tab ---

export interface Tab {
  root: HTMLElement;
  /** Waits until this tab has checked for changes made elsewhere. */
  catchUp(): Promise<void>;
}

let tab: Tab;

/** What's in the tab I'm looking at. */
const inTab = () => within(tab.root);

/** Everything after this happens in that tab. */
export function switchTo(other: Tab) {
  tab = other;
}

/** With `behind`, the tab doesn't check for changes made elsewhere until `catchUp`. */
export async function openTab({ behind = false } = {}): Promise<Tab> {
  const trackedFetch: typeof fetch = (...args) => {
    const request = fetch(...args);
    requests.push(request);
    return request;
  };
  // Both tabs are in one document here, so each hears only its own key presses.
  const root = document.body.appendChild(document.createElement("div"));
  let times = 0;
  // Like reloading the page: a new screen, which has forgotten everything.
  const freshApp = () => {
    const api = createApi({ baseUrl: running.url, send: trackedFetch, reopen: () => view.rerender(freshApp()) });
    return <App key={times++} api={api} page={root} checkEvery={behind ? null : undefined} />;
  };
  const view = render(freshApp(), { container: root });
  tab = {
    root,
    async catchUp() {
      await settled();
      await act(async () => {
        root.dispatchEvent(new Event("visibilitychange"));
        await settled();
      });
    },
  };
  await inTab().findByRole("region", { name: TO_WATCH_READ });
  return tab;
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

// --- Claude ---

/** One of Claude's actions, just as the connector passes it on. */
export async function claude(action: ClaudeActionName, request: object = {}): Promise<Answer> {
  const response = await fetch(`${running.url}/api/claude/${action}`, { method: "POST", body: JSON.stringify(request) });
  const answer = (await response.json()) as Answer & { error?: string };
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

/** The id and version of an item, as Claude reads them. With several of the same title, the last one. */
export async function read(title: string): Promise<{ id: number; version: string }> {
  for (const list of [TO_WATCH_READ, DONE]) {
    const item = (await claude("see_list", { list })).items!.findLast((one) => one.title === title);
    if (item) return { id: item.id, version: item.version };
  }
  throw new Error(`${title} isn't on the list`);
}

/** Claude reads the list, and then changes an item on it. */
export async function claudeChanges(action: ClaudeActionName, title: string, request: object = {}): Promise<Answer> {
  return claude(action, { ...(await read(title)), ...request });
}

/** The titles on a list, as Claude sees them. */
export async function claudeSees(list: ListName): Promise<string[]> {
  return (await claude("see_list", { list })).items!.map(({ title }) => title);
}

// --- What I see ---

export function titles(list: ListName): string[] {
  const region = inTab().getByRole("region", { name: list });
  return within(region)
    .queryAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);
}

export async function expectTitles(list: ListName, expected: string[]) {
  await waitFor(() => expect(titles(list)).toEqual(expected));
}

/** The item's row. With several of the same title, the last one. */
export function row(title: string, list: ListName = TO_WATCH_READ): HTMLElement {
  const region = inTab().getByRole("region", { name: list });
  const heading = within(region).getAllByRole("heading", { level: 3, name: title }).at(-1);
  return heading!.closest("li")!;
}

export function expectNoQuestion() {
  expect(inTab().queryByRole("dialog")).toBeNull();
}

export async function expectQuestion(text: string | RegExp) {
  const dialog = await inTab().findByRole("dialog");
  expect(dialog).toHaveProperty("textContent", expect.stringMatching(text));
  return dialog;
}

function messages() {
  return inTab().getByRole("status", { name: "Messages" });
}

export async function expectMessage(text: string) {
  await waitFor(() => expect(messages().textContent).toContain(text));
}

export function expectNoMessages() {
  expect(messages().textContent).toBe("");
}

/** The details of an item, as its card shows them. */
export function card(title: string, list: ListName = TO_WATCH_READ): string {
  return row(title, list).textContent;
}

/** The grey box with text that couldn't be saved. */
export async function expectUnsavedBox(text: string) {
  const box = await inTab().findByRole("group", { name: /^The .* you typed for/ });
  expect(box.textContent).toContain(text);
  expect(within(box).getByRole("button", { name: "Copy" })).toBeDefined();
  return within(box);
}

/** The box with TMDB's matches. */
export async function expectMatches(...names: string[]) {
  const dialog = await inTab().findByRole("dialog", { name: "Matches in TMDB" });
  const shown = within(dialog).getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent);
  expect(shown).toEqual(expect.arrayContaining(names));
  return within(dialog);
}

/** Waits until everything is checked in TMDB, and shows in this tab. */
export async function checked() {
  await settled();
  await act(() => running.checks.finished());
  await tab.catchUp();
}

/** One of the lines in an item's card about where to watch it, e.g. "United Kingdom". */
/** The box that the "Where to watch" button opens, whether it's open or not. */
export function watchBox(title: string, list: ListName = TO_WATCH_READ): HTMLElement {
  return within(row(title, list)).getByLabelText("Where to watch", { selector: "[role=group]" });
}

export function whereToWatch(title: string, country: string): string {
  return within(watchBox(title)).getByText(country, { selector: "dt" }).parentElement!.textContent;
}

// --- What I do ---

/** Picks one of TMDB's matches, e.g. "Heat (1995)", or "None of these". */
export async function pick(name: string) {
  const dialog = await inTab().findByRole("dialog", { name: "Matches in TMDB" });
  await user.click(within(dialog).getByRole("button", { name }));
  await waitFor(() => expect(dialog.isConnected).toBe(false));
}

export async function answer(button: "Yes" | "No") {
  const dialog = await inTab().findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: button }));
  await waitFor(() => expect(dialog.isConnected).toBe(false));
}

/** Clicks the Undo or Redo button at the top. */
export async function clickUndoBar(button: "Undo" | "Redo") {
  await user.click(undoBar(button));
  await settled();
}

export function undoBar(button: "Undo" | "Redo") {
  const bar = within(inTab().getByRole("group", { name: "Undo and redo" }));
  return bar.getByRole<HTMLButtonElement>("button", { name: button });
}

export async function clickInMessage(button: string) {
  await user.click(within(messages()).getByRole("button", { name: button }));
  await settled();
}

/** Presses Cmd+Z, or Cmd+Shift+Z for redo, wherever the cursor is in this tab. */
export async function pressCmdZ({ shift = false } = {}) {
  const focused = document.activeElement;
  const target = focused && tab.root.contains(focused) ? focused : tab.root;
  fireEvent.keyDown(target, { key: shift ? "Z" : "z", code: "KeyZ", metaKey: true, shiftKey: shift });
  await act(settled);
}

/** Changes a field in another tab, while the cursor stays where it is in this one. */
export async function editInOtherTab(other: Tab, title: string, label: string, text: string) {
  const here = tab;
  switchTo(other);
  if (!within(row(title)).queryByLabelText(label)) {
    fireEvent.click(within(row(title)).getByRole("button", { name: "Edit" }));
  }
  const field = within(row(title)).getByLabelText(label);
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
  await act(settled);
  switchTo(here);
}

export function addForm() {
  return within(inTab().getByRole("region", { name: "Add an item" }));
}

export const isAddFormOpen = () => inTab().queryByRole("region", { name: "Add an item" }) !== null;

/** The plus at the top. */
export const addNewButton = () => within(inTab().getByRole("banner")).getByRole("button", { name: "Add new" });

/** Opens the Add form if it's closed, fills it in and clicks Add. Text is pasted, so long text is quick. */
export async function add(fields: Record<string, string>) {
  if (!isAddFormOpen()) await user.click(addNewButton());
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
  const rows = [...inTab().getByRole("region", { name: TO_WATCH_READ }).querySelectorAll("li")];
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

/** Clicks "Mark as watched". The optional fields are then open on Done. */
export async function mark(title: string, button = "Mark as watched") {
  await click(title, button);
  return justDone(title);
}

/** The optional fields that show right after I mark an item done. */
export async function justDone(title: string) {
  await waitFor(() => expect(titles(DONE)).toContain(title));
  return within(await within(row(title, DONE)).findByRole("group", { name: /^Date, rating/ }));
}

/** Marks an item done, fills in the optional fields, and closes them. */
export async function markDone(title: string, extras: Record<string, string> = {}, button?: string) {
  const fields = await mark(title, button);
  for (const [label, text] of Object.entries(extras)) {
    const field = fields.getByLabelText(label);
    if (field instanceof HTMLSelectElement) {
      await user.selectOptions(field, text);
    } else {
      await user.clear(field);
      await user.type(field, text);
    }
  }
  await click(title, "Close", DONE);
  await settled();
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
