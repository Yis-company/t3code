import { useGT } from "gt-react";
import { HouseIcon, MessagesSquareIcon } from "lucide-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import type { ComponentType } from "react";

import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { SidebarStageBackdrop, useSidebarStageBackdropVariant } from "../SidebarStageBackdrop";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, useSidebar } from "../ui/sidebar";
import { type SidebarSection, type SidebarSectionKey, useSidebarSections } from "./sidebarSections";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import { UsageGauge } from "./UsageGauge";

export const APP_RAIL_WIDTH = 44;

const SIDEBAR_SECTIONS = new Set<SidebarSectionKey>(["pullRequests", "issues", "scheduledTasks"]);

function RailButton({
  label,
  Icon,
  active,
  onClick,
}: {
  readonly label: string;
  readonly Icon: ComponentType<{ className?: string }>;
  readonly active: boolean;
  readonly onClick: () => void;
}) {
  return (
    <SharedTooltipTrigger
      side="right"
      label={label}
      render={
        <SidebarMenuButton
          size="icon"
          isActive={active}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          onClick={onClick}
        />
      }
    >
      <Icon className="size-4" />
    </SharedTooltipTrigger>
  );
}

export function AppIconRail({ isElectron }: { readonly isElectron: boolean }) {
  const gt = useGT();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const backdropVariant = useSidebarStageBackdropVariant(environmentIdentificationMode);
  const navigate = useNavigate();
  const homeActive = useLocation({ select: (location) => location.pathname === "/home" });
  const { sections, threadsActive, goToThreads } = useSidebarSections({ rail: true });
  const { open: sidebarOpen, setOpen: setSidebarOpen } = useSidebar();
  // These sections draw their list in the sidebar, so their icon reveals a collapsed one,
  // and the current section's icon keeps its selection instead of reloading the list.
  const openInSidebar = (section: SidebarSection) => () => {
    if (!sidebarOpen) setSidebarOpen(true);
    if (!section.active) section.onClick();
  };
  const railButton = (section: SidebarSection) =>
    section.key === "usage" ? (
      <UsageGauge key={section.key} onOpenUsage={section.onClick} />
    ) : (
      <RailButton
        key={section.key}
        label={section.label}
        Icon={section.Icon}
        active={section.active}
        onClick={SIDEBAR_SECTIONS.has(section.key) ? openInSidebar(section) : section.onClick}
      />
    );
  const pinnedToBottom = (section: SidebarSection) =>
    section.key === "usage" || section.key === "settings";

  return (
    <nav
      aria-label={gt`App sections`}
      className="sticky top-0 z-20 flex h-dvh w-(--app-rail-width) shrink-0 flex-col overflow-hidden bg-sidebar surface-grain"
    >
      {/* Continues the sidebar header's art across the rail; a collapsed sidebar leaves a plain rail. */}
      {backdropVariant ? (
        <div className="[[data-sidebar-state=collapsed]_&]:hidden">
          <SidebarStageBackdrop variant={backdropVariant} />
        </div>
      ) : null}
      {/* With the sidebar collapsed, the title bar keeps the chat's color across the rail. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 hidden bg-linear-to-b from-background from-35% to-transparent [[data-sidebar-state=collapsed]_&]:block"
        style={{
          height: "calc(var(--workspace-controls-top) + var(--workspace-topbar-height) + 5rem)",
        }}
      />
      {/* Divider against the sidebar or chat, starting as far below the window buttons as they sit from the top. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-px"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, transparent calc(var(--workspace-controls-top) + var(--workspace-topbar-height)), var(--color-border) calc(var(--workspace-controls-top) + var(--workspace-topbar-height) + 0.75rem))",
        }}
      />
      <div
        className={cn("relative shrink-0", isElectron && "drag-region")}
        style={{ height: "calc(var(--workspace-controls-top) + var(--workspace-topbar-height))" }}
      />
      <div className="relative flex min-h-0 flex-1 flex-col items-center gap-1 pt-2 pb-2">
        <RailButton
          label={gt`Home`}
          Icon={HouseIcon}
          active={homeActive}
          onClick={() => void navigate({ to: "/home" })}
        />
        <RailButton
          label={gt`Threads`}
          Icon={MessagesSquareIcon}
          active={threadsActive}
          onClick={goToThreads}
        />
        {sections.filter((section) => !pinnedToBottom(section)).map(railButton)}
        <div className="mt-auto flex flex-col items-center gap-1">
          {sections.filter((section) => section.key === "usage").map(railButton)}
          <SidebarUpdatePill placement="rail" />
          {sections.filter((section) => section.key === "settings").map(railButton)}
        </div>
      </div>
    </nav>
  );
}
