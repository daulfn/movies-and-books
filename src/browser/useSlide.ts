import { type RefObject, useLayoutEffect, useRef } from "react";
import { isMotionReduced, smoothly } from "./motion.ts";

const SLIDE: KeyframeAnimationOptions = { duration: 450, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };
const HIGHLIGHT: KeyframeAnimationOptions = { duration: 1_600, easing: "ease-in" };

/**
 * Shows where the cards go when I click a move button: they slide to their new
 * places, and the one I moved is highlighted for a moment. The page follows it.
 *
 * Call the function it returns just before the order changes.
 */
export function useSlide(list: RefObject<HTMLElement | null>, order: unknown) {
  const before = useRef<{ tops: Map<Element, number>; moved: Element } | null>(null);
  const playing = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    if (!before.current) return;
    const { tops, moved } = before.current;
    before.current = null;
    // Where the cards really are now, not where an earlier slide still shows them.
    playing.current.forEach((animation) => animation.cancel());
    playing.current = [];
    // Before it slides: until it arrives, the browser would go to where it still looks to be.
    moved.scrollIntoView({ block: "center", behavior: smoothly() });

    if (!isMotionReduced()) {
      const newTops = topsOf(list.current);
      for (const [card, top] of newTops) {
        const distance = (tops.get(card) ?? top) - top;
        if (distance === 0) continue;
        // The moved card slides over the others.
        const zIndex = card === moved ? 1 : 0;
        const from = { transform: `translateY(${distance}px)`, zIndex };
        playing.current.push(card.animate([from, { transform: "none", zIndex }], SLIDE));
      }
    }
    const highlight = {
      backgroundColor: "color-mix(in srgb, var(--accent) 30%, var(--card))",
      borderColor: "var(--accent)",
    };
    playing.current.push(moved.animate([highlight, {}], HIGHLIGHT));
  }, [list, order]);

  return (movedIndex: number) => {
    const moved = list.current?.children[movedIndex];
    if (moved) before.current = { tops: topsOf(list.current), moved };
  };
}

/** How far each card is from the top of the list, as it looks on screen. */
function topsOf(list: HTMLElement | null): Map<Element, number> {
  if (!list) return new Map();
  const start = list.getBoundingClientRect().top;
  return new Map([...list.children].map((card) => [card, card.getBoundingClientRect().top - start]));
}
