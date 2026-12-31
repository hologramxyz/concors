import { expect, it } from "vitest";
import { firstUnread, readOnArrival } from "./new-line";

const at = (minute: number) => `2026-12-29T10:${String(minute).padStart(2, "0")}:00.000Z`;
const message = (minute: number, userId: string | null = "sam") => ({
  id: "m" + minute,
  createdAt: at(minute),
  userId,
});

it("starts at the first message by someone else that was not read", () => {
  const messages = [message(1), message(2, "me"), message(3), message(4)];
  expect(firstUnread(messages, at(1), "me")?.id).toBe("m3");
  expect(firstUnread(messages, at(4), "me")).toBeUndefined();
  expect(firstUnread(messages, undefined, "me")).toBeUndefined();
});

it("reads a message as it arrives, such as a bot's reply", () => {
  const messages = [message(1), message(2, "me"), message(3, null)];
  const read = readOnArrival(messages, at(1), "me", at(2));
  expect(firstUnread(messages, read, "me")).toBeUndefined();
});

it("keeps the line over what was unread before, when more arrives", () => {
  const messages = [message(1), message(2), message(3)];
  const read = readOnArrival(messages, at(1), "me", at(2));
  expect(firstUnread(messages, read, "me")?.id).toBe("m2");
});

it("reads the first message of an empty channel", () => {
  expect(readOnArrival([message(5)], at(1), "me", null)).toBe(at(5));
});
