// What the browser screen and the background program say to each other.

export const TYPES = ["Movie", "Book", "Video", "Podcast", "Other"] as const;
export type Type = (typeof TYPES)[number];

export type ListName = "To watch / read" | "Done";

export type WouldRecommend = "" | "Yes" | "No";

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
  toWatchRead: Item[];
  done: Item[];
}

/** The questions a change can need a Yes for, before it's made. */
export type ConfirmableQuestion = "duplicate" | "future year";

/** What happened to a change. Every outcome carries the latest lists. */
export type Outcome =
  | {
      result: "saved";
      itemId: number;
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
  | { result: "refused"; messages: string[]; lists: Lists };

/** Where to move an item on To watch / read: straight to the top or bottom, or next to another item. */
export type Place = "top" | "bottom" | { side: "above" | "below"; of: number };
