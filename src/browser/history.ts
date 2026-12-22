/** REQ-EDIT-5: how many changes each tab remembers. */
const MOST_CHANGES = 100;

export interface HistoryState {
  /** The numbers of the changes made in this tab, newest last. */
  undoable: number[];
  /** The numbers of the undos that can be redone, newest last. */
  redoable: number[];
  /** Older changes have been forgotten, because only the last 100 are kept. */
  isCut: boolean;
}

export type History = ReturnType<typeof createHistory>;

/** This tab's undo and redo history. It's gone when the tab closes. */
export function createHistory() {
  let state: HistoryState = { undoable: [], redoable: [], isCut: false };
  const listeners = new Set<() => void>();

  function set(next: HistoryState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** A new change clears what could be redone. */
    add(change: number) {
      const all = [...state.undoable, change];
      set({ undoable: all.slice(-MOST_CHANGES), redoable: [], isCut: state.isCut || all.length > MOST_CHANGES });
    },

    /** The change was never really made, so there's nothing to undo. */
    forget(change: number) {
      set({ ...state, undoable: state.undoable.filter((other) => other !== change) });
    },

    /** `undone` was undone (or redone) by the change numbered `by`. */
    undone(undone: number, by: number, isRedo: boolean) {
      const undoable = state.undoable.filter((change) => change !== undone);
      const redoable = state.redoable.filter((change) => change !== undone);
      set({ ...state, undoable: isRedo ? [...undoable, by] : undoable, redoable: isRedo ? redoable : [...redoable, by] });
    },
  };
}
