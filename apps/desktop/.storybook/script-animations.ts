/**
 * Finishes the animations the page's own scripts started (`element.animate`), so what the checks
 * after `play` read is the story at rest. Storybook's test run already does this for CSS
 * animations and transitions, and only for those: a fade made in script kept running, and the
 * contrast check measured text part-way through it, failing when it caught the last few percent
 * (62% ink at 95% opacity is 4.41:1 on the light surface). Which frame it caught was down to the
 * runner's speed, so the failure came and went on changes that touched nothing near it.
 *
 * Left alone: animations a story paused itself, ones that repeat forever, and CSS ones.
 */
export async function finishScriptAnimations(root: Document = document) {
  // One that finishes can start the next (a shell dissolving once the panel has opened).
  for (let round = 0; round < 10; round++) {
    const running = root.getAnimations().filter(isFiniteScriptAnimation);
    if (!running.length) return;
    for (const animation of running) {
      try {
        animation.finish();
      } catch {
        animation.cancel();
      }
    }
    await Promise.allSettled(running.map((animation) => animation.finished));
  }
}

function isFiniteScriptAnimation(animation: Animation) {
  return (
    animation.playState === "running" &&
    !(animation instanceof CSSAnimation || animation instanceof CSSTransition) &&
    animation.effect?.getComputedTiming().endTime !== Infinity
  );
}
