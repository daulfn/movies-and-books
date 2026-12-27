import type { ClaudeActionName } from "../shared/claude-actions.ts";
import { countryName } from "../shared/countries.ts";
import { shown } from "../shared/rules.ts";
import type { CheckOutcome, ConfirmableQuestion, Found, Item, ListName, NewItem, Outcome, Place, Type } from "../shared/types.ts";
import type { Backups } from "./backups.ts";
import type { Checks } from "./checks.ts";
import { BadRequest, confirmed, country, editedField, match, newItem, number, text } from "./input.ts";
import { claudeTab, type From, isWouldRecommend, type MyList } from "./my-list.ts";

const MOST_ITEMS = 200;
const MOST_OF_A_NOTE = 200;

/** A question for me, and what Claude does with the answer. No answer is always fine. */
interface Ask {
  question: string;
  how: string;
}

/** An item as Claude sees it. What's empty is left out. */
interface SeenItem {
  id: number;
  version: string;
  list: ListName;
  /** Its place on that list, from 1. */
  place: number;
  title: string;
  type: Type;
  year?: string;
  yearFrom?: string;
  genre?: string;
  genreFrom?: string;
  /** When it isn't the same as mine (REQ-TITLE-15). */
  tmdbGenre?: string;
  label?: string;
  warning?: string;
  recommender?: string;
  link?: string;
  notes?: string;
  dateWatchedRead?: string;
  rating?: number;
  wouldRecommend?: string;
  dateAdded?: string;
}

/** What Claude gets back. What it does with each part is in shared/claude-actions.ts. */
export interface Answer {
  saved?: boolean;
  /** The change's number, for undo and redo in the same chat (REQ-CHAT-12). */
  change?: number;
  tell?: string[];
  ask?: Ask[];
  matches?: { match: string; title: string }[];
  /** TMDB found nothing for what I typed, but these are spelled almost the same. */
  areGuesses?: boolean;
  /** What to ask instead if I don't want to pick a match now. */
  ifNotPicked?: Ask[];
  item?: SeenItem;
  count?: number;
  items?: SeenItem[];
  more?: string;
  whereToWatch?: "unknown" | { country: string; services: string[] | "not found"; checked: string }[];
  credit?: string;
  backupWarning?: string;
}

type Request = Record<string, unknown>;
type Saved = Extract<Outcome, { result: "saved" }>;

/** The part of an earlier change that this one belongs to, e.g. the answer to one of its questions. */
interface Whole {
  number: number;
  id: number;
  isAdding: boolean;
  isUndone: boolean;
}

/** A backup was restored since Claude read the item. */
class Restored extends Error {}

/**
 * Everything Claude can do with my list. The rules are the same as in the
 * browser, because MyList and Checks have them. What's different is that nobody
 * says when a chat ends, so after every answer my list is already as it should
 * be if I never reply.
 */
export class ClaudeActions {
  readonly #myList: MyList;
  readonly #checks: Checks;
  readonly #backups: Backups;

  constructor(myList: MyList, checks: Checks, backups: Backups) {
    this.#myList = myList;
    this.#checks = checks;
    this.#backups = backups;
  }

  async answer(action: string, request: Request): Promise<Answer> {
    if (!Object.hasOwn(this.#actions, action)) throw new BadRequest(`unknown action: ${action}`);
    let answer: Answer;
    try {
      answer = await this.#actions[action as ClaudeActionName](request);
    } catch (error) {
      if (!(error instanceof Restored)) throw error;
      answer = notSaved("A backup was restored since you read the list, so nothing was changed. Read the list again.");
    }
    const { warning } = this.#backups;
    return withoutEmpty({ ...answer, backupWarning: warning ?? undefined });
  }

  readonly #actions: Record<ClaudeActionName, (request: Request) => Answer | Promise<Answer>> = {
    see_list: (request) => this.#seeList(request),
    see_item: ({ id }) => this.#withItem(number(id), {}),
    add_item: (request) =>
      this.#add({ ...newItem(withTextYear(request)), isYearSuggested: request.isYearFromUser !== true }),
    edit_item: (request) => this.#edit(request),
    mark_done: (request) => this.#markDone(request),
    move_back: (request) => this.#moveBack(request),
    move_item: (request) => this.#move(request),
    delete_item: (request) => {
      const id = number(request.id);
      const { change, from } = this.#newChange(request);
      return this.#finish(this.#myList.delete(id, from), id, change);
    },
    check_title: ({ id }) => this.#checkTitle(number(id)),
    pick_match: (request) => this.#pick(request),
    where_to_watch: ({ id, country }) => this.#whereToWatch(number(id), country),
    undo: ({ change }) => this.#undo(number(change), false),
    redo: ({ change }) => this.#undo(number(change), true),
  };

  // --- Reading ---

  #seeList({ list, from = 1 }: Request): Answer {
    if (list !== "To watch / read" && list !== "Done") throw new BadRequest("list: To watch / read, or Done");
    const start = Math.max(number(from), 1) - 1;
    const { toWatchRead, done, listId, revision } = this.#myList.lists();
    const all = list === "Done" ? done : toWatchRead;
    const end = start + MOST_ITEMS;
    return {
      count: all.length,
      items: all.slice(start, end).map((item, index) => {
        const { dateAdded: _dateAdded, notes, ...seen } = see(item, list, start + index + 1, versionOf(listId, revision));
        const letters = Array.from(notes ?? "");
        return withoutEmpty({
          ...seen, notes: letters.length > MOST_OF_A_NOTE ? `${letters.slice(0, MOST_OF_A_NOTE).join("")}… (cut)` : notes,
        });
      }),
      more: all.length > end ? `There are more items. Use see_list again with from: ${end + 1}.` : undefined,
    };
  }

  #find(id: number): { item: Item; seen: SeenItem } | null {
    const { toWatchRead, done, listId, revision } = this.#myList.lists();
    for (const [list, items] of [["To watch / read", toWatchRead], ["Done", done]] as const) {
      const index = items.findIndex((item) => item.id === id);
      const item = items[index];
      if (item) return { item, seen: see(item, list, index + 1, versionOf(listId, revision)) };
    }
    return null;
  }

  /** Every answer about an item brings the latest of it. */
  #withItem(id: number, answer: Answer): Answer {
    const seen = this.#find(id)?.seen;
    return seen ? { ...answer, item: seen } : { ...GONE, ...answer };
  }

  // --- Changing ---

  /** The list as Claude read it. Nothing newer in the item is replaced. */
  #seen(version: unknown): number {
    const [, revision, listId] = /^(\d+)-(\w+)$/.exec(text(version)) ?? [];
    if (revision === undefined) throw new BadRequest("version: pass it exactly as you last got it");
    if (listId !== shortId(this.#myList.state().listId)) throw new Restored();
    return Number(revision);
  }

  #newChange({ version }: Request): { change: number; from: From } {
    const change = this.#myList.newClaudeNumber();
    return { change, from: { tab: claudeTab(change), seen: this.#seen(version) } };
  }

  #whole(partOf: unknown, id: number): Whole | null {
    if (partOf === undefined) return null;
    const known = this.#myList.changeThroughClaude(number(partOf));
    return known?.itemId === id ? { number: number(partOf), ...known } : null;
  }

  /** What Claude gets back after any change that asks nothing more. */
  #finish(outcome: Outcome, id: number, change: number, ask: Ask[] = []): Answer {
    switch (outcome.result) {
      case "saved": {
        const answer = { saved: true, change: outcome.change === null ? undefined : change, tell: outcome.messages, ask };
        return this.#find(id) ? this.#withItem(id, answer) : answer;
      }
      case "refused":
        return this.#withItem(id, notSaved(...outcome.messages));
      case "changed elsewhere": {
        const changed = this.#find(outcome.itemId);
        if (!changed) return GONE;
        return this.#withItem(id, notSaved(`${changed.item.title} was changed elsewhere since you read it. Nothing was saved. Here's the latest.`));
      }
      case "question":
        return this.#withItem(id, {
          saved: false,
          ask: [{ question: outcome.question, how: confirmAgain(outcome.about) }],
        });
      case "year question":
        return this.#withItem(id, {
          saved: false,
          ask: [{
            question: outcome.question,
            how: "Use pick_match again in the same way, and add replaceYear: true for yes, or false for no.",
          }],
        });
    }
  }

  async #add(item: NewItem): Promise<Answer> {
    const change = this.#myList.newClaudeNumber();
    const from = { tab: claudeTab(change) };
    const ask: Ask[] = [];
    const year = item.year?.trim() ?? "";
    const suggested = year && item.isYearSuggested ? [suggestedYear(year)] : [];
    const notSavedYet: string[] = [];
    let outcome = this.#myList.add(item, [], from);
    if (outcome.result === "question") {
      // It's saved even if I don't answer, but without that year.
      ask.push({
        question: outcome.question,
        how: `For yes, use edit_item with field: year, value: ${item.year}, isYearFromUser: true, confirmed: ["future year"], partOf: ${change}. For no, ask which year it is.`,
      });
      notSavedYet.push(`It was added without the year ${item.year}. The year is saved only if you say yes.`);
      outcome = this.#myList.add({ ...item, year: "" }, [], from);
    }
    if (outcome.result !== "saved") return notSaved(...("messages" in outcome ? outcome.messages : []));

    const { itemId: id, messages } = outcome;
    const tell = [...messages, ...suggested, ...notSavedYet];
    const whole = this.#whole(change, id);
    if (!outcome.checkTitle) {
      ask.push(...askAboutAdding(outcome, change));
      return this.#withItem(id, { saved: true, change, tell, ask });
    }
    const checked = await this.#checks.check(id, false, from, whole?.id, item.year);
    const picked = await this.#pickSure(checked, id, from, whole?.id);
    if (picked?.result === "saved") {
      const isYearKnown = this.#myList.item(id)?.tmdb.year === year;
      if (isYearKnown && ask.length > 0) {
        // TMDB has the year I was asked about, so there's nothing to be sure of.
        this.#myList.edit(id, "year", year, ["future year"], from, whole?.id, { isYearSuggested: item.isYearSuggested });
      }
      return this.#finish(
        { ...picked, messages: isYearKnown ? [...messages, ...suggested] : tell }, id, change,
        [...(isYearKnown ? [] : ask), ...askAboutAdding(picked, change)],
      );
    }
    const { matches, duplicateQuestion = null } = "duplicateQuestion" in checked ? { matches: undefined, ...checked } : {};
    const others = askAboutAdding({ duplicateQuestion, yearQuestion: null }, change);
    if (matches) {
      ask.push(askWhich(change));
      return this.#withItem(id, { saved: true, change, tell, ask, ...seeMatches(checked), ifNotPicked: others });
    }
    return this.#withItem(id, { saved: true, change, tell: [...tell, ...this.#why(checked)], ask: [...ask, ...others] });
  }

  async #edit(request: Request): Promise<Answer> {
    const id = number(request.id);
    const [field, value] = editedField(request);
    const answers = confirmed(request);
    const whole = this.#whole(request.partOf, id);
    if (whole?.isUndone) return this.#withItem(id, notSaved("The change this belongs to was undone."));
    if (whole && field !== "year") throw new BadRequest("partOf: only for an answer to a question");
    const { change, from } = whole
      ? { change: whole.number, from: { tab: claudeTab(whole.number), seen: this.#seen(request.version) } }
      : this.#newChange(request);

    const isYearSuggested = field === "year" && value.trim() !== "" && request.isYearFromUser !== true;
    const outcome = field === "year" && !whole
      ? await this.#checks.changeYear(id, { text: value, isSuggested: isYearSuggested }, answers, from)
      : this.#myList.edit(id, field, value, answers, from, whole?.id, { isYearSuggested });
    if (outcome.result === "matches") {
      return this.#withItem(id, {
        saved: false,
        ask: [{ question: WHICH_ONE, how: "Show all the matches with it. Then use pick_match with replaceYear: true. If the user picks none, do nothing." }],
        ...seeMatches(outcome),
      });
    }
    // Not if nothing changed, because it can still be mine then.
    if (isYearSuggested && outcome.result === "saved" && outcome.change !== null) {
      outcome.messages.push(suggestedYear(value.trim()));
    }
    if (outcome.result !== "saved" || !outcome.checkTitle) return this.#finish(outcome, id, change);

    const isPartOf = this.#whole(change, id)?.id;
    const checked = await this.#checks.check(id, false, from, isPartOf);
    const picked = await this.#pickSure(checked, id, from, isPartOf, answers);
    if (picked?.result === "question") return this.#takeBack(id, change, picked.question);
    if (picked?.result === "saved") return this.#finish({ ...picked, messages: outcome.messages }, id, change);
    if (checked.result === "matches") {
      return this.#withItem(id, {
        saved: true, change, tell: outcome.messages, ask: [askWhich(change)], ...seeMatches(checked),
      });
    }
    if ("duplicateQuestion" in checked && checked.duplicateQuestion && !answers.includes("duplicate")) {
      return this.#takeBack(id, change, checked.duplicateQuestion);
    }
    return this.#withItem(id, { saved: true, change, tell: [...outcome.messages, ...this.#why(checked)] });
  }

  /** Picks the only match, if it's surely the right one. If that can't be saved, I'm asked to pick it as usual. */
  async #pickSure(
    checked: CheckOutcome, id: number, { tab }: From, partOf?: number, confirmed: ConfirmableQuestion[] = [],
  ): Promise<Outcome | null> {
    if (checked.result !== "matches" || !checked.sure) return null;
    return this.#checks.pick(id, checked.sure, { confirmed, isSure: true }, { tab }, partOf);
  }

  /** The new title had to be saved to check it. Until I say yes, it isn't changed (REQ-EDIT-3). */
  #takeBack(id: number, change: number, question: string): Answer {
    const undone = this.#myList.undoThroughClaude(change);
    if (undone.result === "blocked") return this.#withItem(id, notSaved(undone.message));
    return this.#withItem(id, { saved: false, ask: [{ question, how: confirmAgain("duplicate") }] });
  }

  #markDone(request: Request): Answer {
    const id = number(request.id);
    const { change, from } = this.#newChange(request);
    const found = this.#find(id);
    if (!found) return GONE;
    const { item, seen } = found;
    if (seen.list === "Done") return this.#withItem(id, notSaved(`${item.title} is already on Done.`));
    const { dateWatchedRead, rating, wouldRecommend } = request;
    if (wouldRecommend !== undefined && !isWouldRecommend(wouldRecommend)) throw new BadRequest("wouldRecommend: Yes or No");
    const outcome = this.#myList.markDone(id, {
      dateWatchedRead: dateWatchedRead === undefined ? undefined : text(dateWatchedRead),
      rating: rating === undefined ? undefined : String(rating),
      wouldRecommend,
    }, from);
    return this.#finish(outcome, id, change);
  }

  #moveBack(request: Request): Answer {
    const id = number(request.id);
    const { change, from } = this.#newChange(request);
    const found = this.#find(id);
    if (found?.seen.list === "To watch / read") {
      return this.#withItem(id, notSaved(`${found.item.title} is already on To watch / read.`));
    }
    return this.#finish(this.#myList.moveBack(id, confirmed(request), from), id, change);
  }

  #move(request: Request): Answer {
    const id = number(request.id);
    const { change, from } = this.#newChange(request);
    const found = this.#find(id);
    if (found?.seen.list === "Done") {
      return this.#withItem(id, notSaved(`${found.item.title} is on Done. Only items on To watch / read can be moved.`));
    }
    return this.#finish(this.#myList.move(id, placeTo(request), from), id, change);
  }

  #undo(change: number, isRedo: boolean): Answer {
    const outcome = this.#myList.undoThroughClaude(change, isRedo);
    if (outcome.result === "unknown") {
      return notSaved("There's no change with this number. Changes from an earlier chat, or made in the browser, can't be undone here.");
    }
    if (outcome.result === "already") {
      return notSaved(isRedo ? "This change isn't undone, so there's nothing to redo." : "This change is already undone.");
    }
    const answer = { saved: outcome.result === "undone", tell: [outcome.message] };
    return this.#find(outcome.itemId) ? this.#withItem(outcome.itemId, answer) : answer;
  }

  // --- With TMDB ---

  async #checkTitle(id: number): Promise<Answer> {
    const found = this.#find(id);
    if (!found) return GONE;
    const { title, type, tmdb } = found.item;
    if (type !== "Movie") return this.#withItem(id, { tell: ["Only movies are checked in TMDB."] });
    const isMatched = tmdb.match !== null && tmdb.label === null;
    const checked = await this.#checks.check(id, true, {});
    if (checked.result === "matches") {
      return this.#withItem(id, { ask: [askWhich()], ...seeMatches(checked) });
    }
    if (checked.result === "too late") return this.#withItem(id, notSaved("It was changed elsewhere meanwhile. Here's the latest."));
    const why = checked.result === "none" ? `“${title}” isn't in TMDB.` : `Couldn't check “${title}”: TMDB can't be reached. Try again later.`;
    return this.#withItem(id, { tell: [isMatched ? `${why} It keeps its match.` : why, ...this.#keyWarning(checked.result === "unreachable")] });
  }

  async #pick(request: Request): Promise<Answer> {
    const id = number(request.id);
    const picked = matchNamed(request.match);
    const answers = {
      confirmed: confirmed(request),
      replaceYear: typeof request.replaceYear === "boolean" ? request.replaceYear : undefined,
    };
    const found = this.#find(id);
    if (!found) return GONE;
    const { item: { title, type, tmdb } } = found;
    if (type !== "Movie") return this.#withItem(id, notSaved("Only movies have a match in TMDB."));

    let whole = this.#whole(request.partOf, id);
    if (!whole && !picked && tmdb.match && !tmdb.label) return this.#withItem(id, notSaved(`${title} keeps its match.`));
    let { change, from } = this.#newChange(request);
    if (whole) {
      change = whole.number;
      from = { ...from, tab: claudeTab(change) };
      if (whole.isUndone) {
        // It was taken back while I was asked about a duplicate, and I said yes.
        if (!answers.confirmed.includes("duplicate")) return this.#withItem(id, notSaved("The change this belongs to was undone."));
        const redone = this.#myList.undoThroughClaude(change, true);
        if (redone.result !== "undone") return this.#withItem(id, notSaved("message" in redone ? redone.message : ""));
        from = { tab: from.tab };
        whole = this.#whole(change, id);
      }
    }
    const outcome = await this.#checks.pick(id, picked, answers, from, whole?.id);
    if (outcome.result === "question" && whole) return this.#takeBack(id, change, outcome.question);
    if (outcome.result === "refused") return this.#withItem(id, notSaved(...outcome.messages, ...this.#keyWarning(true)));
    const isAdding = outcome.result === "saved" && whole?.isAdding;
    return this.#finish(outcome, id, change, isAdding ? askAboutAdding(outcome, change) : []);
  }

  async #whereToWatch(id: number, asked: unknown): Promise<Answer> {
    const found = this.#find(id);
    if (!found) return GONE;
    const { item } = found;
    if (item.type !== "Movie") return this.#withItem(id, { tell: ["Where to watch is only for movies."] });
    if (!item.tmdb.match) {
      return this.#withItem(id, { whereToWatch: "unknown", tell: [`${item.title} has no match in TMDB, so where to watch is unknown.`] });
    }
    const code = asked === undefined ? undefined : countryAsked(asked);
    const { message } = await this.#checks.lookUp(id, code);
    const { tmdb } = this.#myList.item(id) ?? item;
    return this.#withItem(id, {
      tell: message === null ? [] : [message, ...this.#keyWarning(true)],
      whereToWatch: tmdb.whereToWatch
        .filter((one) => code === undefined || one.country === code)
        .map(({ country, services, checked }) => ({
          country: countryName(country),
          services: services.length > 0 ? services : "not found",
          checked: new Date(checked).toLocaleDateString("en-GB", { dateStyle: "long" }),
        })),
      credit: "Where to watch comes from JustWatch",
    });
  }

  #why(checked: CheckOutcome): string[] {
    return "message" in checked ? [checked.message, ...this.#keyWarning(checked.result === "unreachable")] : [];
  }

  /** Only when it stopped something I asked for. */
  #keyWarning(isStopped: boolean): string[] {
    return isStopped && this.#checks.warning ? [`${this.#checks.warning}.`] : [];
  }
}

const notSaved = (...tell: string[]): Answer => ({ saved: false, tell });

const GONE = notSaved("This item isn't on the list any more. Nothing was saved. Read the list again.");

const suggestedYear = (year: string) => `Claude suggested the year ${year}.`;

const confirmAgain = (about: ConfirmableQuestion) =>
  `It isn't changed yet. For yes, do the same again with the latest version, and add confirmed: ["${about}"]. For no, do nothing.`;

/** While adding, it's already saved, so only some answers change anything. */
function askAboutAdding({ yearQuestion, duplicateQuestion }: Pick<Saved, "yearQuestion" | "duplicateQuestion">, change: number): Ask[] {
  const ask: Ask[] = [];
  if (yearQuestion) {
    ask.push({
      question: yearQuestion,
      how: `For yes, use edit_item with field: year, value: "" (empty), partOf: ${change}. For no, do nothing.`,
    });
  }
  if (duplicateQuestion) {
    ask.push({
      question: duplicateQuestion,
      how: `For yes, do nothing. For no, use undo with change: ${change}, say it wasn't added, and ask nothing more.`,
    });
  }
  return ask;
}

const WHICH_ONE = "Which one do you mean?";

const askWhich = (change?: number): Ask => ({
  question: WHICH_ONE,
  how: `Show all the matches with it. Then use pick_match${change === undefined ? "" : ` with partOf: ${change}`}.`,
});

function seeMatches(checked: { matches: Found[]; isGuess: boolean } | CheckOutcome): Pick<Answer, "matches" | "areGuesses"> {
  if (!("matches" in checked)) return {};
  return {
    matches: checked.matches.map(({ kind, id, title, year }) => {
      const about = [year, kind === "tv" ? "TV show" : ""].filter(Boolean).join(", ");
      return { match: `${kind}/${id}`, title: about ? `${title} (${about})` : title };
    }),
    areGuesses: checked.isGuess || undefined,
  };
}

function see(item: Item, list: ListName, place: number, version: string): SeenItem {
  const { id, title, type, recommender, link, notes, dateAdded, tmdb } = item;
  const [year, genre] = [shown(item, "year"), shown(item, "genre")];
  const isMovie = type === "Movie";
  const isDone = list === "Done";
  let warning = "";
  if (tmdb.couldntUpdate) warning = "These details are more than 6 months old. TMDB couldn't be reached to update them.";
  if (tmdb.match && tmdb.label === "pick a match") {
    warning = "These details may be for the old title. Pick a match to update them.";
  }
  return withoutEmpty({
    id, version, list, place, title, type,
    year: year.text, yearFrom: isMovie && year.text ? year.from : "",
    genre: genre.text, genreFrom: isMovie && genre.text ? genre.from : "",
    tmdbGenre: item.genre && item.genre !== tmdb.genre ? tmdb.genre : "",
    label: tmdb.label ?? "", warning, recommender, link, notes,
    // They aren't shown on To watch / read (REQ-DONE-4).
    dateWatchedRead: isDone ? item.dateWatchedRead : "",
    rating: isDone && item.rating !== null ? item.rating : undefined,
    wouldRecommend: isDone ? item.wouldRecommend : "",
    dateAdded: new Date(dateAdded).toLocaleDateString("en-GB", { dateStyle: "long" }),
  });
}

/** The fewer words Claude has to read, the better. */
function withoutEmpty<T extends object>(value: T): T {
  const isEmpty = (part: unknown) => part === undefined || part === "" || (Array.isArray(part) && part.length === 0);
  // An empty list is an answer too.
  return Object.fromEntries(Object.entries(value).filter(([name, part]) => name === "items" || !isEmpty(part))) as T;
}

const shortId = (listId: string) => listId.replaceAll(/\W/g, "").slice(0, 8);
const versionOf = (listId: string, revision: number) => `${revision}-${shortId(listId)}`;

// --- Checking what Claude sent ---

/** Claude may well send a year as a number. */
function withTextYear(request: Request): Request {
  return typeof request.year === "number" ? { ...request, year: String(request.year) } : request;
}

function placeTo({ to, otherId }: Request): Place {
  if (to === "top" || to === "bottom") return to;
  if (to === "above" || to === "below") return { side: to, of: number(otherId) };
  throw new BadRequest("to: top, bottom, above or below");
}

function matchNamed(value: unknown) {
  if (value === "none") return null;
  const [, kind, id] = /^(movie|tv)\/(\d+)$/.exec(text(value)) ?? [];
  if (!kind) throw new BadRequest("match: exactly as you got it, or none");
  return match({ kind, id: Number(id) });
}

function countryAsked(value: unknown): string {
  try {
    return country(text(value).toUpperCase());
  } catch {
    throw new BadRequest("TMDB doesn't know that country. Use its two-letter code, e.g. FR.");
  }
}
