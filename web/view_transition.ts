import { flushSync } from "react-dom";

/** Runs a screen change as one smooth move where the browser supports it, and at once elsewhere. */
export function with_view_transition(update: () => void): void {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (typeof document.startViewTransition !== "function" || reduced) {
    update();
    return;
  }
  const transition = document.startViewTransition(() => {
    flushSync(update);
  });
  // A quick second tap skips the running move, which is not an error.
  transition.ready.catch(() => undefined);
  transition.finished.catch(() => undefined);
}
