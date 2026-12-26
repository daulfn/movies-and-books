import { useId } from "react";
import { MatchesDialog, type MatchesQuestion } from "./MatchesDialog.tsx";

export type Question = SimpleQuestion | MatchesQuestion;
export type AnswerTo<Q extends Question> = Parameters<Q["answer"]>[0];

export interface SimpleQuestion {
  kind: "yes or no";
  text: string;
  answer(value: "Yes" | "No"): void;
}

export function QuestionDialog({ question }: { question: Question }) {
  return question.kind === "matches" ? <MatchesDialog question={question} /> : <SimpleDialog question={question} />;
}

function SimpleDialog({ question }: { question: SimpleQuestion }) {
  const textId = useId();

  return (
    <div className="backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby={textId} className="dialog">
        <p id={textId} className="dialog-question">
          {question.text}
        </p>
        <div className="buttons">
          <button type="button" autoFocus onClick={() => question.answer("Yes")}>
            Yes
          </button>
          <button type="button" onClick={() => question.answer("No")}>
            No
          </button>
        </div>
      </div>
    </div>
  );
}
