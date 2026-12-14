import { expect, it, vi } from "vitest";
import { submitAgentInput } from "./submit";

function input() {
  return {
    message: "  Follow up  ",
    attachments: [{ name: "notes.txt" }],
    canSubmit: true,
    isAgentRunning: false,
    queueMessage: vi.fn(),
    submitMessage: vi.fn(async () => undefined),
    setSendError: vi.fn(),
  };
}
it("reports delivery failures to the composer", async () => {
  const options = input();
  options.submitMessage.mockRejectedValue(new Error("Connection lost"));
  expect(await submitAgentInput(options)).toBe("failed");
  expect(options.setSendError).toHaveBeenLastCalledWith("Connection lost");
});
it("queues active-turn follow-ups but dispatches explicit receipt retries immediately", async () => {
  const options = { ...input(), isAgentRunning: true };
  expect(await submitAgentInput(options)).toBe("queued");
  expect(options.queueMessage).toHaveBeenCalledWith({
    message: "Follow up",
    attachments: options.attachments,
  });
  expect(options.submitMessage).not.toHaveBeenCalled();
  expect(await submitAgentInput({ ...options, forceSend: true })).toBe("submitted");
  expect(options.submitMessage).toHaveBeenCalledOnce();
});
