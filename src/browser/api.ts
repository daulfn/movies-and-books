import { cutToLimit } from "../shared/rules.ts";
import type {
  ConfirmableQuestion, Direction, DoneExtras, EditableField, Lists, NewItem, Outcome,
} from "../shared/types.ts";

/** A change that wasn't saved, with a message that says why. */
export class NotSaved extends Error {}

/** Browsers only finish a request after the tab closes if it's smaller than 64 KB. */
const MOST_BYTES_AFTER_CLOSING = 60_000;

export type Api = ReturnType<typeof createApi>;

/** How the browser screen talks to the background program. */
export function createApi(baseUrl = "", send: typeof fetch = (...args) => fetch(...args)) {
  let last: Promise<unknown> = Promise.resolve();

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const json = body === undefined ? undefined : JSON.stringify(body);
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
    if (response.status === 507) throw new NotSaved("Couldn’t save: the disk is full.");
    if (response.status === 404) throw new NotSaved("Couldn’t save: this item isn’t on the list any more.");
    throw new NotSaved("Couldn’t save: something went wrong.");
  }

  /** One request at a time, in the order I made the changes. */
  function inOrder<T>(method: string, path: string, body?: unknown): Promise<T> {
    const result = last.then(() => request<T>(method, path, body));
    last = result.catch(() => undefined);
    return result;
  }

  return {
    lists: () => inOrder<Lists>("GET", "lists"),
    add: (item: NewItem, confirmed: ConfirmableQuestion[]) =>
      inOrder<Outcome>("POST", "items", { item, confirmed }),
    edit: (id: number, field: EditableField, value: string, confirmed: ConfirmableQuestion[]) =>
      inOrder<Outcome>("PATCH", `items/${id}`, { field, value, confirmed }),
    markDone: (id: number, extras: DoneExtras) => inOrder<Outcome>("POST", `items/${id}/done`, extras),
    moveBack: (id: number, confirmed: ConfirmableQuestion[]) =>
      inOrder<Outcome>("POST", `items/${id}/move-back`, { confirmed }),
    move: (id: number, direction: Direction) => inOrder<Outcome>("POST", `items/${id}/move`, { direction }),
    delete: (id: number) => inOrder<Outcome>("DELETE", `items/${id}`),

    /**
     * Saves what I was typing when the tab closes. It goes out at once, because
     * nothing in this tab runs afterwards. If it would need a question, the
     * background program doesn't make the change.
     */
    editWhileClosing(id: number, field: EditableField, value: string) {
      const cut = cutToLimit(field, field === "title" ? value.trim() : value);
      request("PATCH", `items/${id}`, { field, value: cut, confirmed: [] }).catch(() => undefined);
    },
  };
}
