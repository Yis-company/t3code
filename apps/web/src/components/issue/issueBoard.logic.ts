import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { issueEntryKey } from "@t3tools/client-runtime/state/issues";
import type { IssueState } from "@t3tools/contracts";

/** Every Jira Cloud site lists under this one tracker host; the site itself is in issue links. */
export const JIRA_HOST = "atlassian.net";

export const isJiraHost = (host: string | undefined): boolean => host?.toLowerCase() === JIRA_HOST;

/** Board is for Jira only; any other host shows the list. */
export const isIssueBoard = (search: {
  readonly layout?: unknown;
  readonly host?: unknown;
}): boolean =>
  search.layout === "board" && typeof search.host === "string" && isJiraHost(search.host);

export const boardCardKey = (entry: EnvironmentIssueEntry): string =>
  `${entry.environmentId}:${issueEntryKey(entry)}`;

/** The site most of the cards live on, so one column order is kept per Jira site. */
export function boardSite(entries: ReadonlyArray<EnvironmentIssueEntry>): string {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const site = URL.parse(entry.url)?.hostname.toLowerCase() ?? "";
    counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [site, count] of counts) {
    if (count > bestCount) [best, bestCount] = [site, count];
  }
  return best;
}

/** A board column: a status by its exact name, with the category that places it. */
export type BoardColumn = Pick<IssueState, "name" | "category">;

/**
 * Adds statuses not yet on the board without moving existing columns. A new status goes next to
 * its neighbour in the saved order, else in Jira's own order (`hints`), else at the end of its
 * category. Returns `columns` itself when nothing is new.
 */
export function placeColumns(
  columns: ReadonlyArray<BoardColumn>,
  states: ReadonlyArray<IssueState>,
  saved: ReadonlyArray<string>,
  hints: ReadonlyArray<IssueState>,
): ReadonlyArray<BoardColumn> {
  const known = new Set(columns.map((column) => column.name));
  const incoming = new Map<string, BoardColumn>();
  for (const state of [...hints, ...states]) {
    if (!known.has(state.name) && !incoming.has(state.name))
      incoming.set(state.name, { name: state.name, category: state.category });
  }
  if (incoming.size === 0) return columns;

  const result = [...columns];
  const names = () => result.map((column) => column.name);
  const placeBy = (order: ReadonlyArray<string>, column: BoardColumn): boolean => {
    const index = order.indexOf(column.name);
    if (index === -1) return false;
    const present = names();
    const before = order.slice(0, index).findLast((other) => present.includes(other));
    const after = order.slice(index + 1).find((other) => present.includes(other));
    if (before !== undefined) result.splice(present.indexOf(before) + 1, 0, column);
    else if (after !== undefined) result.splice(present.indexOf(after), 0, column);
    return before !== undefined || after !== undefined;
  };
  const hintNames = hints.map((state) => state.name);
  // Saved names first, so a saved neighbour is on the board before the next one looks for it.
  const ordered = [...incoming.values()].toSorted((a, b) => {
    const rank = (name: string) => (saved.includes(name) ? saved.indexOf(name) : saved.length);
    return rank(a.name) - rank(b.name);
  });
  for (const column of ordered) {
    if (placeBy(saved, column) || placeBy(hintNames, column)) continue;
    const firstClosed = result.findIndex((other) => other.category === "closed");
    if (column.category === "open" && firstClosed !== -1) result.splice(firstClosed, 0, column);
    else result.push(column);
  }
  return result;
}

export function moveColumn<Column extends BoardColumn>(
  columns: ReadonlyArray<Column>,
  name: string,
  steps: number,
): ReadonlyArray<Column> {
  const from = columns.findIndex((column) => column.name === name);
  if (from === -1) return columns;
  const to = Math.max(0, Math.min(columns.length - 1, from + steps));
  if (to === from) return columns;
  const result = columns.filter((_, index) => index !== from);
  result.splice(to, 0, columns[from]!);
  return result;
}

/** A card moved on the board before the list shows it there. */
export interface PendingMove {
  readonly entry: EnvironmentIssueEntry;
  readonly target: IssueState;
  /** Where the tracker says the issue is after the change; null while the change is in flight. */
  readonly landed: IssueState | null;
}

/**
 * Moves the list no longer needs to override: the change went through and the list either shows
 * where the issue landed or no longer has the issue under its filters.
 */
export function settledMoves(
  pending: ReadonlyMap<string, PendingMove>,
  entries: ReadonlyArray<EnvironmentIssueEntry>,
): ReadonlyArray<string> {
  const byKey = new Map(entries.map((entry) => [boardCardKey(entry), entry]));
  return [...pending].flatMap(([key, move]) => {
    if (move.landed === null) return [];
    const entry = byKey.get(key);
    return entry === undefined || entry.state.name === move.landed.name ? [key] : [];
  });
}

/** The cards as the board shows them: pending moves laid over the list's own states. */
export function boardEntries(
  entries: ReadonlyArray<EnvironmentIssueEntry>,
  pending: ReadonlyMap<string, PendingMove>,
): ReadonlyArray<EnvironmentIssueEntry> {
  const listed = new Set<string>();
  const shown = entries.map((entry) => {
    const key = boardCardKey(entry);
    listed.add(key);
    const move = pending.get(key);
    return move === undefined ? entry : { ...entry, state: move.landed ?? move.target };
  });
  // A refresh mid-change can drop the card; keep it on the board until the change settles.
  for (const [key, move] of pending) {
    if (!listed.has(key) && move.landed === null) shown.push({ ...move.entry, state: move.target });
  }
  return shown;
}
