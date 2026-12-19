import { useSortable } from "@dnd-kit/sortable";
import { useState } from "react";
import type { Item, Type } from "../shared/types.ts";
import type { Changes } from "./changes.ts";
import { DoneForm } from "./DoneForm.tsx";
import { EditPanel } from "./EditPanel.tsx";
import { useTyping } from "./Typing.tsx";
import { UnsavedBox } from "./UnsavedBox.tsx";
import { webAddress } from "./web-address.ts";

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
  const { unsaved } = useTyping();
  const address = webAddress(item.link);
  const doneWord = DONE_WORDS[item.type];

  return (
    <li
      ref={setNodeRef}
      className={isDragging ? "dragging" : undefined}
      style={transform ? { transform: `translateY(${transform.y}px)`, transition } : undefined}
    >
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
        {item.year && <span>{item.year} (typed by me)</span>}
        {item.genre && <span>{item.genre} (typed by me)</span>}
        {item.recommender && <span>Recommended by {item.recommender}</span>}
        {item.type === "Movie" && <span className="label">not checked yet</span>}
      </p>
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
        <EditPanel item={item} isDone={isDone} changes={changes} />
      ) : (
        unsaved
          .filter(({ itemId }) => itemId === item.id)
          .map((text) => <UnsavedBox key={text.key} unsaved={text} />)
      )}
    </li>
  );
}
