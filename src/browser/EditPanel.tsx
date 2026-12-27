import { useEffect, useEffectEvent, useRef, useState } from "react";
import { calendarDay, longDay } from "../shared/rules.ts";
import { type EditableField, type Item, TYPES } from "../shared/types.ts";
import { type Changes, fieldVersion, type Result } from "./changes.ts";
import { useTyping } from "./Typing.tsx";
import { FIELD_WORDS, UnsavedBox } from "./UnsavedBox.tsx";
import { useFinishing } from "./useFinishing.ts";
import { LookUpAgain } from "./WhereToWatch.tsx";

interface Props {
  item: Item;
  isDone: boolean;
  changes: Changes;
  /** I'm looking up where to watch it, so I want to see the answer. */
  onLookUp(): void;
  /** I'm finished, and everything is saved. */
  onFinished(byEnter: boolean): void;
}

/** Every field I fill in. Each saves by itself when I leave it. */
export function EditPanel({ item, isDone, changes, onLookUp, onFinished }: Props) {
  const form = useRef<HTMLDivElement>(null);
  const finishing = useFinishing(form, onFinished);
  const shared = { item, changes, ...finishing };
  return (
    <div className="panel" ref={form}>
      <TextField {...shared} field="title" label="Title" wide />
      <ChoiceField {...shared} field="type" label="Type" choices={TYPES} />
      <TextField {...shared} field="recommender" label="Recommended by" />
      <TextField {...shared} field="year" label="Year" placeholder={fromTmdb(item.tmdb.year)} />
      <TextField {...shared} field="genre" label="Genre" placeholder={fromTmdb(item.tmdb.genre)} />
      <TextField {...shared} field="link" label="Link" wide />
      <TextField {...shared} field="notes" label="Notes" wide multiline />
      {isDone && <DoneFields {...shared} />}
      <LookUpAgain item={item} changes={changes} onLookUp={onLookUp} />
      <p className="wide added">
        Date added: {new Date(item.dateAdded).toLocaleDateString("en-GB", { dateStyle: "long" })}
      </p>
    </div>
  );
}

export const isDoneField = (field: EditableField) => ["dateWatchedRead", "rating", "wouldRecommend"].includes(field);

/** The optional fields that only a done item has. */
export function DoneFields(shared: Omit<FieldProps, "field" | "label">) {
  return (
    <>
      <TextField {...shared} field="dateWatchedRead" label="Date watched / read" isDate />
      <TextField {...shared} field="rating" label="Rating" placeholder="1 to 5" />
      <ChoiceField {...shared} field="wouldRecommend" label="Would recommend" choices={["", "Yes", "No"]} />
    </>
  );
}

/** Shows in an empty field: TMDB's value counts until I type my own. */
const fromTmdb = (value: string) => (value ? `${value} (from TMDB)` : undefined);

interface FieldProps {
  item: Item;
  field: EditableField;
  label: string;
  changes: Changes;
  track(field: string, edit: Promise<Result>): void;
  finishByEnter(leave: () => void): void;
}

const WONT_BE_SAVED = "won't be saved. Copy it now if you want to keep it.";

interface TextFieldProps extends FieldProps {
  wide?: boolean;
  multiline?: boolean;
  /** Shows a calendar. */
  isDate?: boolean;
  placeholder?: string;
}

function TextField({
  item, field, label, changes, track, finishByEnter, wide, multiline, isDate, placeholder,
}: TextFieldProps) {
  const savedText = String(item[field] ?? "");
  const saved = isDate ? calendarDay(savedText) : savedText;
  const latestVersion = fieldVersion(item, field);
  const { isDeleted, start, stop, unsaved, keepUnsaved } = useTyping();
  /**
   * What I'm typing, until it's saved, and the version of the saved text it
   * replaces. Null when the field shows the saved text.
   */
  const [typed, setTyped] = useState<{ text: string; version: number } | null>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  /** The edit that's being saved, and the field's version after it. */
  const saving = useRef<Promise<number> | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isGone = isDeleted(item);
  // While my own edit is being saved, a new version is most likely mine.
  const isChangedElsewhere = typed !== null && !isSaving && (isGone || typed.version !== latestVersion);

  const saveWhileClosing = useEffectEvent(() => {
    if (typed !== null && typed.text !== saved) changes.editWhileClosing(item.id, field, typed.text, typed.version);
  });
  const stopTyping = useEffectEvent(() => stop(item, field));
  useEffect(() => {
    const onClose = () => saveWhileClosing();
    window.addEventListener("pagehide", onClose);
    return () => {
      window.removeEventListener("pagehide", onClose);
      stopTyping();
    };
  }, []);

  function type(text: string) {
    start(item, field);
    setTyped((current) => ({ text, version: current?.version ?? latestVersion }));
  }

  async function leave(): Promise<Result> {
    if (isDate && input.current?.validity.badInput) {
      // Only part of a date, e.g. no year, so the saved one stays.
      input.current.value = saved;
      setTyped(null);
      stop(item, field);
      return "saved";
    }
    if (typed === null) return "saved";
    const { text } = typed;
    let outcome: Result = "saved";
    let version = typed.version;
    if (text !== saved || isGone) {
      const before = saving.current;
      const edit = (async () => {
        const based = (await before) ?? typed.version;
        return changes.edit(item, field, text, based, true);
      })();
      const versionAfter = edit.then((after) => after.version);
      saving.current = versionAfter;
      setIsSaving(true);
      const { result, version: latest } = await edit;
      if (saving.current === versionAfter) {
        saving.current = null;
        setIsSaving(false);
      }
      if (result === "failed") return result;
      if (result === "changed elsewhere") keepUnsaved(item, field, isDate ? longDay(text) : text);
      // After a No to a year in the future, the cursor goes back so I can correct it.
      if (result === "not made" && field === "year") setTimeout(() => input.current?.focus());
      version = latest;
      outcome = result;
    }
    // Keep anything I've typed since.
    const isFinished = input.current === null || input.current.value === text;
    setTyped((current) => (current === null || current.text === text ? null : { ...current, version }));
    if (isFinished) stop(item, field);
    return outcome;
  }

  const common = {
    ref: input,
    placeholder,
    value: typed?.text ?? saved,
    onChange: (event: { target: { value: string } }) => type(event.target.value),
    onBlur: () => track(field, leave()),
  };
  return (
    <div className={wide ? "field wide" : "field"}>
      <label>
        {label}
        {multiline ? (
          <textarea rows={4} {...common} />
        ) : (
          <input
            autoComplete="off"
            {...common}
            {...(isDate && { type: "date", max: "9999-12-31" })}
            onKeyDown={(event) => {
              const input = event.currentTarget;
              if (event.key === "Enter" && !event.nativeEvent.isComposing) finishByEnter(() => input.blur());
            }}
          />
        )}
      </label>
      {isDate && savedText && !saved && <p className="rough-date">Now: {savedText}</p>}
      {isChangedElsewhere && (
        <p role="alert" className="changed-elsewhere">
          {isGone
            ? `This item was deleted elsewhere. The text you're typing ${WONT_BE_SAVED}`
            : `${item.versions.byClaude?.includes(field)
              ? `Claude just changed this ${FIELD_WORDS[field]}.`
              : `This ${FIELD_WORDS[field]} was just changed in another tab.`} The text you're typing here ${WONT_BE_SAVED}`}
        </p>
      )}
      {unsaved
        .filter((other) => other.itemId === item.id && other.field === field)
        .map((other) => (
          <UnsavedBox key={other.key} unsaved={other} />
        ))}
    </div>
  );
}

interface ChoiceFieldProps extends FieldProps {
  choices: readonly string[];
}

function ChoiceField({ item, field, label, changes, track, finishByEnter, choices }: ChoiceFieldProps) {
  const choose = async (choice: string) =>
    (await changes.edit(item, field, choice, fieldVersion(item, field))).result;
  return (
    <label>
      {label}
      <select
        value={String(item[field])}
        onChange={(event) => track(field, choose(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === "Enter") finishByEnter(() => undefined);
        }}
      >
        {choices.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
      </select>
    </label>
  );
}
