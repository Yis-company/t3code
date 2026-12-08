import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { SidebarNavigationSettings } from "./SidebarNavigationSettings";

const STORAGE_KEY = "t3code.hiddenNavigationEntries";

function withCleanHiddenEntries(): Disposable {
  localStorage.removeItem(STORAGE_KEY);
  return {
    [Symbol.dispose]() {
      localStorage.removeItem(STORAGE_KEY);
    },
  };
}

describe("SidebarNavigationSettings", () => {
  it("toggles entries from the menu and resets hidden entries", async () => {
    using _cleanup = withCleanHiddenEntries();
    await page.viewport(900, 600);
    await using screen = await render(<SidebarNavigationSettings />);

    const trigger = screen.getByRole("button", { name: "Navigation entries: 4 of 4 on" });
    await expect.element(trigger).toBeVisible();
    await userEvent.click(trigger);

    const issuesItem = page.getByRole("menuitemcheckbox", { name: "Issues" });
    await expect.element(issuesItem).toHaveAttribute("aria-checked", "true");
    await userEvent.click(issuesItem);
    await expect.element(issuesItem).toHaveAttribute("aria-checked", "false");

    await expect
      .element(screen.getByRole("button", { name: "Navigation entries: 3 of 4 on" }))
      .toBeVisible();

    await userEvent.keyboard("{Escape}");
    const resetButton = screen.getByRole("button", { name: "Show all navigation entries" });
    await expect.element(resetButton).toBeVisible();
    await userEvent.click(resetButton);

    await expect
      .element(screen.getByRole("button", { name: "Navigation entries: 4 of 4 on" }))
      .toBeVisible();
    await expect.element(resetButton).not.toBeInTheDocument();
  });

  it("keeps each hidden entry across a reload", async () => {
    using _cleanup = withCleanHiddenEntries();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["issues"]));
    await page.viewport(900, 600);

    {
      await using screen = await render(<SidebarNavigationSettings />);
      await userEvent.click(screen.getByRole("button", { name: "Navigation entries: 3 of 4 on" }));
      await userEvent.click(page.getByRole("menuitemcheckbox", { name: "Scheduled tasks" }));
      await expect
        .element(screen.getByRole("button", { name: "Navigation entries: 2 of 4 on" }))
        .toBeVisible();
    }

    await using screen = await render(<SidebarNavigationSettings />);
    await userEvent.click(screen.getByRole("button", { name: "Navigation entries: 2 of 4 on" }));
    const scheduledTasksItem = page.getByRole("menuitemcheckbox", { name: "Scheduled tasks" });
    await expect.element(scheduledTasksItem).toHaveAttribute("aria-checked", "false");
    await userEvent.click(scheduledTasksItem);
    await expect.element(scheduledTasksItem).toHaveAttribute("aria-checked", "true");
    await expect
      .element(page.getByRole("menuitemcheckbox", { name: "Issues" }))
      .toHaveAttribute("aria-checked", "false");
  });
});
