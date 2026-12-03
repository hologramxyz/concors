import { useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import type { Channel } from "@concors/api-client";
import { api } from "@/auth/api";
import { claimNotification, getNotificationPreferences } from "@/notifications/preferences";
import { desktopNotice } from "@/notifications/platform";
import { playAgentSound } from "@/notifications/sound";
import { useDirectMessages } from "@/direct-messages/use-direct-messages";
import { channelAlerts } from "./alerts";
import { ChannelStore } from "./store";
import { ChannelsContext } from "./use-channels";

/** Polls the team's channels, inside the direct messages provider, which names the team. */
export function ChannelsProvider({
  selectedId,
  onSelect,
  browsing,
  onBrowse,
  alerts = true,
  children,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
  browsing: boolean;
  onBrowse: () => void;
  /** Sounds and desktop notifications; the phone gets a push instead. */
  alerts?: boolean;
  children: ReactNode;
}) {
  const dms = useDirectMessages();
  const teamId = dms?.team.id;
  const meId = dms?.me.id;
  const meName = dms?.me.name;
  const store = useMemo(
    () => (teamId && meId ? new ChannelStore(api, teamId, { id: meId, name: meName ?? "" }) : null),
    // A new store per person and team; nothing of one leaks into the other.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [teamId, meId],
  );
  useEffect(() => {
    if (!store) return;
    store.start();
    return () => store.stop();
  }, [store]);
  useChannelAlerts({ store, userId: meId, selectedId, onSelect, enabled: alerts });
  const value = useMemo(
    () =>
      store && dms
        ? {
            store,
            team: dms.team,
            me: dms.me,
            machineId: dms.machineId,
            selectedId,
            onSelect,
            browsing,
            onBrowse,
          }
        : null,
    [store, dms, selectedId, onSelect, browsing, onBrowse],
  );
  return <ChannelsContext value={value}>{children}</ChannelsContext>;
}

function windowInFront() {
  return document.visibilityState === "visible" && document.hasFocus();
}

/**
 * Sounds and desktop notifications for channel messages that alert the reader (alerts.ts). Every
 * window polls, so each alert is claimed first and only one window gives it; a channel's
 * notification is taken down once it is read.
 */
function useChannelAlerts({
  store,
  userId,
  selectedId,
  onSelect,
  enabled,
}: {
  store: ChannelStore | null;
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
    let previous: readonly Channel[] | null = null;
    const alerted = new Map<string, number>();
    const shown = new Map<string, () => void>();
    const take = (id: string) => {
      shown.get(id)?.();
      shown.delete(id);
    };
    const update = () => {
      const snapshot = store.getSnapshot();
      if (!snapshot.loaded || snapshot.error) return;
      const next = snapshot.channels;
      if (next === previous) return;
      for (const channel of next) if (!channel.alert) take(channel.id);
      if (previous === null) {
        previous = next;
        return;
      }
      const alerts = channelAlerts(previous, next, alerted, Date.now());
      previous = next;
      for (const alert of alerts) {
        if (windowInFront() && selected.current === alert.conversationId) continue;
        alerted.set(alert.conversationId, Date.now());
        void claimNotification(`channels:${userId}`, alert.key)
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
