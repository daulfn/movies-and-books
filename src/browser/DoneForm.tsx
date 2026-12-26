import { useState } from "react";
import type { DoneExtras, Item, WouldRecommend } from "../shared/types.ts";

interface Props {
  item: Item;
  markWords: string;
  onFinish(extras: DoneExtras): Promise<unknown>;
  onCancel(): void;
}

/** The optional date, rating and "would recommend". Nothing is saved until I finish. */
export function DoneForm({ item, markWords, onFinish, onCancel }: Props) {
  const [dateWatchedRead, setDateWatchedRead] = useState(item.dateWatchedRead);
  const [rating, setRating] = useState(item.rating === null ? "" : String(item.rating));
  const [wouldRecommend, setWouldRecommend] = useState(item.wouldRecommend);
  const [isSaving, setIsSaving] = useState(false);

  return (
    <form
      aria-label={`Mark ${item.title} done`}
      className="panel"
      autoComplete="off"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (isSaving) return;
        setIsSaving(true);
        void onFinish({ dateWatchedRead, rating, wouldRecommend }).finally(() => setIsSaving(false));
      }}
    >
      <label>
        Date watched / read
        <input autoFocus value={dateWatchedRead} onChange={(event) => setDateWatchedRead(event.target.value)} />
      </label>
      <label>
        Rating
        <input
          inputMode="numeric"
          placeholder="1 to 5"
          value={rating}
          onChange={(event) => setRating(event.target.value)}
        />
      </label>
      <label>
        Would recommend
        <select
          value={wouldRecommend}
          onChange={(event) => setWouldRecommend(event.target.value as WouldRecommend)}
        >
          <option value="" />
          <option>Yes</option>
          <option>No</option>
        </select>
      </label>
      <div className="buttons">
        <button type="submit" className="main">
          {markWords}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
