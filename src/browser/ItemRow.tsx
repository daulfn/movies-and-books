import { useSortable } from "@dnd-kit/sortable";
import { useRef, useState } from "react";
import { shown } from "../shared/rules.ts";
import type { Item, Type } from "../shared/types.ts";
import { type Changes, fieldVersion } from "./changes.ts";
import { DoneForm } from "./DoneForm.tsx";
import { EditPanel } from "./EditPanel.tsx";
import { Poster } from "./Poster.tsx";
import { useTyping } from "./Typing.tsx";
import { UnsavedBox } from "./UnsavedBox.tsx";
import { webAddress } from "./web-address.ts";
import { WhereToWatch } from "./WhereToWatch.tsx";

/** The type's own word for done. */
const DONE_WORDS: Record<Type, string> = {
  Movie: "Watched",
  Video: "Watched",
  Podcast: "Watched",
  Book: "Read",
  Other: "Done",
};

interface Props {
  item: Item;
  isDone: boolean;
  /** At the top or bottom of To watch / read, so it can't go further that way. */
  isFirst?: boolean;
  isLast?: boolean;
  /** Moves the item straight to the top or bottom. */
  onMove?(place: "top" | "bottom"): void;
  changes: Changes;
}

export function ItemRow({ item, isDone, isFirst, isLast, onMove, changes }: Props) {
  const [open, setOpen] = useState<"nothing" | "edit" | "done form">("nothing");
  // Only items on To watch / read can be dragged. Done is in the order I finished things.
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: isDone,
  });
  const editButton = useRef<HTMLButtonElement>(null);
  const { unsaved } = useTyping();
  const address = webAddress(item.link);
  const doneWord = DONE_WORDS[item.type];
  const { label, match, genre: tmdbGenre, couldntUpdate } = item.tmdb;
  const year = shown(item, "year");
  const genre = shown(item, "genre");

  return (
    <li
      ref={setNodeRef}
      className={isDragging ? "dragging" : undefined}
      style={transform ? { transform: `translateY(${transform.y}px)`, transition } : undefined}
    >
      <Poster item={item} />
      <div className="top">
        <h3>{item.title}</h3>
        {!isDone && (
          <div role="group" aria-label={`Move ${item.title}`} className="move">
            {!isFirst && (
              <button type="button" onClick={() => onMove?.("top")}>
                Move to top
              </button>
            )}
            {!isLast && (
              <button type="button" onClick={() => onMove?.("bottom")}>
                Move to bottom
              </button>
            )}
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              className="handle"
              aria-label={`Drag to move ${item.title}`}
              title="Drag to move"
            >
              ⠿
            </button>
          </div>
        )}
      </div>
      <p className="details">
        <span className="type">{item.type}</span>
        {year.text && <span>{year.text} ({year.from})</span>}
        {genre.text && <span>{genre.text} ({genre.from})</span>}
        {item.recommender && <span>Recommended by {item.recommender}</span>}
        {label && label !== "pick a match" && <span className="label">{label}</span>}
        {label === "pick a match" && (
          <button type="button" className="label" onClick={() => void changes.pickMatch(item)}>
            {label}
          </button>
        )}
      </p>
      {label === null && item.genre && tmdbGenre && item.genre !== tmdbGenre && (
        <p className="tmdb-genre">
          TMDB calls this {tmdbGenre}{" "}
          <button type="button" onClick={() => void changes.edit(item, "genre", "", fieldVersion(item, "genre"))}>
            Use TMDB's genre
          </button>
        </p>
      )}
      {label === "pick a match" && match && (
        <p className="old-details">These details may be for the old title. Pick a match to update them.</p>
      )}
      {couldntUpdate && (
        <p className="old-details">
          These details are more than 6 months old. TMDB couldn't be reached to update them.
        </p>
      )}
      {item.type === "Movie" && <WhereToWatch item={item} />}
      {item.link && (
        <p className="link">
          {address ? (
            <a href={address} target="_blank" rel="noreferrer">
              {item.link}
            </a>
          ) : (
            item.link
          )}
        </p>
      )}
      {item.notes && <p className="notes">{item.notes}</p>}
      {isDone && (
        <dl>
          <div>
            <dt>Date watched / read</dt>
            <dd>{item.dateWatchedRead}</dd>
          </div>
          <div>
            <dt>Rating</dt>
            <dd>{item.rating}</dd>
          </div>
          <div>
            <dt>Would recommend</dt>
            <dd>{item.wouldRecommend}</dd>
          </div>
        </dl>
      )}

      {open === "done form" ? (
        <DoneForm
          item={item}
          doneWord={doneWord}
          onCancel={() => setOpen("nothing")}
          onFinish={(extras) => changes.markDone(item, extras)}
        />
      ) : (
        <div className="buttons">
          {isDone ? (
            <button type="button" onClick={() => void changes.moveBack(item)}>
              Move back to To watch / read
            </button>
          ) : (
            <button type="button" className="main" onClick={() => setOpen("done form")}>
              {doneWord}
            </button>
          )}
          <button
            type="button"
            ref={editButton}
            aria-expanded={open === "edit"}
            onClick={() => setOpen(open === "edit" ? "nothing" : "edit")}
          >
            {open === "edit" ? "Close" : "Edit"}
          </button>
          <button type="button" onClick={() => void changes.delete(item)}>
            Delete
          </button>
        </div>
      )}
      {open === "edit" ? (
        <EditPanel
          item={item}
          isDone={isDone}
          changes={changes}
          onFinished={(byEnter) => {
            setOpen("nothing");
            // So that the keyboard carries on from here.
            if (byEnter) editButton.current?.focus();
          }}
        />
      ) : (
        unsaved
          .filter(({ itemId }) => itemId === item.id)
          .map((text) => <UnsavedBox key={text.key} unsaved={text} />)
      )}
    </li>
  );
}
