import { cutToLimit } from "../shared/rules.ts";
import type {
  CheckOutcome, ConfirmableQuestion, EditableField, Lists, LookUpOutcome, MatchId, NewItem, Outcome, Place,
  UndoOutcome, Updates, YearOutcome,
} from "../shared/types.ts";
import { createHistory } from "./history.ts";

/** A change that wasn't saved, with a message that says why. */
export class NotSaved extends Error {}

/** Browsers only finish a request after the tab closes if it's smaller than 64 KB. */
const MOST_BYTES_AFTER_CLOSING = 60_000;

export type Api = ReturnType<typeof createApi>;

interface Options {
  baseUrl?: string;
  send?: typeof fetch;
  /** Opens the app again in this tab, after a backup was restored. */
  reopen?: () => void;
}

/** How one browser tab talks to the background program. */
export function createApi({
  baseUrl = "", send = (...args) => fetch(...args), reopen = () => location.reload(),
}: Options = {}) {
  /** Tells this tab's changes from other tabs' changes. */
  const tab = crypto.randomUUID();
  const history = createHistory();
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  let list = "";

  async function request<T>(method: string, path: string, body?: object): Promise<T> {
    const json = body === undefined ? undefined : JSON.stringify({ ...body, tab, list });
    let response: Response;
    try {
      response = await send(`${baseUrl}/api/${path}`, {
        method,
        body: json,
        headers: json === undefined ? {} : { "Content-Type": "application/json" },
        keepalive: json !== undefined && new TextEncoder().encode(json).length < MOST_BYTES_AFTER_CLOSING,
      });
    } catch {
      throw new NotSaved("Couldn’t save: the app isn’t running.");
    }
    if (response.ok) return (await response.json()) as T;
    if (response.status === 409) {
      reopen();
      throw new NotSaved("Couldn’t save: a backup was restored.");
    }
    if (response.status === 507) throw new NotSaved("Couldn’t save: the disk is full.");
    throw new NotSaved("Couldn’t save: something went wrong.");
  }

  /** One request at a time, in the order I made the changes. */
  function inOrder<T>(make: () => Promise<T>): Promise<T> {
    waiting++;
    const result = last.then(make).finally(() => waiting--);
    last = result.catch(() => undefined);
    return result;
  }

  /** Sends a change and, if it's made, remembers it for Undo. */
  const change = (method: string, path: string, body: object) =>
    inOrder(async () => {
      const outcome = await request<Outcome>(method, path, body);
      // An add that's a duplicate only counts after a Yes: see `keep`.
      if (outcome.result === "saved" && !outcome.duplicateQuestion) keep(outcome.change);
      return outcome;
    });

  function keep(changeNumber: number | null) {
    if (changeNumber !== null) history.add(changeNumber);
  }

  return {
    history,

    open: () =>
      inOrder(async () => {
        const lists = await request<Lists>("GET", "lists");
        list = lists.listId;
        return lists;
      }),

    /** What changed since `seen`, or null if my own changes are still being saved: those bring the latest too. */
    async updates(seen: Lists): Promise<Updates | null> {
      if (waiting > 0) return null;
      return inOrder(async () => {
        const query = new URLSearchParams({ list: seen.listId, revision: String(seen.revision) });
        const updates = await request<Updates>("GET", `updates?${query}`);
        if (updates.lists && updates.lists.listId !== list) {
          reopen();
          return null;
        }
        return waiting > 1 ? { ...updates, lists: null } : updates;
      });
    },

    add: (item: NewItem, confirmed: ConfirmableQuestion[]) => change("POST", "items", { item, confirmed }),
    keep,
    /** Takes back an add after a No to the duplicate question. It was never on my list, so there's nothing to undo. */
    dontAdd: (id: number, version: number, changeNumber: number | null) =>
      inOrder(async () => {
        const outcome = await request<Outcome>("DELETE", `items/${id}`, { version });
        if (changeNumber !== null) history.forget(changeNumber);
        return outcome;
      }),

    edit: (id: number, field: EditableField, value: string, version: number, confirmed: ConfirmableQuestion[]) =>
      change("PATCH", `items/${id}`, { field, value, version, confirmed }),
    /** The answer is part of adding the item, so they're undone together. */
    answerAsPartOf: (id: number, field: EditableField, value: string, version: number, partOf: number) =>
      inOrder(() => request<Outcome>("PATCH", `items/${id}`, { field, value, version, confirmed: [], partOf })),
    /** Takes back an edit after a No to the duplicate question, as if it was never made. */
    takeBack: (changeNumber: number) =>
      inOrder(async () => {
        const outcome = await request<UndoOutcome>("POST", "undo", { changes: [changeNumber], isRedo: false });
        history.forget(changeNumber);
        return outcome;
      }),
    takeBackWhileClosing(changeNumber: number) {
      request("POST", "undo", { changes: [changeNumber], isRedo: false }).catch(() => undefined);
    },

    // What needs TMDB can take a while, so my other changes don't wait for it.

    /** `match`: what I picked when asked, or null for none of them. It goes after the changes I made before it. */
    async changeYear(
      id: number, value: string, version: number, confirmed: ConfirmableQuestion[], match?: MatchId | null,
    ): Promise<YearOutcome> {
      await last;
      const picked = match && { kind: match.kind, id: match.id };
      const outcome = await request<YearOutcome>("PATCH", `items/${id}`, { field: "year", value, version, confirmed, match: picked });
      if (outcome.result === "saved") keep(outcome.change);
      return outcome;
    },

    /** `partOf`: the number of the change that needs this check. `isFresh`: ask TMDB even if it was just asked. */
    check: (id: number, isFresh: boolean, partOf?: number) =>
      request<CheckOutcome>("POST", `items/${id}/check`, { isFresh, partOf }),
    /** Picks a match, or none of them (null). `isSure`: the app picked it, not me. As part of another change, it's undone together with it. */
    async pick(
      id: number, match: MatchId | null, version: number,
      answers: { confirmed: ConfirmableQuestion[]; replaceYear?: boolean; isSure: boolean }, partOf?: number,
    ): Promise<Outcome> {
      const picked = match && { kind: match.kind, id: match.id };
      const outcome = await request<Outcome>("POST", `items/${id}/match`, { match: picked, version, ...answers, partOf });
      if (outcome.result === "saved" && partOf === undefined) keep(outcome.change);
      return outcome;
    },
    /** Looks up where to watch: in one country, or again in every country shown. */
    lookUp: (id: number, country?: string) => request<LookUpOutcome>("POST", `items/${id}/look-up`, { country }),

    markDone: (id: number, version: number) => change("POST", `items/${id}/done`, { version }),
    moveBack: (id: number, version: number, confirmed: ConfirmableQuestion[]) =>
      change("POST", `items/${id}/move-back`, { version, confirmed }),
    move: (id: number, place: Place, version: number) => change("POST", `items/${id}/move`, { place, version }),
    delete: (id: number, version: number) => change("DELETE", `items/${id}`, { version }),

    /** Undoes this tab's newest change, or the one given. It waits for changes that are still being saved. */
    undo: (isRedo: boolean, only?: number) =>
      inOrder(async (): Promise<UndoOutcome | null> => {
        const { undoable, redoable } = history.get();
        const changes = only === undefined ? (isRedo ? redoable : undoable).toReversed() : [only];
        if (changes.length === 0) return null;
        const outcome = await request<UndoOutcome>("POST", "undo", { changes, isRedo });
        if (outcome.result === "undone") history.undone(changes[0]!, outcome.change, isRedo);
        return outcome;
      }),

    /**
     * Saves what I was typing when the tab closes. It goes out at once, because
     * nothing in this tab runs afterwards. If it would need a question, the
     * background program doesn't make the change.
     */
    editWhileClosing(id: number, field: EditableField, value: string, version: number) {
      const cut = cutToLimit(field, field === "title" ? value.trim() : value);
      request("PATCH", `items/${id}`, { field, value: cut, version, confirmed: [], isClosing: true }).catch(() => undefined);
    },
  };
}
