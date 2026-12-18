import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type EditableField, type Item, TYPES } from "../shared/types.ts";
import type { Changes } from "./changes.ts";

interface Props {
  item: Item;
  isDone: boolean;
  changes: Changes;
}

/** Every field I fill in. Each saves by itself when I leave it. */
export function EditPanel({ item, isDone, changes }: Props) {
  const shared = { item, changes };
  return (
    <div className="panel">
      <TextField {...shared} field="title" label="Title" wide />
      <ChoiceField {...shared} field="type" label="Type" choices={TYPES} />
      <TextField {...shared} field="recommender" label="Recommended by" />
      <TextField {...shared} field="year" label="Year" />
      <TextField {...shared} field="genre" label="Genre" />
      <TextField {...shared} field="link" label="Link" wide />
      <TextField {...shared} field="notes" label="Notes" wide multiline />
      {isDone && (
        <>
          <TextField {...shared} field="dateWatchedRead" label="Date watched / read" />
          <TextField {...shared} field="rating" label="Rating" />
          <ChoiceField {...shared} field="wouldRecommend" label="Would recommend" choices={["", "Yes", "No"]} />
        </>
      )}
      <p className="wide added">
        Date added: {new Date(item.dateAdded).toLocaleDateString("en-GB", { dateStyle: "long" })}
      </p>
    </div>
  );
}

interface FieldProps {
  item: Item;
  field: EditableField;
  label: string;
  changes: Changes;
}

function TextField({ item, field, label, changes, wide, multiline }: FieldProps & { wide?: boolean; multiline?: boolean }) {
  const saved = String(item[field] ?? "");
  /** What I'm typing, until it's saved. Null when the field shows the saved text. */
  const [typed, setTyped] = useState<string | null>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  const saveWhileClosing = useEffectEvent(() => {
    if (typed !== null && typed !== saved) changes.editWhileClosing(item.id, field, typed);
  });
  useEffect(() => {
    const onClose = () => saveWhileClosing();
    window.addEventListener("pagehide", onClose);
    return () => window.removeEventListener("pagehide", onClose);
  }, []);

  async function leave() {
    if (typed === null) return;
    if (typed !== saved) {
      const result = await changes.edit(item, field, typed);
      if (result === "failed") return;
      // After a No to a year in the future, the cursor goes back so I can correct it.
      if (result === "not made" && field === "year") setTimeout(() => input.current?.focus());
    }
    // Keep anything I've typed since.
    setTyped((current) => (current === typed ? null : current));
  }

  const common = {
    ref: input,
    value: typed ?? saved,
    onChange: (event: { target: { value: string } }) => setTyped(event.target.value),
    onBlur: () => void leave(),
  };
  return (
    <label className={wide ? "wide" : undefined}>
      {label}
      {multiline ? (
        <textarea rows={4} {...common} />
      ) : (
        <input
          autoComplete="off"
          {...common}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
          }}
        />
      )}
    </label>
  );
}

function ChoiceField({ item, field, label, changes, choices }: FieldProps & { choices: readonly string[] }) {
  return (
    <label>
      {label}
      <select value={String(item[field])} onChange={(event) => void changes.edit(item, field, event.target.value)}>
        {choices.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
      </select>
    </label>
  );
}
