import { expect, it, vi } from "vitest";
import { cardMessages, type CardMessage } from "./mcp-card-message";

function setup() {
  const show = vi.fn<(message: CardMessage | null) => void>();
  const send = vi.fn(async (_text: string) => ({}));
  const messages = cardMessages(show, send);
  const controller = new AbortController();
  const request = (text: string) => messages.request(text, controller.signal);
  const displayed = () => show.mock.calls.at(-1)?.[0];
  return { send, messages, controller, request, displayed };
}

it("sends exactly the message reviewed in the host once", async () => {
  const { send, request, displayed } = setup();
  const result = request("First draft");
  const proposal = displayed()!;
  expect(proposal.text).toBe("First draft");
  expect(await request("Changed")).toEqual({ isError: true });
  expect(send).not.toHaveBeenCalled();
  proposal.decide(true);
  const next = request("New draft");
  proposal.decide(true);
  expect(await result).toEqual({});
  expect(send.mock.calls).toEqual([["First draft"]]);
  displayed()!.decide(false);
  expect(await next).toEqual({ isError: true });
  expect(send).toHaveBeenCalledTimes(1);
});
it("drops requests on disconnect or cancellation", async () => {
  for (const closing of [true, false]) {
    const { messages, request, controller, displayed, send } = setup();
    const result = request("Hello");
    const proposal = displayed()!;
    if (closing) messages.close();
    else controller.abort();
    expect(await result).toEqual({ isError: true });
    expect(displayed()).toBeNull();
    proposal.decide(true);
    expect(send).not.toHaveBeenCalled();
  }
});
