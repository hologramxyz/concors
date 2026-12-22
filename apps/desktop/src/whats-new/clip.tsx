import { useSyncExternalStore } from "react";

import type { Clip } from "./clips";

function subscribeDark(change: () => void) {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDark = () => document.documentElement.classList.contains("dark");

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeMotion(change: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
const isReduced = () => window.matchMedia(motionQuery).matches;

/**
 * The clip's frame: 16:10 at the content's full width, so every page of a walkthrough that has
 * any clip keeps the same height, and a page without one keeps the space empty rather than
 * moving the text and buttons up. The theme follows the app's, read from the class it sets on
 * <html>, and reduced motion shows the first frame instead of playing. It only shows what the page's
 * heading and text already say, so screen readers skip it.
 */
export function ClipFrame({ clip }: { clip: Clip | undefined }) {
  const dark = useSyncExternalStore(subscribeDark, isDark, () => false);
  const reduced = useSyncExternalStore(subscribeMotion, isReduced, () => false);
  const source = clip?.[dark ? "dark" : "light"];
  return (
    <div
      data-whats-new-clip={source ? (reduced ? "still" : "video") : "empty"}
      className="aspect-[16/10] w-full shrink-0 overflow-hidden rounded-ds-lg"
    >
      {source &&
        (reduced ? (
          <img src={source.poster} alt="" className="size-full object-cover" />
        ) : (
          // Keyed by source, so changing theme or page starts the right clip from its start.
          <video
            key={source.video}
            src={source.video}
            poster={source.poster}
            aria-hidden="true"
            autoPlay
            muted
            loop
            playsInline
            disablePictureInPicture
            preload="auto"
            className="size-full object-cover"
          />
        ))}
    </div>
  );
}
