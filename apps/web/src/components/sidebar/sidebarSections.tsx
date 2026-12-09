import { CalendarClockIcon, ChartNoAxesColumnIcon, SettingsIcon } from "lucide-react";
import type { ComponentType } from "react";
import { useGT } from "gt-react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { useSidebarMobile } from "../ui/sidebar";
import { isAppModalPage, isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";

export type SidebarSectionKey = "settings" | "pullRequests" | "issues" | "usage" | "scheduledTasks";

export interface SidebarSection {
  readonly key: SidebarSectionKey;
  readonly label: string;
  readonly Icon: ComponentType<{ className?: string }>;
  readonly active: boolean;
  readonly onClick: () => void;
}

/**
 * The sections both the sidebar's bottom bar and the icon rail offer, in bottom-bar order.
 * From the rail, Scheduled tasks opens its own page so its list can take the sidebar.
 */
export function useSidebarSections({ rail = false }: { readonly rail?: boolean } = {}) {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const pathname = useLocation({ select: (location) => location.pathname });
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const go = (navigation: () => unknown) => () => {
    if (isMobile) setOpenMobile(false);
    void navigation();
  };

  const sections: SidebarSection[] = [
    {
      key: "settings",
      label: gt`Settings`,
      Icon: SettingsIcon,
      active: false,
      onClick: go(() => navigate({ to: "/settings" })),
    },
  ];
  if (pullRequestsSupported && !hiddenEntries.includes("pullRequests")) {
    sections.push({
      key: "pullRequests",
      label: gt`Pull requests`,
      Icon: PullRequestGlyph.pullRequest,
      active: pathname === "/pull-requests",
      onClick: go(() =>
        navigate({ to: "/pull-requests", search: readPullRequestListPreferences() }),
      ),
    });
  }
  if (issuesSupported && !hiddenEntries.includes("issues")) {
    sections.push({
      key: "issues",
      label: gt({ context: "sidebar link to the list of issues" })`Issues`,
      Icon: IssueGlyph.issue,
      active: pathname === "/issues",
      onClick: go(() => navigate({ to: "/issues", search: readIssueListPreferences() })),
    });
  }
  if (!hiddenEntries.includes("usage")) {
    sections.push({
      key: "usage",
      label: gt`Usage`,
      Icon: ChartNoAxesColumnIcon,
      active: false,
      onClick: go(() => navigate({ to: "/usage" })),
    });
  }
  if (!hiddenEntries.includes("scheduledTasks")) {
    sections.push({
      key: "scheduledTasks",
      label: gt`Scheduled tasks`,
      Icon: CalendarClockIcon,
      active: pathname === "/scheduled-tasks",
      onClick: go(() => navigate({ to: rail ? "/scheduled-tasks" : "/settings/scheduled-tasks" })),
    });
  }

  return {
    sections,
    isOnUtilityPage: isSidebarUtilityPage(pathname),
    threadsActive: !isSidebarUtilityPage(pathname) && !isAppModalPage(pathname),
    goToThreads: go(navigateToMainApp),
  };
}
