import { useSortable } from "@dnd-kit/sortable";
import { useId, useRef, useState } from "react";
import { shown } from "../shared/rules.ts";
import type { Item, Type } from "../shared/types.ts";
import { type Changes, fieldVersion } from "./changes.ts";
import { EditPanel, isDoneField } from "./EditPanel.tsx";
import { Icon } from "./Icon.tsx";
import { IconButton } from "./IconButton.tsx";
import { JustDonePanel } from "./JustDonePanel.tsx";
import { Poster } from "./Poster.tsx";
import { useTyping } from "./Typing.tsx";
import { UnsavedBox } from "./UnsavedBox.tsx";
import { webAddress } from "./web-address.ts";
import { WhereToWatch } from "./WhereToWatch.tsx";

/** The type's own word for done. The button that does it says e.g. "Mark as watched". */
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
  /** Marks it done. */
  onMark?(): void;
  /** Moves it back to To watch / read. */
  onMoveBack?(): void;
  /** I just marked it done, so its optional fields are open. */
  isJustDone?: boolean;
  /** I'm finished with those fields. */
  onFinished?(): void;
  changes: Changes;
}

export function ItemRow({
  item, isDone, isFirst, isLast, onMove, onMark, onMoveBack, isJustDone = false, onFinished, changes,
}: Props) {
  const [isEditing, setIsEditing] = useState(false);
  // Only items on To watch / read can be dragged. Done is in the order I finished things.
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: isDone,
  });
  const isOpen = isEditing || isJustDone;
  const editButton = useRef<HTMLButtonElement>(null);
  function close(byEnter: boolean) {
    setIsEditing(false);
    if (isJustDone) onFinished?.();
    // So that the keyboard carries on from here.
    if (byEnter) editButton.current?.focus();
  }
  const { unsaved } = useTyping();
  const address = webAddress(item.link);
  const doneWord = DONE_WORDS[item.type];
  const { label, match, genre: tmdbGenre, couldntUpdate } = item.tmdb;
  const year = shown(item, "year");
  const genre = shown(item, "genre");
  // Where they came from is said once, if it's the same for both.
  const isSameSource = year.text && genre.text && year.from === genre.from;
  /** Folded away until I want to know, so I can choose what to watch first. */
  const [isWatchOpen, setIsWatchOpen] = useState(false);
  const watchId = useId();
  // Without a match in TMDB, the app can't know where to watch it.
  const hasWatch = item.type === "Movie" && match !== null;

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
            {!isFirst && <IconButton icon="to top" name="Move to top" onClick={() => onMove?.("top")} />}
            {!isLast && <IconButton icon="to bottom" name="Move to bottom" onClick={() => onMove?.("bottom")} />}
            <IconButton
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              icon="grip"
              name="Drag to move"
              fullName={`Drag to move ${item.title}`}
              className="handle"
            />
          </div>
        )}
      </div>
      <p className="details">
        <span className="type">{item.type}</span>
        {isSameSource ? (
          <span>{year.text} · {genre.text} ({year.from})</span>
        ) : (
          <>
            {year.text && <span>{year.text} ({year.from})</span>}
            {/* "pick a match" shows the same matches. */}
            {year.from === "suggested by Claude" && item.type === "Movie" && label !== "pick a match" && (
              <span role="group" aria-label={`Right year for ${item.title}?`} className="right-year">
                Right year?
                <button
                  type="button" className="label"
                  onClick={() => void changes.edit(item, "year", item.year, fieldVersion(item, "year"))}
                >
                  Yes
                </button>
                <button type="button" className="label" onClick={() => void changes.pickMatch(item)}>No</button>
              </span>
            )}
            {genre.text && <span>{genre.text} ({genre.from})</span>}
          </>
        )}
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
      {item.type === "Movie" && !hasWatch && <p className="watch-unknown">Where to watch: unknown</p>}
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
        <div className="was-done">
          <p className="done-word">
            <Icon name="check" />
            <span>{doneWord}</span>
          </p>
          <dl>
            {item.dateWatchedRead && (
              <div>
                <dt className="only-read-aloud">Date watched / read</dt>
                <dd>{item.dateWatchedRead}</dd>
              </div>
            )}
            {item.rating && (
              <div>
                <dt className="only-read-aloud">Rating</dt>
                <dd title={`Rating: ${item.rating} out of 5`} className="stars">
                  <span className="only-read-aloud">{item.rating}</span>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <span key={star} className={star <= item.rating! ? "given" : undefined}>
                      <Icon name="star" />
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {item.wouldRecommend && (
              <div>
                <dt>Would recommend</dt>
                <dd>{item.wouldRecommend}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      <div className="buttons">
        {isDone ? (
          <button type="button" className="move-back" onClick={onMoveBack}>
            <Icon name="undo" />
            Move back to To watch / read
          </button>
        ) : (
          <button type="button" className="mark" onClick={onMark}>
            <Icon name="check" />
            Mark as {doneWord.toLowerCase()}
          </button>
        )}
        {hasWatch && (
          <button
            type="button"
            className="where"
            aria-expanded={isWatchOpen}
            aria-controls={watchId}
            onClick={() => setIsWatchOpen(!isWatchOpen)}
          >
            <Icon name="tv" />
            Where to watch
            <Icon name="down" />
          </button>
        )}
        <div className="at-the-edge">
          <IconButton
            ref={editButton}
            icon={isOpen ? "close" : "pencil"}
            name={isOpen ? "Close" : "Edit"}
            aria-expanded={isOpen}
            onClick={() => (isOpen ? close(false) : setIsEditing(true))}
          />
          <IconButton icon="trash can" name="Delete" onClick={() => void changes.delete(item)} />
        </div>
      </div>
      {hasWatch && <WhereToWatch id={watchId} item={item} isOpen={isWatchOpen} />}
      {isJustDone && <JustDonePanel item={item} changes={changes} onFinished={close} />}
      {isEditing ? (
        <EditPanel
          item={item}
          isDone={isDone}
          changes={changes}
          onLookUp={() => setIsWatchOpen(true)}
          onFinished={close}
        />
      ) : (
        unsaved
          .filter(({ itemId, field }) => itemId === item.id && !(isJustDone && isDoneField(field)))
          .map((text) => <UnsavedBox key={text.key} unsaved={text} />)
      )}
    </li>
  );
}
