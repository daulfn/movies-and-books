import { useState } from "react";
import type { EditableField } from "../shared/types.ts";
import { type UnsavedText, useTyping } from "./Typing.tsx";

/** What each field is called inside a sentence. */
export const FIELD_WORDS: Record<EditableField, string> = {
  title: "title",
  type: "type",
  year: "year",
  genre: "genre",
  recommender: "recommender",
  link: "link",
  notes: "note",
  dateWatchedRead: "date",
  rating: "rating",
  wouldRecommend: "“would recommend”",
};

/** The grey box with what I typed, when it couldn't be saved. */
export function UnsavedBox({ unsaved }: { unsaved: UnsavedText }) {
  const { closeUnsaved } = useTyping();
  const [isCopied, setIsCopied] = useState(false);
  const name = `The ${FIELD_WORDS[unsaved.field]} you typed for ${unsaved.title}`;

  return (
    <div role="group" aria-label={name} className="unsaved wide">
      <p>{name} wasn’t saved:</p>
      <p className="unsaved-text">{unsaved.text}</p>
      <div className="buttons">
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(unsaved.text).then(() => setIsCopied(true))}
        >
          {isCopied ? "Copied" : "Copy"}
        </button>
        <button type="button" onClick={() => closeUnsaved(unsaved.key)}>
          Close box
        </button>
      </div>
    </div>
  );
}
