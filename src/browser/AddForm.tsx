import { type FormEvent, type MouseEvent, type RefObject, useRef, useState } from "react";
import { isFutureYear } from "../shared/rules.ts";
import { type Type, TYPES } from "../shared/types.ts";
import type { Changes } from "./changes.ts";
import { IconButton } from "./IconButton.tsx";

const EMPTY = { title: "", type: "Movie" as Type, year: "", genre: "", recommender: "", link: "", notes: "" };

interface Props {
  isOpen: boolean;
  onClose(): void;
  /** The plus that opens this form. */
  opener: RefObject<HTMLButtonElement | null>;
  add: Changes["add"];
  askFutureYear: Changes["askFutureYear"];
}

/** Keeps the cursor where it is, so leaving the year field doesn't ask its question first. */
export const keepCursor = (event: MouseEvent) => event.preventDefault();

/** While it's closed, it keeps what I typed. */
export function AddForm({ isOpen, onClose, opener, add, askFutureYear }: Props) {
  const [fields, setFields] = useState(EMPTY);
  const [confirmedYear, setConfirmedYear] = useState<string | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const yearInput = useRef<HTMLInputElement>(null);
  const isBusy = useRef(false);

  const set = (field: keyof typeof EMPTY) => (event: { target: { value: string } }) =>
    setFields((current) => ({ ...current, [field]: event.target.value }));

  /** Asks about a year in the future. After a No, the year is cleared so I can correct it. */
  async function isYearFine(): Promise<boolean> {
    if (!isFutureYear(fields.year, new Date()) || fields.year === confirmedYear) return true;
    if (await askFutureYear()) {
      setConfirmedYear(fields.year);
      return true;
    }
    setFields((current) => ({ ...current, year: "" }));
    // The form can't take the cursor until the question has gone.
    setTimeout(() => yearInput.current?.focus());
    return false;
  }

  /** One thing at a time: leaving the year field and clicking Add never ask the same question twice. */
  async function once(action: () => Promise<void>) {
    if (isBusy.current) return;
    isBusy.current = true;
    try {
      await action();
    } finally {
      isBusy.current = false;
    }
  }

  /** To the title, or to the plus once the form is closed. */
  const focus = () => {
    if (titleInput.current) titleInput.current.focus();
    // It's always on screen, and the page may be on its way to the new item.
    else opener.current?.focus({ preventScroll: true });
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    void once(async () => {
      if (fields.title.trim() && !(await isYearFine())) return;
      const onAdded = () => {
        setFields(EMPTY);
        setConfirmedYear(null);
        onClose();
      };
      // After the questions, unless I've gone on to something else meanwhile.
      const onAnswered = () => setTimeout(() => {
        if (document.activeElement === document.body) focus();
      });
      await add(fields, ["future year"], onAdded, onAnswered);
      setTimeout(focus);
    });
  }

  if (!isOpen) return null;
  return (
    <section
      aria-label="Add an item"
      className="add"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <form onSubmit={submit} noValidate autoComplete="off">
        <div className="wide add-top">
          <h2>Add new</h2>
          <IconButton icon="close" name="Close" onMouseDown={keepCursor} onClick={onClose} />
        </div>
        <label className="wide">
          Title
          <input autoFocus ref={titleInput} value={fields.title} onChange={set("title")} />
        </label>
        <label>
          Type
          <select value={fields.type} onChange={set("type")}>
            {TYPES.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          Recommended by
          <input value={fields.recommender} onChange={set("recommender")} />
        </label>
        <label>
          Year
          <input
            ref={yearInput}
            value={fields.year}
            onChange={set("year")}
            onBlur={() => void once(async () => void (await isYearFine()))}
          />
        </label>
        <label>
          Genre
          <input value={fields.genre} onChange={set("genre")} />
        </label>
        <label className="wide">
          Link
          <input value={fields.link} onChange={set("link")} />
        </label>
        <label className="wide">
          Notes
          <textarea rows={2} value={fields.notes} onChange={set("notes")} />
        </label>
        {/* The question about the year then comes from Add, which carries on after it. */}
        <button type="submit" className="main" onMouseDown={keepCursor}>
          Add
        </button>
      </form>
    </section>
  );
}
