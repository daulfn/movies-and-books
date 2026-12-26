import { useLayoutEffect, useRef } from "react";
import type { Item } from "../shared/types.ts";
import type { Changes } from "./changes.ts";
import { DoneFields } from "./EditPanel.tsx";
import { smoothly } from "./motion.ts";
import { useFinishing } from "./useFinishing.ts";

interface Props {
  item: Item;
  changes: Changes;
  /** I'm finished, and everything is saved. */
  onFinished(isInForm: boolean): void;
}

/** The optional fields, right after I mark an item done (REQ-DONE-3). It's already saved, wherever I go next. */
export function JustDonePanel({ item, changes, onFinished }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const { track, finish } = useFinishing(panel, onFinished);

  // It just moved to the bottom of Done, which can be far off the screen.
  useLayoutEffect(() => {
    panel.current?.querySelector("input")?.focus({ preventScroll: true });
    panel.current?.closest("li")?.scrollIntoView({ block: "center", behavior: smoothly() });
  }, []);

  return (
    <div role="group" aria-label={`Date, rating and “would recommend” for ${item.title}`} className="panel" ref={panel}>
      <DoneFields item={item} changes={changes} track={track} finish={finish} />
      <div className="buttons">
        <button
          type="button"
          className="main"
          // The cursor stays in the field until the click, so a refused rating keeps this open.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => finish(() => (document.activeElement as HTMLElement | null)?.blur())}
        >
          OK
        </button>
      </div>
    </div>
  );
}
