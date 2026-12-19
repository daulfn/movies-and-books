import { createContext, use, useCallback, useMemo, useState } from "react";
import type { EditableField, Item, Lists } from "../shared/types.ts";

/** What I typed that wasn't saved, because the field was changed elsewhere. Shown until I close its box. */
export interface UnsavedText {
  key: number;
  itemId: number;
  title: string;
  field: EditableField;
  text: string;
}

interface TypingIn {
  item: Item;
  field: EditableField;
  isDone: boolean;
  index: number;
}

interface Typing {
  /** The item was deleted elsewhere, and is only still on screen because I'm typing in it. */
  isDeleted(item: Item): boolean;
  start(item: Item, field: EditableField): void;
  stop(item: Item, field: EditableField): void;
  unsaved: UnsavedText[];
  keepUnsaved(item: Item, field: EditableField, text: string): void;
  closeUnsaved(key: number): void;
}

export const TypingContext = createContext<Typing | null>(null);

export function useTyping(): Typing {
  return use(TypingContext)!;
}

let nextKey = 0;

/**
 * While I'm typing in an item, its card stays where it is, even if the item is
 * deleted or moved elsewhere. When I leave the field, the latest list shows.
 */
export function useTypingIn(latest: Lists | null) {
  const [typingIn, setTypingIn] = useState<TypingIn[]>([]);
  const [unsaved, setUnsaved] = useState<UnsavedText[]>([]);

  const start = useCallback(
    (item: Item, field: EditableField) => {
      if (!latest) return;
      const isDone = latest.done.some((other) => other.id === item.id);
      const index = (isDone ? latest.done : latest.toWatchRead).findIndex((other) => other.id === item.id);
      setTypingIn((current) =>
        current.some((other) => other.item.id === item.id && other.field === field)
          ? current
          : [...current, { item, field, isDone, index }],
      );
    },
    [latest],
  );

  const stop = useCallback((item: Item, field: EditableField) => {
    setTypingIn((current) => {
      const others = current.filter((other) => other.item.id !== item.id || other.field !== field);
      return others.length === current.length ? current : others;
    });
  }, []);

  const keepUnsaved = useCallback((item: Item, field: EditableField, text: string) => {
    setUnsaved((current) => [...current, { key: nextKey++, itemId: item.id, title: item.title, field, text }]);
  }, []);

  const closeUnsaved = useCallback((key: number) => {
    setUnsaved((current) => current.filter((other) => other.key !== key));
  }, []);

  const typing = useMemo<Typing>(
    () => ({
      isDeleted: ({ id }) =>
        latest !== null && ![...latest.toWatchRead, ...latest.done].some((other) => other.id === id),
      start, stop, unsaved, keepUnsaved, closeUnsaved,
    }),
    [latest, start, stop, unsaved, keepUnsaved, closeUnsaved],
  );

  return { typing, isTyping: typingIn.length > 0, shown: latest && withTypingIn(latest, typingIn) };
}

function withTypingIn(latest: Lists, typingIn: TypingIn[]): Lists {
  return typingIn.reduce((lists, { item, isDone, index }) => {
    const list = isDone ? "done" : "toWatchRead";
    const other = isDone ? "toWatchRead" : "done";
    if (lists[list].some(({ id }) => id === item.id)) return lists;
    const moved = lists[other].find(({ id }) => id === item.id);
    return {
      ...lists,
      [list]: lists[list].toSpliced(index, 0, moved ?? item),
      [other]: lists[other].filter(({ id }) => id !== item.id),
    };
  }, latest);
}
