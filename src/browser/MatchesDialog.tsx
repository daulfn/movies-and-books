import { useEffect, useEffectEvent, useId, useRef } from "react";
import type { Found } from "../shared/types.ts";

/** What I picked: null means none of these. */
export type Picked = Found | null;

export interface MatchesQuestion {
  kind: "matches";
  /** The title as I typed it. */
  title: string;
  matches: Found[];
  isGuess: boolean;
  /** "closed": I didn't pick anything. */
  answer(picked: Picked | "closed"): void;
}

function nameOf({ title, year, kind }: Found): string {
  const details = [year, kind === "tv" ? "TV show" : ""].filter(Boolean).join(", ");
  return details ? `${title} (${details})` : title;
}

/** The movies and TV shows TMDB found, to pick the right one. Clicking outside it, or Esc, closes it. */
export function MatchesDialog({ question }: { question: MatchesQuestion }) {
  const { title, matches, isGuess, answer } = question;
  const textId = useId();
  const dialog = useRef<HTMLDivElement>(null);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") answer("closed");
  });
  useEffect(() => {
    // On no button: I may still be typing, and a key mustn't pick something.
    dialog.current!.focus();
    const listener = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  return (
    <div
      className="backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) answer("closed");
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Matches in TMDB"
        aria-describedby={textId}
        tabIndex={-1}
        className="dialog"
      >
        {!isGuess && <p className="dialog-title">{title}</p>}
        <p id={textId} className="dialog-question">
          {isGuess ? `You typed “${title}”. Did you mean:` : "Which one do you mean?"}
        </p>
        <ul className="matches">
          {matches.map((found) => (
            <li key={`${found.kind} ${found.id}`}>
              <button type="button" aria-label={nameOf(found)} onClick={() => answer(found)}>
                {found.poster ? (
                  <img src={found.poster} alt="" width={46} height={69} referrerPolicy="no-referrer" />
                ) : (
                  <span className="no-poster" />
                )}
                <span>
                  {nameOf(found)}
                  {found.originalTitle && found.originalTitle !== found.title && (
                    <span className="original-title">{found.originalTitle}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="buttons">
          <button type="button" onClick={() => answer(null)}>
            None of these
          </button>
        </div>
      </div>
    </div>
  );
}
