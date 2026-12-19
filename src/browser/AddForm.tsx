import { type FormEvent, useRef, useState } from "react";
import { isFutureYear } from "../shared/rules.ts";
import { type Type, TYPES } from "../shared/types.ts";
import type { Changes } from "./changes.ts";

const EMPTY = { title: "", type: "Movie" as Type, year: "", genre: "", recommender: "", link: "", notes: "" };

export function AddForm({ changes }: { changes: Changes }) {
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
    if (await changes.askFutureYear()) {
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

  function submit(event: FormEvent) {
    event.preventDefault();
    void once(async () => {
      if (fields.title.trim() && !(await isYearFine())) return;
      const onAdded = () => {
        setFields(EMPTY);
        setConfirmedYear(null);
      };
      // After the questions, unless I've gone on to something else meanwhile.
      const onAnswered = () => setTimeout(() => {
        if (document.activeElement === document.body) titleInput.current?.focus();
      });
      await changes.add(fields, ["future year"], onAdded, onAnswered);
      setTimeout(() => titleInput.current?.focus());
    });
  }

  return (
    <section aria-label="Add an item" className="add">
      <form onSubmit={submit} noValidate autoComplete="off">
        <label className="wide">
          Title
          <input ref={titleInput} value={fields.title} onChange={set("title")} />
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
        {/* Keeps the cursor in the year field, so its question comes from Add, which then carries on. */}
        <button type="submit" className="main" onMouseDown={(event) => event.preventDefault()}>
          Add
        </button>
      </form>
    </section>
  );
}
