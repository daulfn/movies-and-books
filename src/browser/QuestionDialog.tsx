import { useId, useState } from "react";
import { MatchesDialog, type MatchesQuestion } from "./MatchesDialog.tsx";

export type Question = SimpleQuestion | MatchesQuestion;
export type AnswerTo<Q extends Question> = Parameters<Q["answer"]>[0];

export interface SimpleQuestion {
  kind: "yes or no" | "recommender";
  text: string;
  /** The item's title, when the question alone doesn't say which item it's about. */
  title?: string;
  /** "Yes", "No", the recommender, or null for Skip. */
  answer(value: string | null): void;
}

export function QuestionDialog({ question }: { question: Question }) {
  return question.kind === "matches" ? <MatchesDialog question={question} /> : <SimpleDialog question={question} />;
}

function SimpleDialog({ question }: { question: SimpleQuestion }) {
  const textId = useId();
  const [recommender, setRecommender] = useState("");

  return (
    <div className="backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby={textId} className="dialog">
        {question.title && <p className="dialog-title">{question.title}</p>}
        <p id={textId} className="dialog-question">
          {question.text}
        </p>
        {question.kind === "yes or no" ? (
          <div className="buttons">
            <button type="button" autoFocus onClick={() => question.answer("Yes")}>
              Yes
            </button>
            <button type="button" onClick={() => question.answer("No")}>
              No
            </button>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (recommender.trim()) question.answer(recommender);
            }}
          >
            <input
              aria-labelledby={textId}
              autoFocus
              value={recommender}
              onChange={(event) => setRecommender(event.target.value)}
            />
            <div className="buttons">
              <button type="submit" className="main" disabled={!recommender.trim()}>
                Answer
              </button>
              <button type="button" onClick={() => question.answer(null)}>
                Skip
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
