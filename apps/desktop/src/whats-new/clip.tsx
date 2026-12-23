import { useSyncExternalStore } from "react";

import type { Media } from "./clips";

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
 * A page's picture: 16:10 at the content's full width, and on every page of the walkthrough or
 * none (see `walkthroughMedia`), so the dialog keeps its height. The theme follows the app's, read
 * from the class it sets on <html>. A clip plays muted and looping without controls; reduced
 * motion shows its first frame instead. It only shows what the page's heading and text already
 * say, so screen readers skip it.
 */
export function ClipFrame({ media }: { media: Media }) {
  const dark = useSyncExternalStore(subscribeDark, isDark, () => false);
  const reduced = useSyncExternalStore(subscribeMotion, isReduced, () => false);
  const source = media[dark ? "dark" : "light"];
  const video = reduced ? undefined : source.video;
  return (
    <div
      data-whats-new-clip={video ? "video" : "still"}
      className="aspect-[16/10] w-full shrink-0 overflow-hidden rounded-ds-lg"
    >
      {video ? (
        // Keyed by source, so changing theme or page starts the right clip from its start.
        <video
          key={video}
          src={video}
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
      ) : (
        <img src={source.poster} alt="" className="size-full object-cover" />
      )}
    </div>
  );
}
