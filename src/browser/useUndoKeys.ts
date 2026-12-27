import { useEffect, useEffectEvent } from "react";

/**
 * Cmd+Z and Cmd+Shift+Z (Ctrl on Windows and Linux). While I'm typing in a field,
 * the browser's own undo works on the text. If I haven't typed anything in it,
 * they undo and redo my changes to the list. A calendar has no undo of its own, so
 * there they save the date first, and then undo that.
 */
export function useUndoKeys(page: EventTarget, isOn: boolean, press: (key: "undo" | "redo") => void) {
  const pressed = useEffectEvent((event: KeyboardEvent, isTyping: boolean) => {
    if (!isOn || isTyping || !isZ(event) || !(event.metaKey || event.ctrlKey) || event.altKey) return;
    event.preventDefault();
    const key = event.shiftKey ? "redo" : "undo";
    if (!isCalendar(event.target)) return press(key);
    event.target.blur();
    event.target.focus();
    // Leaving the field has to have sent the date first.
    setTimeout(() => press(key));
  });

  useEffect(() => {
    /** The field I'm typing in, and its text before I typed. */
    let typing: { field: EventTarget; before: string } | null = null;
    let before = "";

    const onFocus = ({ target }: Event) => {
      before = textIn(target) ?? "";
      typing = null;
    };
    const onInput = ({ target }: Event) => {
      if (target && typing?.field !== target && textIn(target) !== null) typing = { field: target, before };
    };
    const onKey = (event: Event) => {
      const isTyping = typing !== null && typing.field === event.target && textIn(event.target) !== typing.before;
      pressed(event as KeyboardEvent, isTyping);
    };
    page.addEventListener("focusin", onFocus);
    page.addEventListener("input", onInput);
    page.addEventListener("keydown", onKey);
    return () => {
      page.removeEventListener("focusin", onFocus);
      page.removeEventListener("input", onInput);
      page.removeEventListener("keydown", onKey);
    };
  }, [page]);
}

function textIn(target: EventTarget | null): string | null {
  if (isCalendar(target)) return null;
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target.value : null;
}

function isCalendar(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.type === "date";
}

/** Z, also on a keyboard set to another alphabet, where that key types another letter. */
function isZ({ key, code }: KeyboardEvent): boolean {
  return /^[a-z]$/i.test(key) ? key.toLowerCase() === "z" : code === "KeyZ";
}
