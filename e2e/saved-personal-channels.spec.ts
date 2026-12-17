import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { channelKey } from "../apps/desktop/src/personal/channels";
import { expect, signedIn, test } from "./signed-in";

test("existing local channel links reopen in Personal without restoring the group creator", async ({
  page,
}) => {
  await signedIn(page);
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "saved channel", version: "0.0.0" },
  });
  const unsubscribe = connection.subscribeWorkspace(() => undefined);
  try {
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    const machine = connection.workspace?.machineId;
    if (!machine) throw new Error("Machine disconnected");
    await page.addInitScript(
      (key) => {
        localStorage.setItem(
          key,
          JSON.stringify([{ id: "archive", name: "Previous chats", sessions: [] }]),
        );
      },
      channelKey("e2e-user", machine),
    );
  } finally {
    unsubscribe();
    connection.disconnect();
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Previous chats", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit personal channel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New channel" })).toHaveCount(0);
  await expect(page.getByText("Group agent chats")).toHaveCount(0);
});
