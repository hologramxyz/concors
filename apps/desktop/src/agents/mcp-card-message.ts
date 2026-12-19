// A card proposes a user message. Only a decision in the host can send it. A second
// request cannot replace the text under review or reuse the previous approval.
export interface CardMessage {
  text: string;
  decide: (send: boolean) => void;
}

export function cardMessages(
  show: (message: CardMessage | null) => void,
  send: (text: string) => Promise<unknown>,
) {
  let active: CardMessage | null = null;
  let closed = false;
  return {
    request(text: string, signal: AbortSignal): Promise<{ isError?: boolean }> {
      if (closed || signal.aborted || active || !text.trim())
        return Promise.resolve({ isError: true });
      return new Promise((resolve) => {
        const cancel = () => decide(false);
        function decide(approved: boolean) {
          if (active?.decide !== decide) return;
          signal.removeEventListener("abort", cancel);
          active = null;
          show(null);
          if (!approved) return resolve({ isError: true });
          void send(text).then(
            () => resolve({}),
            () => resolve({ isError: true }),
          );
        }
        active = { text, decide };
        signal.addEventListener("abort", cancel, { once: true });
        show(active);
      });
    },
    close() {
      closed = true;
      active?.decide(false);
    },
  };
}
