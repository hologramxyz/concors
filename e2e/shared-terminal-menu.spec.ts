import { expect, test } from "@playwright/test";
import { TeamMachine, TONG, addProject, chatIn, guest } from "./support/team-machine.ts";

test("the New tab menu offers Terminal only to Admin and Owner", async ({ browser }) => {
  const machine = new TeamMachine();
  await machine.start();
  const owner = await machine.connect();
  try {
    const projectId = await addProject(owner, machine.directory, "Release workspace");
    await chatIn(owner, projectId, "Launch day");
    for (const role of ["watch", "steer", "admin", "owner"] as const) {
      const identity =
        role === "owner" ? TONG : guest(`test-${role}`, role, [{ p: projectId, r: role }]);
      const { context, page } = await machine.person(browser, identity, { projectId });
      try {
        await page.getByRole("navigation", { name: "Primary" }).getByText("Launch day").click();
        await page.getByRole("button", { name: "New tab options" }).click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        await expect(menu.getByRole("menuitem", { name: "New chat", exact: true })).toBeVisible();
        const terminal = menu.getByRole("menuitem", { name: "Terminal", exact: true });
        if (role === "admin" || role === "owner") {
          await expect(terminal).toBeEnabled();
        } else {
          await expect(terminal).toHaveCount(0);
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    owner.disconnect();
    await machine.stop();
  }
});
