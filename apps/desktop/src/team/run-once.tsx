import { useEffect, useRef } from "react";

/** Does something once when shown, such as leaving for where the chat opens instead. */
export function RunOnce({ run }: { run: () => void }) {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    run();
  });
  return null;
}
