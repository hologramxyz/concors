import { expect, test } from "@playwright/test";
import { TeamMachine, TONG, addProject, guest } from "./support/team-machine.ts";

test("only Admin and Owner can rename a shared workspace from the sidebar", async ({ browser }) => {
  const machine = new TeamMachine();
  await machine.start();
  const owner = await machine.connect();
  try {
    const name = "Release workspace";
    const projectId = await addProject(owner, machine.directory, name);
    for (const role of ["watch", "steer", "admin", "owner"] as const) {
      const identity =
        role === "owner" ? TONG : guest(`test-${role}`, role, [{ p: projectId, r: role }]);
      const { context, page } = await machine.person(browser, identity, { projectId });
      try {
        await page.getByRole("button", { name: `Actions for ${name}` }).click();
        const rename = page.getByRole("menuitem", { name: "Rename workspace" });
        if (role === "admin" || role === "owner") {
          await expect(rename).toBeEnabled();
        } else {
          await expect(rename).toBeDisabled();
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
