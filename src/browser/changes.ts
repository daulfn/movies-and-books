import type {
  ConfirmableQuestion, DoneExtras, EditableField, Item, Lists, NewItem, Outcome, Place,
} from "../shared/types.ts";
import { FUTURE_YEAR_QUESTION, withMoved } from "../shared/rules.ts";
import { type Api, NotSaved } from "./api.ts";
import type { Question } from "./QuestionDialog.tsx";

interface Screen {
  api: Api;
  /** Shows a question and waits for the answer. */
  ask(question: Pick<Question, "kind" | "text" | "title">): Promise<string | null>;
  say(about: string, messages: string[]): void;
  show(lists: Lists): void;
  /** Changes what's on screen before it's saved. */
  showMeanwhile(update: (current: Lists) => Lists): void;
}

/** "not made": the old value stands. "failed": it couldn't be saved, so what I typed stays on screen. */
export type Result = "saved" | "not made" | "failed";

export type Changes = ReturnType<typeof createChanges>;

/** Every change I can make in the browser, with the questions and messages that go with it. */
export function createChanges({ api, ask, say, show, showMeanwhile }: Screen) {
  const askYesNo = async (text: string) => (await ask({ kind: "yes or no", text })) === "Yes";

  async function change(about: string, make: () => Promise<Result>): Promise<Result> {
    say(about, []);
    try {
      return await make();
    } catch (error) {
      if (!(error instanceof NotSaved)) throw error;
      say(about, [error.message]);
      return "failed";
    }
  }

  /** Sends a change, asking first whatever the background program needs a Yes for. */
  async function send(
    request: (confirmed: ConfirmableQuestion[]) => Promise<Outcome>,
    confirmed: ConfirmableQuestion[] = [],
  ): Promise<Exclude<Outcome, { result: "question" }> | null> {
    const outcome = await request(confirmed);
    if (outcome.result !== "question") return outcome;
    if (!(await askYesNo(outcome.question))) return null;
    return send(request, [...confirmed, outcome.about]);
  }

  async function askWhoRecommended(id: number, title: string) {
    const recommender = await ask({ kind: "recommender", text: "Who recommended this?", title });
    if (recommender === null) return;
    const outcome = await api.edit(id, "recommender", recommender, []);
    show(outcome.lists);
    if (outcome.result !== "question" && outcome.messages.length > 0) {
      say(`${id} recommender`, outcome.messages);
    }
  }

  return {
    askFutureYear: () => askYesNo(FUTURE_YEAR_QUESTION),

    /** `onAdded` runs once the item is on my list for good, before "Who recommended this?". */
    add: (item: NewItem, confirmed: ConfirmableQuestion[], onAdded: () => void) =>
      change("add", async () => {
        const outcome = await send((answers) => api.add(item, answers), confirmed);
        if (!outcome) return "not made";
        say("add", outcome.messages);
        if (outcome.result === "refused") return "not made";
        if (outcome.duplicateQuestion && !(await askYesNo(outcome.duplicateQuestion))) {
          show((await api.delete(outcome.itemId)).lists);
          say("add", []);
          return "not made";
        }
        show(outcome.lists);
        onAdded();
        if (outcome.askWhoRecommended) await askWhoRecommended(outcome.itemId, item.title.trim());
        return "saved";
      }),

    edit: (item: Item, field: EditableField, value: string) =>
      change(`${item.id} ${field}`, async () => {
        const outcome = await send((answers) => api.edit(item.id, field, value, answers));
        if (!outcome) return "not made";
        show(outcome.lists);
        say(`${item.id} ${field}`, outcome.messages);
        return outcome.result === "saved" ? "saved" : "not made";
      }),

    editWhileClosing: api.editWhileClosing,

    markDone: (item: Item, extras: DoneExtras) =>
      change(`${item.id}`, async () => {
        const outcome = await api.markDone(item.id, extras);
        show(outcome.lists);
        if (outcome.result !== "saved") return "not made";
        say(`${item.id}`, outcome.messages);
        if (outcome.askWhoRecommended) await askWhoRecommended(item.id, item.title);
        return "saved";
      }),

    moveBack: (item: Item) =>
      change(`${item.id}`, async () => {
        const outcome = await send((answers) => api.moveBack(item.id, answers));
        if (!outcome) return "not made";
        show(outcome.lists);
        return "saved";
      }),

    /** Shows the new order at once, so a dropped item doesn't jump back while it's being saved. */
    move: (item: Item, place: Place) =>
      change(`${item.id}`, async () => {
        let before: Item[] = [];
        showMeanwhile((current) => {
          before = current.toWatchRead;
          return { ...current, toWatchRead: withMoved(current.toWatchRead, item.id, place) };
        });
        try {
          show((await api.move(item.id, place)).lists);
        } catch (error) {
          showMeanwhile((current) => ({ ...current, toWatchRead: before }));
          throw error;
        }
        return "saved";
      }),

    delete: (item: Item) =>
      change(`${item.id}`, async () => {
        show((await api.delete(item.id)).lists);
        return "saved";
      }),
  };
}
