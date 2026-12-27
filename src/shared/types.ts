// What the browser screen and the background program say to each other.

export const TYPES = ["Movie", "Book", "Video", "Podcast", "Other"] as const;
export type Type = (typeof TYPES)[number];

export type ListName = "To watch / read" | "Done";

export type WouldRecommend = "" | "Yes" | "No";

/**
 * A number for each field, and for the item's place (which list it's on, and where).
 * It goes up with each change. A change based on an older number is refused (REQ-EDIT-6).
 */
export type Versions = Partial<Record<EditableField | "place" | "tmdb", number>> & {
  /** What was last changed through Claude, not in the browser. Left out when there's nothing. */
  byClaude?: (EditableField | "place" | "tmdb")[];
};

/** Why a movie's title isn't verified. */
export type Label = "not checked yet" | "pick a match" | "can't find in TMDB" | "not verified, TMDB unreachable";

export interface MatchId {
  kind: "movie" | "tv";
  id: number;
}

/** A movie or TV show that TMDB found. */
export interface Found extends MatchId {
  title: string;
  originalTitle: string;
  year: string;
  poster: string | null;
  popularity: number;
}

export interface WhereToWatch {
  /** Its code, e.g. "GB". */
  country: string;
  services: string[];
  /** Date and time, in ISO format. */
  checked: string;
}

/** What the app knows about a movie from TMDB. For other types, it's all empty. */
export interface TmdbDetails {
  /** Null when I've picked a match, and for other types. */
  label: Label | null;
  /** The match I picked. With a label, it's the one for the old title (REQ-TITLE-13). */
  match: MatchId | null;
  year: string;
  genre: string;
  /**
   * TMDB's address for the poster, e.g. "/abc.jpg", or null if it has none. Not
   * there at all: matched before posters were added, so TMDB wasn't asked yet.
   * The browser gets it only once the picture is saved on my laptop.
   */
  poster?: string | null;
  /** When year and genre were last looked up. */
  checked: string | null;
  whereToWatch: WhereToWatch[];
  /** The details are more than 6 months old, and TMDB couldn't be reached to update them. */
  couldntUpdate: boolean;
}

export interface Item {
  id: number;
  title: string;
  type: Type;
  /** Only what I or Claude gave, so it isn't always a number. TMDB's year is in `tmdb`. */
  year: string;
  /** Claude came up with `year`. I didn't give it. */
  isYearSuggested: boolean;
  /** Only what I gave. */
  genre: string;
  recommender: string;
  link: string;
  notes: string;
  dateWatchedRead: string;
  rating: number | null;
  wouldRecommend: WouldRecommend;
  /** Date and time, in ISO format. */
  dateAdded: string;
  tmdb: TmdbDetails;
  versions: Versions;
}

/** The fields I fill in. */
export const EDITABLE_FIELDS = [
  "title", "type", "year", "genre", "recommender", "link", "notes",
  "dateWatchedRead", "rating", "wouldRecommend",
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

export interface NewItem {
  title: string;
  type?: Type;
  year?: string;
  /** See Item. Left out: I gave it. */
  isYearSuggested?: boolean;
  genre?: string;
  recommender?: string;
  link?: string;
  notes?: string;
}

/** What I can say when marking an item done. Left out: today's date, and the rest stays as it was (REQ-DONE-4). */
export interface DoneExtras {
  dateWatchedRead?: string;
  /** As typed. */
  rating?: string;
  wouldRecommend?: WouldRecommend;
}

export interface Lists {
  /** Different after a backup is restored, when everything starts afresh. */
  listId: string;
  /** Goes up with each change. */
  revision: number;
  toWatchRead: Item[];
  done: Item[];
}

/** What an open tab gets when it checks for changes. */
export interface Updates {
  /** Null when nothing has changed. */
  lists: Lists | null;
  /** Why today's backup isn't in Google Drive, or null when there's nothing to warn about. */
  backupWarning: string | null;
  /** What's wrong with the TMDB key, or null. */
  tmdbWarning: string | null;
  /** The title being checked while TMDB says there are too many searches, or null. */
  stillChecking: string | null;
}

/** The questions a change can need a Yes for, before it's made. */
export type ConfirmableQuestion = "duplicate" | "future year" | "year not in TMDB";

/** What happened to a change. Every outcome carries the latest lists. */
export type Outcome =
  | {
      result: "saved";
      itemId: number;
      /** The change's number, for undoing it. Null if nothing needed changing. */
      change: number | null;
      /** Warnings to show, e.g. that a text was cut. */
      messages: string[];
      /**
       * Only when adding: the new item is a duplicate. It's already saved, so
       * closing the tab counts as Yes. Answering No deletes it again.
       */
      duplicateQuestion: string | null;
      /** The title has to be checked in TMDB now. */
      checkTitle: boolean;
      /** Only when adding: TMDB's year isn't the one I typed. Mine stays unless I say Yes. */
      yearQuestion: string | null;
      lists: Lists;
    }
  /** Nothing saved yet: TMDB's year isn't the one I typed. Either answer is fine. */
  | { result: "year question"; question: string; lists: Lists }
  | { result: "question"; about: ConfirmableQuestion; question: string; lists: Lists }
  | { result: "refused"; messages: string[]; lists: Lists }
  /** Not made: this item was changed elsewhere, so the change was based on something out of date. */
  | { result: "changed elsewhere"; itemId: number; lists: Lists };

/** What happened when a movie's year was changed. "matches": nothing saved yet, because I have to pick one first (REQ-TITLE-19). */
export type YearOutcome = Outcome | { result: "matches"; matches: Found[]; isGuess: boolean; lists: Lists };

/** What the title check found. The label is already saved. */
export type CheckOutcome =
  /** `isGuess`: TMDB found nothing for what I typed, but these are spelled almost the same. */
  /** `duplicateQuestion`: while adding, asked if I close the box without picking (REQ-TITLE-3). */
  /** `sure`: the only match, with the same title, so I'm not asked to pick it (REQ-TITLE-3). */
  | {
    result: "matches"; matches: Found[]; isGuess: boolean; sure: Found | null; duplicateQuestion: string | null; lists: Lists;
  }
  | { result: "none" | "unreachable"; message: string; duplicateQuestion: string | null; lists: Lists }
  /** The item was deleted or its title changed meanwhile, so the answer doesn't matter any more. */
  | { result: "too late"; lists: Lists };

/** What happened when a matched movie was looked up again. `message`: why it couldn't be. */
export interface LookUpOutcome {
  message: string | null;
  lists: Lists;
}

/** What happened when I clicked Undo or Redo. */
export type UndoOutcome =
  /** `change` is the number of the undo itself: undoing that is a redo. */
  /** `moved`: the item it put somewhere else, if there is one. */
  | { result: "undone"; change: number; message: string; moved: number | null; lists: Lists }
  /** Changed elsewhere since. `instead` is the next change that can still be undone. */
  | { result: "blocked"; message: string; instead: { change: number; label: string } | null; lists: Lists }
  | { result: "nothing"; lists: Lists };

/** Where to move an item on To watch / read: straight to the top or bottom, or next to another item. */
export type Place = "top" | "bottom" | { side: "above" | "below"; of: number };
