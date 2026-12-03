import { describe, expect, it } from "vitest";
import {
  NotificationDeduplicator,
  conversationHref,
  dmNotificationTarget,
  notificationTarget,
  sessionHref,
} from "./notifications.ts";
const id = "11111111-1111-4111-8111-111111111111";
const target = {
  version: 1,
  eventId: id,
  userId: "alice",
  machineId: "machine/with spaces",
  projectId: id,
  sessionId: id,
};
describe("notification navigation", () => {
  it("rejects malformed payloads, arbitrary URLs, and another account's notification", () => {
    expect(notificationTarget({ url: "https://evil.example" }, "alice")).toBeNull();
    expect(notificationTarget(target, "bob")).toBeNull();
    expect(notificationTarget({ ...target, sessionId: "../settings" }, "alice")).toBeNull();
  });
  it("constructs an internal route from validated, encoded identities", () => {
    const parsed = notificationTarget(target, "alice");
    expect(parsed).not.toBeNull();
    expect(sessionHref(parsed!)).toContain("machineId=machine%2Fwith+spaces");
  });
  it("opens a direct message conversation only for its own reader", () => {
    const dm = {
      version: 1,
      kind: "dm",
      eventId: id,
      userId: "alice",
      organizationId: "team one",
      conversationId: "c/1",
    };
    expect(dmNotificationTarget(dm, "bob")).toBeNull();
    expect(dmNotificationTarget({ ...dm, kind: "url" }, "alice")).toBeNull();
    // An agent notification is not a conversation, nor the other way round.
    expect(dmNotificationTarget(target, "alice")).toBeNull();
    expect(notificationTarget(dm, "alice")).toBeNull();
    const parsed = dmNotificationTarget(dm, "alice");
    expect(conversationHref(parsed!)).toBe("/session?organizationId=team+one&conversationId=c%2F1");
  });
  it("opens the channel a channel message alerted about", () => {
    const channel = {
      version: 1,
      kind: "channel",
      eventId: id,
      userId: "alice",
      organizationId: "team",
      conversationId: "ch1",
      threadId: "m1",
    };
    const parsed = dmNotificationTarget(channel, "alice");
    expect(parsed).toMatchObject({ kind: "channel", threadId: "m1" });
    expect(conversationHref(parsed!)).toBe("/session?organizationId=team&channelId=ch1");
  });
  it("deduplicates delivery without growing forever", () => {
    const seen = new NotificationDeduplicator();
    expect(seen.accept("first")).toBe(true);
    expect(seen.accept("first")).toBe(false);
    for (let i = 0; i < 128; i++) seen.accept(String(i));
    expect(seen.accept("first")).toBe(true);
  });
});
