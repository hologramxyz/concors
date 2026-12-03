import { useEffect, useRef } from "react";
import type { DmConversation } from "@concors/api-client";
import { claimNotification, getNotificationPreferences } from "@/notifications/preferences";
import { desktopNotice } from "@/notifications/platform";
import { playAgentSound } from "@/notifications/sound";
import { newMessageAlerts } from "./alerts";
import type { DmStore } from "./store";

/** Whether this window is on screen with focus. */
function windowInFront() {
  return document.visibilityState === "visible" && document.hasFocus();
}

/**
 * Sounds and desktop notifications for new direct messages (see alerts.ts). Every window of the
 * app polls, so each alert is claimed first and only one window gives it. A conversation's
 * notification is taken down once it is read.
 */
export function useDmAlerts({
  store,
  userId,
  selectedId,
  onSelect,
  enabled,
}: {
  store: DmStore | null;
  userId: string | undefined;
  selectedId: string | null;
  onSelect: (id: string) => void;
  enabled: boolean;
}) {
  const selected = useRef(selectedId);
  const select = useRef(onSelect);
  useEffect(() => {
    selected.current = selectedId;
    select.current = onSelect;
  });
  useEffect(() => {
    if (!store || !userId || !enabled) return;
    let disposed = false;
    // Null until the first good read: what is there when the app opens is not news.
    let previous: readonly DmConversation[] | null = null;
    const alerted = new Map<string, number>();
    const shown = new Map<string, () => void>();
    const take = (conversationId: string) => {
      shown.get(conversationId)?.();
      shown.delete(conversationId);
    };
    const update = () => {
      const snapshot = store.getSnapshot();
      if (!snapshot.loaded || snapshot.error) return;
      const next = snapshot.conversations;
      if (next === previous) return;
      for (const conversation of next) if (!conversation.unread) take(conversation.id);
      if (previous === null) {
        previous = next;
        return;
      }
      const alerts = newMessageAlerts(previous, next, alerted, Date.now());
      previous = next;
      for (const alert of alerts) {
        // On screen: the conversation shows it, and marks it read.
        if (windowInFront() && selected.current === alert.conversationId) continue;
        alerted.set(alert.conversationId, Date.now());
        void claimNotification(`direct-messages:${userId}`, alert.key)
          .then(async (claimed) => {
            if (!claimed || disposed) return;
            const preferences = getNotificationPreferences();
            if (preferences.sound)
              void playAgentSound(alert.kind === "reply" ? "done" : "needs_input").catch(
                () => undefined,
              );
            if (!preferences.desktop) return;
            take(alert.conversationId);
            const close = await desktopNotice(
              // The system's notification needs a token of its own shape; the alert's key is not.
              { id: crypto.randomUUID(), title: alert.title, body: alert.body },
              () => {
                if (disposed) return;
                select.current(alert.conversationId);
                take(alert.conversationId);
              },
            );
            if (disposed) close();
            else shown.set(alert.conversationId, close);
          })
          // Notifications blocked: the agent alerts already say so in the sidebar.
          .catch(() => undefined);
      }
    };
    update();
    const off = store.subscribe(update);
    return () => {
      disposed = true;
      off();
      for (const close of shown.values()) close();
      shown.clear();
    };
  }, [store, userId, enabled]);
}
