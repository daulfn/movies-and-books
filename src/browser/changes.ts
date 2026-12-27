import type {
  ConfirmableQuestion, EditableField, Item, Lists, NewItem, Outcome, Place,
} from "../shared/types.ts";
import { FUTURE_YEAR_QUESTION, withMoved } from "../shared/rules.ts";
import { type Api, NotSaved } from "./api.ts";
import type { MatchesQuestion, Picked } from "./MatchesDialog.tsx";
import type { MessageOptions } from "./messages.ts";
import type { AnswerTo, Question, SimpleQuestion } from "./QuestionDialog.tsx";

/** Shows a question and waits for the answer. */
export type Ask = <Q extends Question>(question: Omit<Q, "answer">) => Promise<AnswerTo<Q>>;

interface Screen {
  api: Api;
  ask: Ask;
  say(about: string, texts: string[], options?: MessageOptions): void;
  show(lists: Lists): void;
  /** Changes what's on screen before it's saved. */
  showMeanwhile(update: (current: Lists) => Lists): void;
  /** Scrolls to an item, if it's on my list. */
  goTo(id: number): void;
}

/** "not made": the old value stands. "failed": it couldn't be saved, so what I typed stays on screen. */
export type Result = "saved" | "not made" | "failed" | "changed elsewhere";

export type Changes = ReturnType<typeof createChanges>;

/** What the message about my latest change, or its undo, is about. My next change replaces it. */
const LATEST = "latest change";
/** What the message about the latest title check is about. The next one replaces it. */
const TITLE_CHECK = "title check";
const NOTHING_MORE = "Nothing more to undo: only your last 100 changes are kept.";

export const placeVersion = (item: Item) => item.versions.place ?? 0;
export const fieldVersion = (item: Item, field: EditableField | "tmdb") => item.versions[field] ?? 0;

/** Every change I can make in the browser, with the questions and messages that go with it. */
export function createChanges({ api, ask, say, show, showMeanwhile, goTo }: Screen) {
  const askYesNo = async (text: string) => (await ask<SimpleQuestion>({ kind: "yes or no", text })) === "Yes";

  async function change(about: string, make: () => Promise<Result>): Promise<Result> {
    say(about, []);
    say(LATEST, []);
    return attempt(about, make);
  }

  /** If it can't be saved, says why. */
  async function attempt(about: string, make: () => Promise<Result>): Promise<Result> {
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
  ): Promise<Exclude<Outcome, { result: "question" | "year question" }> | null> {
    const outcome = await request(confirmed);
    if (outcome.result === "year question") throw new Error("Only picking a match asks this.");
    if (outcome.result !== "question") return outcome;
    if (!(await askYesNo(outcome.question))) return null;
    return send(request, [...confirmed, outcome.about]);
  }

  /** Another year can mean another movie, so I may have to pick one, or say I'm sure (REQ-TITLE-19). */
  async function changeYear(item: Item, value: string, version: number) {
    const confirmed: ConfirmableQuestion[] = [];
    let match: Picked | undefined;
    for (;;) {
      const outcome = await api.changeYear(item.id, value, version, confirmed, match);
      if (outcome.result === "matches") {
        const { matches, isGuess } = outcome;
        const picked = await ask<MatchesQuestion>({ kind: "matches", title: item.title, matches, isGuess });
        if (picked === "closed") return null;
        match = picked;
      } else if (outcome.result === "question") {
        if (!(await askYesNo(outcome.question))) return null;
        confirmed.push(outcome.about);
      } else if (outcome.result === "year question") {
        throw new Error("Only picking a match asks this.");
      } else {
        return outcome;
      }
    }
  }

  function changedElsewhere(about: string, title: string): Result {
    say(about, [`${title} was changed elsewhere. Here's the latest.`]);
    return "changed elsewhere";
  }

  /** After a No to the duplicate question: the item was never added. */
  async function dontAdd(id: number, lists: Lists, changeNumber: number | null) {
    const added = find(lists, id);
    if (added) show((await api.dontAdd(id, placeVersion(added), changeNumber)).lists);
    say("add", []);
    say(TITLE_CHECK, []);
  }

  // --- The title check (REQ-TITLE) ---

  /** What's still to ask after a title check, and the latest lists. */
  interface Checked {
    lists: Lists;
    duplicateQuestion?: string | null;
    /** I said No to the duplicate question, so the match wasn't saved. */
    isRefused?: boolean;
    yearQuestion?: string | null;
  }

  /** Checks a movie's title, and lets me pick a match. `partOf`: the change that needs this check. */
  async function checkTitle(id: number, isFresh: boolean, partOf?: number): Promise<Checked> {
    say(TITLE_CHECK, []);
    const outcome = await api.check(id, isFresh, partOf);
    const sure = outcome.result === "matches" ? outcome.sure : null;
    const item = find(outcome.lists, id);
    // Its label is "pick a match" for a moment, which I don't need to see.
    if (!sure || !item) show(outcome.lists);
    if (outcome.result === "none" || outcome.result === "unreachable") {
      say(TITLE_CHECK, [outcome.message]);
      return outcome;
    }
    if (outcome.result !== "matches") return outcome;
    // Gone meanwhile, e.g. deleted in another tab: nothing to ask.
    if (!item) return { lists: outcome.lists };
    if (sure) return savePicked(item, sure, outcome.lists, partOf, true);
    const { matches, isGuess } = outcome;
    const picked = await ask<MatchesQuestion>({ kind: "matches", title: item.title, matches, isGuess });
    // Closed without picking: while adding, the duplicate question still comes (REQ-TITLE-3).
    return picked === "closed" ? outcome : savePicked(item, picked, outcome.lists, partOf);
  }

  /** `isSure`: the app picked it, not me. */
  async function savePicked(
    item: Item, picked: Picked, lists: Lists, partOf?: number, isSure = false,
  ): Promise<Checked> {
    const confirmed: ConfirmableQuestion[] = [];
    let replaceYear: boolean | undefined;
    for (;;) {
      const answers = { confirmed, replaceYear, isSure };
      const outcome = await api.pick(item.id, picked, fieldVersion(item, "tmdb"), answers, partOf);
      if (outcome.result === "year question") {
        replaceYear = await askYesNo(outcome.question);
      } else if (outcome.result === "question") {
        if (!(await askAboutChange(outcome.question, partOf))) return { lists, isRefused: true };
        confirmed.push(outcome.about);
      } else {
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") changedElsewhere(TITLE_CHECK, item.title);
        if (outcome.result === "refused") say(TITLE_CHECK, outcome.messages);
        return outcome;
      }
    }
  }

  /**
   * Asks about a change that's already saved, because its title had to be
   * checked first. If I close the tab instead of answering, it's taken back (REQ-EDIT-3).
   */
  async function askAboutChange(question: string, changeNumber?: number): Promise<boolean> {
    const onClose = () => {
      if (changeNumber !== undefined) api.takeBackWhileClosing(changeNumber);
    };
    window.addEventListener("pagehide", onClose);
    try {
      return await askYesNo(question);
    } finally {
      window.removeEventListener("pagehide", onClose);
    }
  }

  /** The questions come in this order: the match, its year, a duplicate (REQ-ADD-2). False: after a No, it isn't added. */
  async function finishAdding(id: number, changeNumber: number): Promise<boolean> {
    const checked = await checkTitle(id, false, changeNumber);
    const { yearQuestion, duplicateQuestion } = checked;
    let { lists } = checked;
    if (yearQuestion && (await askYesNo(yearQuestion))) {
      const outcome = await api.answerAsPartOf(id, "year", "", fieldVersion(find(lists, id)!, "year"), changeNumber);
      ({ lists } = outcome);
      show(lists);
    }
    if (!duplicateQuestion || (await askYesNo(duplicateQuestion))) return true;
    await dontAdd(id, lists, changeNumber);
    return false;
  }

  async function finishEditing(id: number, changeNumber: number) {
    const { isRefused, duplicateQuestion } = await checkTitle(id, false, changeNumber);
    if (isRefused || (duplicateQuestion && !(await askAboutChange(duplicateQuestion, changeNumber)))) {
      const outcome = await api.takeBack(changeNumber);
      show(outcome.lists);
      say(TITLE_CHECK, outcome.result === "blocked" ? [outcome.message] : []);
    }
  }

  /** The change itself is saved. What comes after it doesn't hold up anything else I do. */
  function inBackground(finish: () => Promise<void>) {
    void attempt(TITLE_CHECK, async () => {
      await finish();
      return "saved";
    });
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
        if (outcome.moved !== null) goTo(outcome.moved);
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

    /**
     * `onAdded` runs once the item is on my list, before any questions about a
     * movie. `onAnswered` runs after those, with false if I didn't want it after all.
     */
    add: (
      item: NewItem, confirmed: ConfirmableQuestion[], onAdded: (id: number) => void, onAnswered: (isAdded: boolean) => void,
    ) =>
      change("add", async () => {
        const outcome = await send((answers) => api.add(item, answers), confirmed);
        if (!outcome || outcome.result === "changed elsewhere") return "not made";
        say("add", outcome.messages);
        if (outcome.result === "refused") return "not made";
        if (outcome.duplicateQuestion) {
          if (!(await askYesNo(outcome.duplicateQuestion))) {
            await dontAdd(outcome.itemId, outcome.lists, null);
            return "not made";
          }
          api.keep(outcome.change);
        }
        show(outcome.lists);
        onAdded(outcome.itemId);
        if (outcome.checkTitle) {
          const { itemId, change: changeNumber } = outcome;
          inBackground(async () => onAnswered(await finishAdding(itemId, changeNumber!)));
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
        const outcome = field === "year"
          ? await changeYear(item, value, version)
          : await send((answers) => api.edit(item.id, field, value, version, answers));
        if (!outcome) return "not made";
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") {
          return saysItself ? "changed elsewhere" : changedElsewhere(about, item.title);
        }
        say(about, outcome.messages);
        if (outcome.result !== "saved") return "not made";
        latest = fieldVersion(find(outcome.lists, item.id)!, field);
        if (outcome.checkTitle) inBackground(() => finishEditing(item.id, outcome.change!));
        return "saved";
      });
      return { result, version: latest };
    },

    /** From "pick a match", or a No to "Right year?": searches TMDB again, so the matches are up to date (REQ-TITLE-7). */
    pickMatch: (item: Item) =>
      change(TITLE_CHECK, async () => {
        const { duplicateQuestion } = await checkTitle(item.id, true);
        if (duplicateQuestion) throw new Error("Only adding or changing a title asks this.");
        return "saved";
      }),

    lookUp: (item: Item, country?: string) =>
      change(`${item.id} where to watch`, async () => {
        const outcome = await api.lookUp(item.id, country);
        show(outcome.lists);
        if (outcome.message === null) return "saved";
        say(`${item.id} where to watch`, [outcome.message]);
        return "failed";
      }),

    editWhileClosing: api.editWhileClosing,

    markDone: (item: Item) =>
      change(`${item.id}`, async () => {
        const outcome = await api.markDone(item.id, placeVersion(item));
        show(outcome.lists);
        if (outcome.result === "changed elsewhere") return changedElsewhere(`${item.id}`, item.title);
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
