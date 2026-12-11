import { createContext, use, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { isIssueBoard } from "../issue/issueBoard.logic";

export type SidebarOwner = "pullRequests" | "issues" | "scheduledTasks";

/**
 * The page that draws its own list in the sidebar while the icon rail shows, or
 * `fullWidth` when the page wants no sidebar at all (Home, the issue board).
 */
export function sidebarOwnerFor(
  pathname: string,
  search: { readonly layout?: unknown; readonly host?: unknown },
): SidebarOwner | "fullWidth" | null {
  if (pathname === "/home") return "fullWidth";
  if (pathname === "/pull-requests") return "pullRequests";
  if (pathname === "/scheduled-tasks") return "scheduledTasks";
  if (pathname === "/issues") return isIssueBoard(search) ? "fullWidth" : "issues";
  return null;
}

export const SidebarSlotContext = createContext<{
  readonly owner: SidebarOwner | null;
  readonly element: HTMLElement | null;
}>({ owner: null, element: null });

/** True while the icon rail shows; it then holds the update button instead of the bottom bar. */
export const AppRailShownContext = createContext(false);

/** True while `owner` holds the sidebar; its list then renders through `SidebarPortal`. */
export function useOwnsSidebar(owner: SidebarOwner): boolean {
  return use(SidebarSlotContext).owner === owner;
}

/** Draws into the sidebar slot once it exists, so the list never flashes in the main area. */
export function SidebarPortal({ children }: { readonly children: ReactNode }) {
  const { element } = use(SidebarSlotContext);
  return element === null ? null : createPortal(children, element);
}
