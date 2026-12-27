import {
  useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { Item, Lists } from "../shared/types.ts";
import { About } from "./About.tsx";
import { AddForm, keepCursor } from "./AddForm.tsx";
import type { Api } from "./api.ts";
import { type Ask, type Changes, createChanges, type Result } from "./changes.ts";
import { EmptyList } from "./EmptyList.tsx";
import { IconButton } from "./IconButton.tsx";
import { ItemRow } from "./ItemRow.tsx";
import { useMessages } from "./messages.ts";
import { smoothly } from "./motion.ts";
import { type AnswerTo, type Question, QuestionDialog } from "./QuestionDialog.tsx";
import { SortableItems } from "./SortableItems.tsx";
import { TypingContext, useTypingIn } from "./Typing.tsx";
import { UnsavedBox } from "./UnsavedBox.tsx";
import { useSlide } from "./useSlide.ts";
import { useUndoKeys } from "./useUndoKeys.ts";

interface Props {
  api: Api;
  /** How often, in milliseconds, to check for changes made elsewhere. Null: only when the tab is shown again. */
  checkEvery?: number | null;
  /** Where key presses, and the tab being shown or hidden, are heard. */
  page?: EventTarget;
}

/** An item I marked done or moved back, the list it was on, and where I was on the page. */
interface Moved {
  id: number;
  from: "toWatchRead" | "done";
  scrollY: number;
}

/** Where the page still has to go: to an item, or to where I was, `ifBack` only if the item is back there too. */
type GoingTo = { id: number } | { scrollY: number; ifBack?: Moved };

/** So the second click of a double click doesn't also move the next item, which moved up to the same place. */
const DOUBLE_CLICK = 500;

/** REQ-EDIT-6 allows 5 seconds. */
const CHECK_EVERY = 2_000;

export function App({ api, checkEvery = CHECK_EVERY, page = document }: Props) {
  const [latest, setLatest] = useState<Lists | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const addNew = useRef<HTMLButtonElement>(null);
  const { messages, say } = useMessages();
  const { typing, isTyping, shown: lists } = useTypingIn(latest);
  const history = useSyncExternalStore(api.history.subscribe, api.history.get);

  const ask: Ask = useCallback(
    <Q extends Question>(question: Omit<Q, "answer">) =>
      new Promise<AnswerTo<Q>>((resolve) => {
        const open = {
          ...question,
          answer(value: AnswerTo<Q>) {
            setQuestions((current) => current.filter((other) => other !== open));
            resolve(value);
          },
        } as unknown as Q;
        setQuestions((current) => [...current, open]);
      }),
    [],
  );

  const changes = useMemo(
    () =>
      createChanges({
        api,
        ask,
        say,
        // An answer that took long, because of TMDB, can be older than what's on screen.
        show: (lists) =>
          setLatest((current) =>
            current && current.listId === lists.listId && current.revision > lists.revision ? current : lists,
          ),
        showMeanwhile: (update) => setLatest((current) => current && update(current)),
      }),
    [api, ask, say],
  );

  useEffect(() => {
    let closed = false;
    api.open().then(
      (opened) => {
        if (!closed) setLatest(opened);
      },
      () => {
        if (!closed) say("opening", ["Couldn’t open your list: the app isn’t running."]);
      },
    );
    return () => {
      closed = true;
    };
  }, [api, say]);

  // A warning shows once, not again each time this tab checks.
  const warnings = useRef(new Map<string, string | null>());
  const warn = (about: string, text: string | null) => {
    if ((warnings.current.get(about) ?? null) === text) return;
    warnings.current.set(about, text);
    say(about, text ? [text] : []);
  };
  const check = useEffectEvent(async () => {
    if (!latest || document.visibilityState === "hidden") return;
    // If the app isn't running, my next change says so. Until then, keep checking.
    const updates = await api.updates(latest).catch(() => null);
    if (!updates) return;
    if (updates.lists) setLatest(updates.lists);
    warn("backup", updates.backupWarning);
    warn("TMDB key", updates.tmdbWarning);
    warn("TMDB is busy", updates.stillChecking && `TMDB is busy. Still checking “${updates.stillChecking}”…`);
  });
  const isOpen = latest !== null;
  useEffect(() => {
    if (!isOpen) return;
    const onShown = () => void check();
    const timer = checkEvery === null ? undefined : setInterval(onShown, checkEvery);
    page.addEventListener("visibilitychange", onShown);
    return () => {
      clearInterval(timer);
      page.removeEventListener("visibilitychange", onShown);
    };
  }, [isOpen, checkEvery, page]);

  // While I'm typing, clicking Undo first leaves the field, and then undoes that edit.
  const canUndo = history.undoable.length > 0 || history.isCut || isTyping;

  const toWatchReadList = useRef<HTMLOListElement>(null);
  const slideNext = useSlide(toWatchReadList, lists?.toWatchRead);

  /** The item whose optional fields are open. */
  const [justDone, setJustDone] = useState<number | null>(null);
  if (justDone !== null && lists && !lists.done.some(({ id }) => id === justDone)) setJustDone(null);

  const lastMoved = useRef<Moved | null>(null);
  const isMovingFrom = useRef<Moved["from"] | null>(null);
  const [goingTo, setGoingTo] = useState<GoingTo | null>(null);

  /** The page goes to the new item. If I don't want it after all, it goes back to where I was. */
  const add: Changes["add"] = (item, confirmed, onAdded, onAnswered) => {
    const { scrollY } = window;
    return changes.add(
      item,
      confirmed,
      (id) => {
        onAdded(id);
        setGoingTo({ id });
      },
      (isAdded) => {
        if (!isAdded) setGoingTo({ scrollY });
        onAnswered(isAdded);
      },
    );
  };

  async function moveFrom(from: Moved["from"], { id }: Item, move: () => Promise<Result>): Promise<boolean> {
    if (isMovingFrom.current === from) return false;
    isMovingFrom.current = from;
    const { scrollY } = window;
    const isMoved = (await move()) === "saved";
    const release = () => {
      if (isMovingFrom.current === from) isMovingFrom.current = null;
    };
    if (isMoved) {
      lastMoved.current = { id, from, scrollY };
      setTimeout(release, DOUBLE_CLICK);
    } else {
      release();
    }
    return isMoved;
  }

  async function markDone(item: Item) {
    if (await moveFrom("toWatchRead", item, () => changes.markDone(item))) setJustDone(item.id);
  }

  async function moveBack(item: Item) {
    if (await moveFrom("done", item, () => changes.moveBack(item))) {
      setGoingTo({ id: item.id });
    }
  }

  const isOn = (list: Moved["from"], id: number) => lists?.[list].some((item) => item.id === id) ?? false;

  async function undo() {
    const last = lastMoved.current;
    const isStillMoved = last !== null && isOn(last.from === "done" ? "toWatchRead" : "done", last.id);
    await changes.undo();
    if (isStillMoved) setGoingTo({ scrollY: last.scrollY, ifBack: last });
  }

  const go = useEffectEvent((to: GoingTo) => {
    const behavior = smoothly();
    if ("id" in to) {
      const index = lists?.toWatchRead.findIndex((item) => item.id === to.id) ?? -1;
      toWatchReadList.current?.children[index]?.scrollIntoView({ block: "center", behavior });
    } else if (!to.ifBack || isOn(to.ifBack.from, to.ifBack.id)) {
      window.scrollTo({ top: to.scrollY, behavior });
    }
  });
  useLayoutEffect(() => {
    if (goingTo) go(goingTo);
  }, [goingTo]);

  useUndoKeys(page, questions.length === 0, (key) => void (key === "undo" ? undo() : changes.redo()));

  const closeAddForm = () => {
    // Gone before the cursor moves, so leaving the year field asks nothing.
    flushSync(() => setIsAdding(false));
    // It's always on screen, and the page may be on its way to the new item.
    addNew.current?.focus({ preventScroll: true });
  };

  const question = questions[0];
  const onScreen = new Set([...(lists?.toWatchRead ?? []), ...(lists?.done ?? [])].map((item) => item.id));

  return (
    <TypingContext value={typing}>
      <div role="status" aria-label="Messages" className="messages">
        {messages.map(({ about, texts, button }) => (
          <div key={about} className="message">
            <div>
              {texts.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
            {button && (
              <button type="button" onClick={button.press}>
                {button.label}
              </button>
            )}
            <IconButton icon="close" name="Close" fullName="Close message" onClick={() => say(about, [])} />
          </div>
        ))}
      </div>

      <div inert={question !== undefined}>
        <header>
          <h1>Movies and Books Ideas</h1>
          <div role="group" aria-label="Undo and redo">
            <IconButton icon="undo" name="Undo" disabled={!canUndo} onClick={() => void undo()} />
            <IconButton
              icon="redo"
              name="Redo"
              disabled={history.redoable.length === 0}
              onClick={() => void changes.redo()}
            />
          </div>
          <IconButton
            ref={addNew}
            icon="plus"
            name="Add new"
            className="add-new"
            aria-expanded={isAdding}
            disabled={!lists}
            onMouseDown={isAdding ? keepCursor : undefined}
            onClick={() => (isAdding ? closeAddForm() : setIsAdding(true))}
          />
        </header>
        {lists && (
          <main>
            <AddForm isOpen={isAdding} onClose={closeAddForm} opener={addNew} add={add} askFutureYear={changes.askFutureYear} />
            {typing.unsaved
              .filter(({ itemId }) => !onScreen.has(itemId))
              .map((unsaved) => (
                <UnsavedBox key={unsaved.key} unsaved={unsaved} />
              ))}
            <section aria-label="To watch / read">
              <h2>To watch / read</h2>
              {lists.toWatchRead.length === 0 && <EmptyList onAdd={isAdding ? null : () => setIsAdding(true)} />}
              <SortableItems items={lists.toWatchRead} changes={changes}>
                <ol ref={toWatchReadList}>
                  {lists.toWatchRead.map((item, index) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      isDone={false}
                      isFirst={index === 0}
                      isLast={index === lists.toWatchRead.length - 1}
                      onMove={(place) => {
                        slideNext(index);
                        void changes.move(item, place);
                      }}
                      onMark={() => void markDone(item)}
                      changes={changes}
                    />
                  ))}
                </ol>
              </SortableItems>
            </section>
            <section aria-label="Done">
              <h2>Done</h2>
              {lists.done.length === 0 && <p className="empty">What you've watched or read will show here.</p>}
              <ul>
                {lists.done.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    isDone
                    isJustDone={justDone === item.id}
                    onFinished={() => setJustDone((current) => (current === item.id ? null : current))}
                    onMoveBack={() => void moveBack(item)}
                    changes={changes}
                  />
                ))}
              </ul>
            </section>
          </main>
        )}
        <footer>
          <About />
        </footer>
      </div>

      {question && <QuestionDialog key={questionKey(question)} question={question} />}
    </TypingContext>
  );
}

const questionKeys = new WeakMap<Question, number>();
let nextKey = 0;

/** A new dialog for each question, so one question's typed text never shows in the next. */
function questionKey(question: Question): number {
  let key = questionKeys.get(question);
  if (key === undefined) questionKeys.set(question, (key = nextKey++));
  return key;
}
