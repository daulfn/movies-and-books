import type {
  CheckOutcome, ConfirmableQuestion, Found, LookUpOutcome, MatchId, Outcome, YearOutcome,
} from "../shared/types.ts";
import type { Checking, From, GivenYear, MyList, PickAnswers } from "./my-list.ts";
import type { Posters } from "./posters.ts";
import { clearlyTheOne, findMatches, isSameTitle } from "./second-try.ts";
import { type Details, Stopped, type Tmdb, Unreachable } from "./tmdb.ts";

const KEY_WARNING = "The TMDB key is missing or doesn't work. Save it again with: npm run save-tmdb-key";
/** REQ-WATCH-6: how long details from TMDB may be kept. */
const MOST_MONTHS = 6;
/** Questions about a match I just picked don't ask TMDB for the same details again. */
const PICK_KEPT_FOR = 5 * 60_000;

type Answer = { matches: Found[]; isGuess: boolean } | "none" | "unreachable" | "too late";

const notChecked = (title: string) =>
  `Couldn't check “${title}”: TMDB can't be reached. I saved it anyway, and I'll check it again the next time you use your list.`;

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
  readonly #posters: Posters;
  readonly #now: () => Date;
  readonly #underway = new Map<number, { checking: Checking; answer: Promise<Answer> }>();
  #automatic: Promise<void> | null = null;
  #gettingPosters: Promise<void> | null = null;
  /** The movies whose new year is being looked up. */
  readonly #newYears = new Set<{ title: string }>();
  #lastPick: { match: MatchId; details: Details; at: number } | null = null;

  constructor(myList: MyList, tmdb: Tmdb, posters: Posters, now: () => Date = () => new Date()) {
    this.#myList = myList;
    this.#tmdb = tmdb;
    this.#posters = posters;
    this.#now = now;
  }

  /** The title I'm waiting for while TMDB says there are too many searches. */
  get stillChecking(): string | null {
    const [first] = [...[...this.#underway.values()].map(({ checking }) => checking), ...this.#newYears];
    return this.#tmdb.isBusy && first ? first.title : null;
  }

  /** Starts checking a movie I just added or changed, even if the tab closes before asking for the answer. */
  start(id: number) {
    // If it can't be saved, the movie keeps its label, and asking for the answer says why.
    this.#check(id, false).catch(() => undefined);
  }

  /**
   * `fresh`: I asked for this check myself, so TMDB is asked even if it was just asked. `partOf`: the change that needs this check.
   * `typedYear`: a year I typed that isn't saved yet.
   */
  async check(id: number, fresh: boolean, from: From, partOf?: number, typedYear?: string): Promise<CheckOutcome> {
    const before = this.#myList.item(id);
    // It keeps its match until I pick another, whatever TMDB finds.
    const isMatched = before?.type === "Movie" && before.tmdb.match !== null && before.tmdb.label === null;
    const answer = isMatched ? await this.#search(before.title, fresh) : await this.#check(id, fresh);
    if (typeof answer === "object") {
      const pickBy = this.#myList.toPickBy(id, partOf, from, typedYear);
      const one = pickBy && await this.#sureMatch(answer.matches, pickBy);
      // Looking up other titles takes a moment, and the title can change meanwhile.
      const sure = one && this.#myList.toPickBy(id, partOf, from, typedYear)?.title === pickBy.title ? one : null;
      const duplicateQuestion = this.#myList.duplicateQuestionAfterCheck(id, partOf, from, { onlyWhenAdding: true });
      return { result: "matches", ...answer, sure, duplicateQuestion, lists: this.#myList.lists() };
    }
    const lists = this.#myList.lists();
    if (answer === "too late") return { result: "too late", lists };
    const title = before?.title ?? "";
    // A movie marked "pick a match" isn't checked again by itself (REQ-TITLE-7).
    const isPicking = isMatched || before?.tmdb.label === "pick a match";
    const notFound = isMatched
      ? `“${title}” isn't in TMDB. It keeps its match.`
      : `Just so you know, “${title}” isn't in TMDB. ${isPicking ? "" : "I saved it anyway. "}If you change the title, I'll check it again.`;
    const message = answer === "none"
      ? notFound
      : isPicking ? `Couldn't check “${title}”: TMDB can't be reached. Try again later.` : notChecked(title);
    return { result: answer, message, duplicateQuestion: this.#myList.duplicateQuestionAfterCheck(id, partOf, from), lists };
  }

  /**
   * Changes the year of an item. For a movie, another year can mean another
   * movie, so TMDB is asked first, and nothing is saved until I've answered
   * what there is to ask (REQ-TITLE-19). `picked`: the match I picked when asked.
   */
  async changeYear(
    id: number, year: GivenYear, confirmed: ConfirmableQuestion[], from: From, picked?: MatchId | null,
  ): Promise<YearOutcome> {
    const item = this.#myList.item(id);
    const save = (alsoConfirmed: ConfirmableQuestion[] = [], unmatched?: "can't find in TMDB" | "not verified, TMDB unreachable") =>
      this.#myList.edit(id, "year", year.text, [...confirmed, ...alsoConfirmed], from, undefined, {
        isYearSuggested: year.isSuggested, unmatched,
      });
    if (item?.type !== "Movie" || year.text === item.year) return save();
    const { title, tmdb: { label, match } } = item;
    const isMatched = match !== null && label === null;
    const typed = year.text.trim();
    // It's the same movie, and TMDB agrees now.
    if (isMatched && typed && typed === item.tmdb.year) return save(["future year"]);

    /** What TMDB answered only counts while it's still the same movie. */
    const isSameMovie = () => {
      const now = this.#myList.item(id);
      return now?.type === "Movie" && now.title === title && now.tmdb.match?.id === match?.id;
    };
    const changedElsewhere = (): Outcome => ({ result: "changed elsewhere", itemId: id, lists: this.#myList.lists() });
    const pick = async (one: MatchId | null, isSure: boolean) => {
      const outcome = await this.pick(id, one, { confirmed, isSure, year }, from, undefined, isSameMovie);
      return outcome ?? changedElsewhere();
    };
    if (picked !== undefined) return pick(picked, false);

    const waiting = { title };
    this.#newYears.add(waiting);
    const answer = await (typed ? this.#searchInYear(title, typed) : this.#search(title, false))
      .finally(() => this.#newYears.delete(waiting));
    const sure = typeof answer === "object" ? await this.#sureMatch(answer.matches, { title, year: typed }) : null;
    if (!isSameMovie()) return changedElsewhere();
    if (answer === "unreachable") {
      // I still have to pick one, whatever its year is.
      if (label === "pick a match") return save();
      const outcome = save([], "not verified, TMDB unreachable");
      if (outcome.result === "saved") outcome.messages.push(notChecked(title));
      return outcome;
    }
    const { matches, isGuess } = answer === "none" ? { matches: [], isGuess: false } : answer;
    if (sure) return pick(sure, true);
    if (matches.length > 0) return { result: "matches", matches, isGuess, lists: this.#myList.lists() };
    if (!isMatched || !typed) return save();
    if (!confirmed.includes("year not in TMDB")) {
      const question = `TMDB has no “${title}” from ${typed}. Are you sure?`;
      return { result: "question", about: "year not in TMDB", question, lists: this.#myList.lists() };
    }
    return save(["future year"], "can't find in TMDB");
  }

  pick(id: number, match: MatchId | null, answers: PickAnswers, from: From, partOf?: number): Promise<Outcome>;
  /** `isStill`: whether it's still wanted, after asking TMDB. If it isn't, nothing is saved. */
  pick(
    id: number, match: MatchId | null, answers: PickAnswers, from: From, partOf: number | undefined, isStill: () => boolean,
  ): Promise<Outcome | null>;
  async pick(id: number, match: MatchId | null, answers: PickAnswers, from: From, partOf?: number, isStill = () => true): Promise<Outcome | null> {
    if (!match) return this.#myList.pick(id, null, answers, from, partOf);
    try {
      const details = await this.#detailsOfPick(match);
      return isStill() ? this.#myList.pick(id, { match, details }, answers, from, partOf) : null;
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
        // Details that were just updated can have another poster.
        this.#startGettingPosters();
      });
    this.#startGettingPosters();
  }

  /** Waits for everything that's being checked. */
  async finished() {
    while (this.#automatic || this.#gettingPosters || this.#underway.size > 0) {
      await Promise.allSettled([this.#automatic, this.#gettingPosters, ...[...this.#underway.values()].map(({ answer }) => answer)]);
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

  #search(title: string, fresh: boolean) {
    return this.#find(() => findMatches(title, (part) => this.#tmdb.search(part, fresh)));
  }

  /** Only the ones with the same title, from exactly that year. */
  #searchInYear(title: string, year: string) {
    return this.#find(async () => {
      const those = (found: Found[]) => this.#withSameTitle(found.filter((one) => one.year === year), title);
      // TMDB knows no other years.
      const matches = /^[1-9]\d{3}$/.test(year) ? await those(await this.#tmdb.searchInYear(title, year)) : [];
      // Before the app says there's none, it looks at what I'd see when picking a match too.
      return { matches: matches.length > 0 ? matches : await those(await this.#tmdb.search(title)), isGuess: false };
    });
  }

  /** The match that's surely the one I mean, or null if I have to pick (REQ-TITLE-3). */
  async #sureMatch(matches: Found[], { title, year }: { title: string; year: string }): Promise<Found | null> {
    const [only] = matches;
    const isOnly = matches.length === 1 && (!year || !only!.year);
    const possible = isOnly ? matches : matches.filter((match) => year !== "" && match.year === year);
    return clearlyTheOne(await this.#withSameTitle(possible, title));
  }

  /** The ones with this title, or that TMDB says are also called that. */
  async #withSameTitle(matches: Found[], title: string): Promise<Found[]> {
    const same = matches.filter((match) => isSameTitle(match.title, title));
    // Whatever the others are also called, it would be this one.
    const one = clearlyTheOne(matches);
    if (one && same.includes(one)) return [one];
    for (const match of matches.filter((match) => !same.includes(match))) {
      try {
        if ((await this.#tmdb.otherTitles(match)).some((other) => isSameTitle(other, title))) same.push(match);
      } catch (error) {
        // Then the app doesn't know, and I can still pick it myself.
        this.#whyNot(error);
        break;
      }
    }
    return matches.filter((match) => same.includes(match));
  }

  async #find(search: () => Promise<{ matches: Found[]; isGuess: boolean }>): Promise<Exclude<Answer, "too late">> {
    try {
      const found = await search();
      this.warning = null;
      return found.matches.length > 0 ? found : "none";
    } catch (error) {
      this.#whyNot(error);
      return "unreachable";
    }
  }

  async #ask(checking: Checking, fresh: boolean, isAutomatic = false): Promise<Answer> {
    const answer = await this.#search(checking.title, fresh);
    const label = typeof answer === "object" ? "matches" : answer;
    return this.#myList.saveCheck(checking, label, isAutomatic) ? answer : "too late";
  }

  /** One movie at a time, read from my list, so a long list takes no more memory than a short one. */
  async #checkAutomatically() {
    for (let next = this.#myList.nextToCheck(0); next; next = this.#myList.nextToCheck(next.id)) {
      if (this.#underway.has(next.id)) continue;
      if ((await this.#ask(next, false, true)) === "unreachable") break;
    }
    const day = this.#oldestDay();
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

  #oldestDay(): Date {
    const day = new Date(this.#now());
    day.setMonth(day.getMonth() - MOST_MONTHS);
    return day;
  }

  /** Apart from the checks, so that a poster never waits for a long list, or the other way round. */
  #startGettingPosters() {
    this.#gettingPosters ??= this.#getPosters()
      .catch((error: unknown) => {
        // It's tried again the next time I use my list.
        if (!(error instanceof Stopped)) console.error("Getting posters from TMDB:", error);
      })
      .finally(() => {
        this.#gettingPosters = null;
      });
  }

  async #getPosters() {
    const day = this.#oldestDay();
    try {
      for (let next = this.#myList.nextWithoutPoster(0); next; next = this.#myList.nextWithoutPoster(next.id)) {
        const { poster } = await this.#tmdb.details(next.match);
        this.#myList.savePoster(next.id, next.match, poster);
      }
    } catch (error) {
      this.#whyNot(error);
    }
    const tried = new Set<string>();
    const nextPoster = () =>
      this.#myList.posters().onCards.find((one) => !tried.has(one) && !this.#posters.isSavedSince(one, day));
    try {
      for (let poster = nextPoster(); poster; poster = nextPoster()) {
        tried.add(poster);
        const picture = await this.#tmdb.picture(poster);
        if (!picture) continue;
        this.#posters.save(poster, picture, this.#now());
        this.#myList.showNewPoster();
      }
    } catch (error) {
      this.#whyNot(error);
    }
    const { onCards, forUndo } = this.#myList.posters();
    const [needed, neededForUndo] = [new Set(onCards), new Set(forUndo)];
    this.#posters.removeUnless((one) =>
      needed.has(one) || (neededForUndo.has(one) && this.#posters.isSavedSince(one, day)));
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
