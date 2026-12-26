import { Icon } from "./Icon.tsx";

/** Instead of To watch / read, when nothing is on it. `onAdd` is null while the Add form is open. */
export function EmptyList({ onAdd }: { onAdd: (() => void) | null }) {
  return (
    <div className="empty-list">
      <div className="pictures">
        <Icon name="movie" />
        <Icon name="book" />
      </div>
      <p className="empty-title">Your list is empty</p>
      <p className="empty">Has someone recommended a movie or a book? Add it here, so you don't forget.</p>
      {onAdd && (
        <button type="button" className="main" onClick={onAdd}>
          <Icon name="plus" />
          Add new
        </button>
      )}
    </div>
  );
}
