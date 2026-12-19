import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lists } from "../shared/types.ts";
import { AddForm } from "./AddForm.tsx";
import type { Api } from "./api.ts";
import { createChanges } from "./changes.ts";
import { ItemRow } from "./ItemRow.tsx";
import { type Question, QuestionDialog } from "./QuestionDialog.tsx";
import { SortableItems } from "./SortableItems.tsx";
import { useSlide } from "./useSlide.ts";

export function App({ api }: { api: Api }) {
  const [lists, setLists] = useState<Lists | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  // Messages by what they're about, so a new change only replaces its own.
  const [messages, setMessages] = useState<Record<string, string[]>>({});

  const say = useCallback((about: string, texts: string[]) => {
    setMessages((current) => ({ ...current, [about]: texts }));
  }, []);

  const ask = useCallback(
    (question: Pick<Question, "kind" | "text" | "title">) =>
      new Promise<string | null>((resolve) => {
        const open: Question = {
          ...question,
          answer(value) {
            setQuestions((current) => current.filter((other) => other !== open));
            resolve(value);
          },
        };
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
        show: setLists,
        showMeanwhile: (update) => setLists((current) => current && update(current)),
      }),
    [api, ask, say],
  );

  useEffect(() => {
    let closed = false;
    api.lists().then(
      (latest) => {
        if (!closed) setLists(latest);
      },
      () => {
        if (!closed) say("opening", ["Couldn’t open your list: the app isn’t running."]);
      },
    );
    return () => {
      closed = true;
    };
  }, [api, say]);

  const toWatchReadList = useRef<HTMLOListElement>(null);
  const slideNext = useSlide(toWatchReadList, lists?.toWatchRead);

  const question = questions[0];
  const shownMessages = Object.entries(messages).filter(([, texts]) => texts.length > 0);

  return (
    <>
      <div role="status" aria-label="Messages" className="messages">
        {shownMessages.map(([about, texts]) => (
          <div key={about} className="message">
            <div>
              {texts.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
            <button type="button" className="quiet" aria-label="Close message" onClick={() => say(about, [])}>
              ✕
            </button>
          </div>
        ))}
      </div>

      <div inert={question !== undefined}>
        <header>
          <h1>Movies and Books Ideas</h1>
        </header>
        {lists && (
          <main>
            <AddForm changes={changes} />
            <section aria-label="To watch / read">
              <h2>To watch / read</h2>
              {lists.toWatchRead.length === 0 && <p className="empty">Nothing here yet.</p>}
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
                      changes={changes}
                    />
                  ))}
                </ol>
              </SortableItems>
            </section>
            <section aria-label="Done">
              <h2>Done</h2>
              {lists.done.length === 0 && <p className="empty">Nothing here yet.</p>}
              <ul>
                {lists.done.map((item) => (
                  <ItemRow key={item.id} item={item} isDone changes={changes} />
                ))}
              </ul>
            </section>
          </main>
        )}
      </div>

      {question && <QuestionDialog key={questionKey(question)} question={question} />}
    </>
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
