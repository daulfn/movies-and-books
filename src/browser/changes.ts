import type {
  ConfirmableQuestion, DoneExtras, EditableField, Item, Lists, NewItem, Outcome, Place,
} from "../shared/types.ts";
import { FUTURE_YEAR_QUESTION, withMoved } from "../shared/rules.ts";
import { type Api, NotSaved } from "./api.ts";
import type { MessageOptions } from "./messages.ts";
import type { Question } from "./QuestionDialog.tsx";

interface Screen {
  api: Api;
  /** Shows a question and waits for the answer. */
  ask(question: Pick<Question, "kind" | "text" | "title">): Promise<string | null>;
  say(about: string, texts: string[], options?: MessageOptions): void;
  show(lists: Lists): void;
  /** Changes what's on screen before it's saved. */
  showMeanwhile(update: (current: Lists) => Lists): void;
}

/** "not made": the old value stands. "failed": it couldn't be saved, so what I typed stays on screen. */
export type Result = "saved" | "not made" | "failed" | "changed elsewhere";

export type Changes = ReturnType<typeof createChanges>;

/** What the message about my latest change, or its undo, is about. My next change replaces it. */
const LATEST = "latest change";
const NOTHING_MORE = "Nothing more to undo: only your last 100 changes are kept.";

export const placeVersion = (item: Item) => item.versions.place ?? 0;
export const fieldVersion = (item: Item, field: EditableField) => item.versions[field] ?? 0;

/** Every change I can make in the browser, with the questions and messages that go with it. */
export function createChanges({ api, ask, say, show, showMeanwhile }: Screen) {
  const askYesNo = async (text: string) => (await ask({ kind: "yes or no", text })) === "Yes";

  async function change(about: string, make: () => Promise<Result>): Promise<Result> {
    say(about, []);
    say(LATEST, []);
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

  function changedElsewhere(about: string, title: string): Result {
    say(about, [`${title} was changed elsewhere. Here's the latest.`]);
    return "changed elsewhere";
  }

  async function askWhoRecommended(id: number, title: string, partOf: number, lists: Lists) {
    const recommender = await ask({ kind: "recommender", text: "Who recommended this?", title });
    if (recommender === null) return;
    const item = find(lists, id);
    const outcome = await api.answerWhoRecommended(id, recommender, item ? fieldVersion(item, "recommender") : 0, partOf);
    show(outcome.lists);
    if (outcome.result === "changed elsewhere") changedElsewhere(`${id}`, title);
    else if (outcome.result !== "question") say(`${id} recommender`, outcome.messages);
  }

  async function undoOrRedo(isRedo: boolean, only?: number): Promise<void> {
    await change("undo", async () => {
      const outcome = await api.undo(isRedo, only);
      if (!outcome || outcome.result === "nothing") {
        if (outcome) show(outcome.lists);
        if (!isRedo && api.history.get().isCut) say(LATEST, [NOTHING_MORE], { seconds: 10 });
        return "not made";
      }
      show(outcome.lists);
      if (outcome.result === "undone") {
        say(LATEST, [outcome.message], { seconds: 10 });
        return "saved";
      }
      const { instead } = outcome;
      say(LATEST, [outcome.message], {
        button: instead ? { label: instead.label, press: () => void undoOrRedo(isRedo, instead.change) } : undefined,
      });
      return "not made";
    });
  }

  return {
    askFutureYear: () => askYesNo(FUTURE_YEAR_QUESTION),

    undo: () => undoOrRedo(false),
    redo: () => undoOrRedo(true),

    /** `onAdded` runs once the item is on my list for good, before "Who recommended this?". */
    add: (item: NewItem, confirmed: ConfirmableQuestion[], onAdded: () => void) =>
      change("add", async () => {
        const outcome = await send((answers) => api.add(item, answers), confirmed);
        if (!outcome || outcome.result === "changed elsewhere") return "not made";
        say("add", outcome.messages);
        if (outcome.result === "refused") return "not made";
        if (outcome.duplicateQuestion) {
          if (!(await askYesNo(outcome.duplicateQuestion))) {
            const added = find(outcome.lists, outcome.itemId)!;
            show((await api.dontAdd(outcome.itemId, placeVersion(added))).lists);
            say("add", []);
            return "not made";
          }
          api.keep(outcome.change);
        }
        show(outcome.lists);
        onAdded();
        if (outcome.askWhoRecommended) {
          await askWhoRecommended(outcome.itemId, item.title.trim(), outcome.change!, outcome.lists);
        }
        return "saved";
      }),

    /**
     * `version` is the field's version when I started the edit. If it's changed
     * elsewhere since, a text field shows that itself, so it passes `saysItself`.
     */
    edit: async (item: Item, field: EditableField, value: string, version: number, saysItself = false) => {
      const about = `${item.id} ${field}`;
      let latest = version;
      const result = await change(about, async () => {
        const outcome = await send((answers) => api.edit(item.id, field, value, version, answers));
        if (!outcome) return "not made";
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") {
          return saysItself ? "changed elsewhere" : changedElsewhere(about, item.title);
        }
        say(about, outcome.messages);
        if (outcome.result !== "saved") return "not made";
        latest = fieldVersion(find(outcome.lists, item.id)!, field);
        return "saved";
      });
      return { result, version: latest };
    },

    editWhileClosing: api.editWhileClosing,

    markDone: (item: Item, extras: DoneExtras) =>
      change(`${item.id}`, async () => {
        const outcome = await api.markDone(item.id, extras, placeVersion(item));
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") return changedElsewhere(`${item.id}`, item.title);
        if (outcome.result !== "saved") return "not made";
        say(`${item.id}`, outcome.messages);
        if (outcome.askWhoRecommended) await askWhoRecommended(item.id, item.title, outcome.change!, outcome.lists);
        return "saved";
      }),

    moveBack: (item: Item) =>
      change(`${item.id}`, async () => {
        const outcome = await send((answers) => api.moveBack(item.id, placeVersion(item), answers));
        if (!outcome) return "not made";
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") return changedElsewhere(`${item.id}`, item.title);
        return "saved";
      }),

    /** Shows the new order at once, so a dropped item doesn't jump back while it's being saved. */
    move: (item: Item, place: Place, target?: Item) =>
      change(`${item.id}`, async () => {
        let before: Item[] = [];
        showMeanwhile((current) => {
          before = current.toWatchRead;
          return { ...current, toWatchRead: withMoved(current.toWatchRead, item.id, place) };
        });
        try {
          const outcome = await api.move(item.id, place, placeVersion(item));
          show(outcome.lists);
          if (outcome.result === "changed elsewhere") {
            const changed = target && outcome.itemId === target.id ? target : item;
            return changedElsewhere(`${item.id}`, changed.title);
          }
        } catch (error) {
          showMeanwhile((current) => ({ ...current, toWatchRead: before }));
          throw error;
        }
        return "saved";
      }),

    delete: (item: Item) =>
      change(`${item.id}`, async () => {
        const outcome = await api.delete(item.id, placeVersion(item));
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") return changedElsewhere(`${item.id}`, item.title);
        say(LATEST, [`Deleted ${item.title} ·`], {
          seconds: 10, button: { label: "Undo", press: () => void undoOrRedo(false) },
        });
        return "saved";
      }),
  };
}

function find({ toWatchRead, done }: Lists, id: number): Item | undefined {
  return toWatchRead.find((item) => item.id === id) ?? done.find((item) => item.id === id);
}
