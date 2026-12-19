// What the browser screen and the background program say to each other.

export const TYPES = ["Movie", "Book", "Video", "Podcast", "Other"] as const;
export type Type = (typeof TYPES)[number];

export type ListName = "To watch / read" | "Done";

export type WouldRecommend = "" | "Yes" | "No";

/**
 * A number for each field, and for the item's place (which list it's on, and where).
 * It goes up with each change. A change based on an older number is refused (REQ-EDIT-6).
 */
export type Versions = Partial<Record<EditableField | "place", number>>;

export interface Item {
  id: number;
  title: string;
  type: Type;
  /** Saved as typed, so it isn't always a number. */
  year: string;
  genre: string;
  recommender: string;
  link: string;
  notes: string;
  dateWatchedRead: string;
  rating: number | null;
  wouldRecommend: WouldRecommend;
  /** Date and time, in ISO format. */
  dateAdded: string;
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
  genre?: string;
  recommender?: string;
  link?: string;
  notes?: string;
}

export interface DoneExtras {
  dateWatchedRead: string;
  /** As typed. */
  rating: string;
  wouldRecommend: WouldRecommend;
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
}

/** The questions a change can need a Yes for, before it's made. */
export type ConfirmableQuestion = "duplicate" | "future year";

/** What happened to a change. Every outcome carries the latest lists. */
export type Outcome =
  | {
      result: "saved";
      itemId: number;
      /** The change's number, for undoing it. Null if nothing needed changing. */
      change: number | null;
      /** Warnings to show, e.g. that a text was cut. */
      messages: string[];
      /** Ask "Who recommended this?" now. No answer counts as a Skip. */
      askWhoRecommended: boolean;
      /**
       * Only when adding: the new item is a duplicate. It's already saved, so
       * closing the tab counts as Yes. Answering No deletes it again.
       */
      duplicateQuestion: string | null;
      lists: Lists;
    }
  | { result: "question"; about: ConfirmableQuestion; question: string; lists: Lists }
  | { result: "refused"; messages: string[]; lists: Lists }
  /** Not made: this item was changed elsewhere, so the change was based on something out of date. */
  | { result: "changed elsewhere"; itemId: number; lists: Lists };

/** What happened when I clicked Undo or Redo. */
export type UndoOutcome =
  /** `change` is the number of the undo itself: undoing that is a redo. */
  | { result: "undone"; change: number; message: string; lists: Lists }
  /** Changed elsewhere since. `instead` is the next change that can still be undone. */
  | { result: "blocked"; message: string; instead: { change: number; label: string } | null; lists: Lists }
  | { result: "nothing"; lists: Lists };

/** Where to move an item on To watch / read: straight to the top or bottom, or next to another item. */
export type Place = "top" | "bottom" | { side: "above" | "below"; of: number };
