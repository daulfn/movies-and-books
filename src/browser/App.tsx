import {
  useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { Item, Lists } from "../shared/types.ts";
import { About } from "./About.tsx";
import { AddForm, keepCursor } from "./AddForm.tsx";
import type { Api } from "./api.ts";
import { type Ask, createChanges } from "./changes.ts";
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

/** An item I marked done, and where I was on To watch / read when I did. */
interface Marked {
  id: number;
  index: number;
  scrollY: number;
}

/** So the second click of a double click doesn't mark the next item, which moved up to the same place. */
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

  useUndoKeys(page, questions.length === 0, (key) => void (key === "undo" ? undo() : changes.redo()));

  const toWatchReadList = useRef<HTMLOListElement>(null);
  const slideNext = useSlide(toWatchReadList, lists?.toWatchRead);

  /** Its optional fields are open. */
  const [justDone, setJustDone] = useState<Marked | null>(null);
  if (justDone && lists && !lists.done.some(({ id }) => id === justDone.id)) setJustDone(null);
  const isMarking = useRef(false);

  async function markDone(item: Item, index: number) {
    if (isMarking.current) return;
    isMarking.current = true;
    const { scrollY } = window;
    const result = await changes.markDone(item);
    if (result === "saved") setJustDone({ id: item.id, index, scrollY });
    setTimeout(() => (isMarking.current = false), DOUBLE_CLICK);
  }

  /** Back to where I was on To watch / read. After OK, the keyboard goes there too. */
  const [goingBack, setGoingBack] = useState<{ to: Marked; isAfterOk: boolean } | null>(null);
  const goBack = useEffectEvent(({ to, isAfterOk }: { to: Marked; isAfterOk: boolean }) => {
    if (!isAfterOk && !lists?.toWatchRead.some(({ id }) => id === to.id)) return;
    if (isAfterOk) {
      const cards = [...(toWatchReadList.current?.children ?? [])] as HTMLElement[];
      (cards[to.index] ?? cards.at(-1) ?? addNew.current)?.focus({ preventScroll: true });
    }
    window.scrollTo({ top: to.scrollY, behavior: smoothly() });
  });
  useLayoutEffect(() => {
    if (goingBack) goBack(goingBack);
  }, [goingBack]);

  function finishJustDone(marked: Marked, isInForm: boolean) {
    isMarking.current = false;
    setJustDone((current) => (current === marked ? null : current));
    if (isInForm) setGoingBack({ to: marked, isAfterOk: true });
  }

  async function undo() {
    const marked = justDone;
    await changes.undo();
    // If that put the item back on To watch / read, I'd be looking at where it was on Done.
    if (marked) setGoingBack({ to: marked, isAfterOk: false });
  }

  const closeAddForm = () => {
    // Gone before the cursor moves, so leaving the year field asks nothing.
    flushSync(() => setIsAdding(false));
    addNew.current?.focus();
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
            <AddForm isOpen={isAdding} onClose={closeAddForm} opener={addNew} changes={changes} />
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
                      onMark={() => void markDone(item, index)}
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
                    isJustDone={justDone?.id === item.id}
                    onFinished={(isInForm) => justDone && finishJustDone(justDone, isInForm)}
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
