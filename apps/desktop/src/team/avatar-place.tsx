/** Where a kept avatar sits: its node is moved in on commit, before anything is painted. */
export function AvatarPlace({ holder }: { holder: HTMLSpanElement }) {
  return (
    <span
      className="inline-flex"
      ref={(place) => {
        if (!place) return;
        place.appendChild(holder);
        return () => {
          if (holder.parentNode === place) place.removeChild(holder);
        };
      }}
    />
  );
}
