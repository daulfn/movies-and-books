import type { CheckOutcome, Found, LookUpOutcome, MatchId, Outcome } from "../shared/types.ts";
import type { Checking, From, MyList, PickAnswers } from "./my-list.ts";
import { findMatches } from "./second-try.ts";
import { type Details, Stopped, type Tmdb, Unreachable } from "./tmdb.ts";

const KEY_WARNING = "The TMDB key is missing or doesn't work. Save it again with: npm run save-tmdb-key";
/** REQ-WATCH-6: how long details from TMDB may be kept. */
const MOST_MONTHS = 6;
/** Questions about a match I just picked don't ask TMDB for the same details again. */
const PICK_KEPT_FOR = 5 * 60_000;

type Answer = { matches: Found[]; isGuess: boolean } | "none" | "unreachable" | "too late";

/**
 * Everything that needs both my list and TMDB. What's waiting to be checked
 * isn't kept here: it's my list itself, by its labels. So if the app stops,
 * nothing is lost, and the next time I use my list it carries on.
 */
export class Checks {
  /** What's wrong with the TMDB key, or null. */
  warning: string | null = null;
  readonly #myList: MyList;
  readonly #tmdb: Tmdb;
  readonly #now: () => Date;
  readonly #underway = new Map<number, { checking: Checking; answer: Promise<Answer> }>();
  #automatic: Promise<void> | null = null;
  #lastPick: { match: MatchId; details: Details; at: number } | null = null;

  constructor(myList: MyList, tmdb: Tmdb, now: () => Date = () => new Date()) {
    this.#myList = myList;
    this.#tmdb = tmdb;
    this.#now = now;
  }

  /** The title I'm waiting for while TMDB says there are too many searches. */
  get stillChecking(): string | null {
    const [first] = this.#underway.values();
    return this.#tmdb.isBusy && first ? first.checking.title : null;
  }

  /** Starts checking a movie I just added or changed, even if the tab closes before asking for the answer. */
  start(id: number) {
    // If it can't be saved, the movie keeps its label, and asking for the answer says why.
    this.#check(id, false).catch(() => undefined);
  }

  /** `fresh`: ask TMDB even if it was just asked. `partOf`: the change that needs this check. */
  async check(id: number, fresh: boolean, from: From, partOf?: number): Promise<CheckOutcome> {
    const before = this.#myList.item(id);
    const answer = await this.#check(id, fresh);
    const lists = this.#myList.lists();
    if (answer === "too late") return { result: "too late", lists };
    if (typeof answer === "object") {
      const duplicateQuestion = this.#myList.duplicateQuestionAfterCheck(id, partOf, from, { onlyWhenAdding: true });
      return { result: "matches", ...answer, duplicateQuestion, lists };
    }
    const title = before?.title ?? "";
    // A movie marked "pick a match" isn't checked again by itself (REQ-TITLE-7).
    const isPicking = before?.tmdb.label === "pick a match";
    const message = answer === "none"
      ? `Just so you know, “${title}” isn't in TMDB. ${isPicking ? "" : "I saved it anyway. "}If you change the title, I'll check it again.`
      : `Couldn't check “${title}”: TMDB can't be reached. ${
        isPicking ? "Try again later." : "I saved it anyway, and I'll check it again the next time you use your list."}`;
    return { result: answer, message, duplicateQuestion: this.#myList.duplicateQuestionAfterCheck(id, partOf, from), lists };
  }

  async pick(id: number, match: MatchId | null, answers: PickAnswers, from: From, partOf?: number): Promise<Outcome> {
    if (!match) return this.#myList.pick(id, null, answers, from, partOf);
    try {
      const details = await this.#detailsOfPick(match);
      return this.#myList.pick(id, { match, details }, answers, from, partOf);
    } catch (error) {
      const message = this.#whyNot(error);
      return { result: "refused", messages: [`Couldn't save the match: ${message}`], lists: this.#myList.lists() };
    }
  }

  /** Looks a matched movie up again: every country that shows, or one I asked about. */
  async lookUp(id: number, country?: string): Promise<LookUpOutcome> {
    const item = this.#myList.item(id);
    let message: string | null = null;
    if (item?.tmdb.match) {
      try {
        const details = await this.#tmdb.details(item.tmdb.match);
        this.warning = null;
        this.#myList.saveDetails(id, item.tmdb.match, details, country);
      } catch (error) {
        const what = country ? "look up where to watch" : "refresh where to watch";
        message = `Couldn't ${what} ${item.title}: ${this.#whyNot(error)}`;
      }
    }
    return { message, lists: this.#myList.lists() };
  }

  /** Call whenever I use my list. It works in the background, so nothing waits for it. */
  useMyList() {
    this.#automatic ??= this.#checkAutomatically()
      .catch((error: unknown) => {
        // With a full disk, the labels stay as they are, so it's tried again next time.
        if (!(error instanceof Stopped)) console.error("Checking in TMDB:", error);
      })
      .finally(() => {
        this.#automatic = null;
      });
  }

  /** Waits for everything that's being checked. */
  async finished() {
    while (this.#automatic || this.#underway.size > 0) {
      await Promise.allSettled([this.#automatic, ...[...this.#underway.values()].map(({ answer }) => answer)]);
    }
  }

  async stop() {
    this.#tmdb.stop();
    await this.finished();
  }

  #check(id: number, fresh: boolean): Promise<Answer> {
    const checking = this.#myList.checking(id);
    if (!checking) return Promise.resolve("too late");
    const underway = this.#underway.get(id);
    if (underway?.checking.title === checking.title && underway.checking.version === checking.version) {
      return underway.answer;
    }
    const answer = this.#ask(checking, fresh).finally(() => {
      if (this.#underway.get(id)?.answer === answer) this.#underway.delete(id);
    });
    this.#underway.set(id, { checking, answer });
    return answer;
  }

  async #ask(checking: Checking, fresh: boolean, isAutomatic = false): Promise<Answer> {
    let answer: Answer;
    try {
      const search = (title: string) => this.#tmdb.search(title, fresh);
      const found = await findMatches(checking.title, search);
      answer = found.matches.length > 0 ? found : "none";
      this.warning = null;
    } catch (error) {
      this.#whyNot(error);
      answer = "unreachable";
    }
    const label = typeof answer === "object" ? "matches" : answer;
    return this.#myList.saveCheck(checking, label, isAutomatic) ? answer : "too late";
  }

  /** One movie at a time, read from my list, so a long list takes no more memory than a short one. */
  async #checkAutomatically() {
    for (let next = this.#myList.nextToCheck(0); next; next = this.#myList.nextToCheck(next.id)) {
      if (this.#underway.has(next.id)) continue;
      if ((await this.#ask(next, false, true)) === "unreachable") break;
    }
    const day = new Date(this.#now());
    day.setMonth(day.getMonth() - MOST_MONTHS);
    this.#myList.forgetChangesOlderThan(day);
    let isReachable = true;
    for (let next = this.#myList.nextOlderThan(day, 0); next; next = this.#myList.nextOlderThan(day, next.id)) {
      if (isReachable) {
        try {
          const details = await this.#tmdb.details(next.match);
          this.#myList.saveDetails(next.id, next.match, details);
          continue;
        } catch (error) {
          this.#whyNot(error);
          isReachable = false;
        }
      }
      this.#myList.saveCouldntUpdate(next.id);
    }
  }

  async #detailsOfPick(match: MatchId): Promise<Details> {
    const last = this.#lastPick;
    if (last?.match.id === match.id && last.match.kind === match.kind && performance.now() - last.at < PICK_KEPT_FOR) {
      return last.details;
    }
    const details = await this.#tmdb.details(match);
    this.warning = null;
    this.#lastPick = { match, details, at: performance.now() };
    return details;
  }

  /** For a message. Anything else that went wrong isn't about TMDB, so it's passed on. */
  #whyNot(error: unknown): string {
    if (!(error instanceof Unreachable)) throw error;
    if (error.reason === "key") this.warning = KEY_WARNING;
    return "TMDB can't be reached. Try again later.";
  }
}
