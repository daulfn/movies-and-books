import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { flushSync } from "react-dom";
import type { Result } from "./changes.ts";

/** Questions and messages show on top of the page, so clicking in one isn't clicking outside the card. */
const ON_TOP = ".backdrop, .messages";

/**
 * Closes a form on a card when I'm finished: I pressed Enter or OK in it, or clicked
 * outside the card (REQ-EDIT-8, REQ-DONE-3). It waits until what I typed is saved. If it
 * isn't, the form stays open.
 */
export function useFinishing(form: RefObject<HTMLElement | null>, close: (isInForm: boolean) => void) {
  /** For each field: the edit that's being saved, or that couldn't be, so its text is only on screen. */
  const unfinished = useRef(new Map<string, Promise<Result>>());
  /** The edits made since I pressed Enter, OK or the mouse button. Null when I'm not finishing. */
  const finishing = useRef<Promise<Result>[] | null>(null);

  function track(field: string, edit: Promise<Result>) {
    unfinished.current.set(field, edit);
    finishing.current?.push(edit);
    void edit.then((result) => {
      if (result !== "failed" && unfinished.current.get(field) === edit) unfinished.current.delete(field);
    });
  }

  /** `clicked`: what I clicked outside the card, if I didn't finish in the form. */
  async function closeIfSaved(clicked: Element | null) {
    const edits = [...(finishing.current ?? []), ...unfinished.current.values()];
    finishing.current = null;
    const results = await Promise.all(edits);
    if (!results.every((result) => result === "saved")) return;
    if (clicked) keepInPlace(clicked, () => close(false));
    else close(true);
  }

  /** `leave` makes the field save what I typed. */
  function finish(leave: () => void) {
    finishing.current = [];
    leave();
    void closeIfSaved(null);
  }

  const onPress = useEffectEvent(({ target }: Event) => {
    const card = form.current?.closest("li");
    const isOutside = target instanceof Element && !card?.contains(target) && !target.closest(ON_TOP);
    finishing.current = isOutside ? [] : null;
  });
  // Not already when I press the button: the page would move, and I'd click on something else.
  const onClick = useEffectEvent(({ target }: Event) => {
    if (finishing.current && target instanceof Element) void closeIfSaved(target);
  });
  useEffect(() => {
    const press = (event: Event) => onPress(event);
    const click = (event: Event) => onClick(event);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("click", click, true);
    };
  }, []);

  return { track, finish };
}

/** When a form above it closes, what I clicked would move up, maybe off the screen. So scroll along with it. */
function keepInPlace(clicked: Element, close: () => void) {
  const before = clicked.getBoundingClientRect().top;
  flushSync(close);
  const moved = clicked.isConnected ? clicked.getBoundingClientRect().top - before : 0;
  if (moved !== 0) window.scrollBy({ top: moved, behavior: "instant" });
}
