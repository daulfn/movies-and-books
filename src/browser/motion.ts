/** Whether my computer is set to show less movement. */
export const isMotionReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How to scroll: smoothly, so I can see where I'm going, unless I've asked for less movement. */
export const smoothly = (): ScrollBehavior => (isMotionReduced() ? "instant" : "smooth");
