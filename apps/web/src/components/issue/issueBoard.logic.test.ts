import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { EnvironmentId, ProjectId, type IssueState } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  boardCardKey,
  boardEntries,
  boardSite,
  moveColumn,
  placeColumns,
  settledMoves,
  type PendingMove,
} from "./issueBoard.logic";

const open = (name: string): IssueState => ({ category: "open", name });
const closed = (name: string): IssueState => ({ category: "closed", name });

const issue = (key: string, state: IssueState, site = "acme.atlassian.net") =>
  ({
    environmentId: EnvironmentId.make("laptop"),
    projectId: ProjectId.make("web"),
    projectTitle: "web",
    tracker: "jira",
    host: "atlassian.net",
    scope: "ENG",
    key,
    displayKey: key,
    title: key,
    url: `https://${site}/browse/${key}`,
    author: null,
    state,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    closedAt: null,
    assignees: [],
    labels: [],
    commentCount: 0,
  }) as unknown as EnvironmentIssueEntry;

const names = (columns: ReadonlyArray<{ readonly name: string }>) =>
  columns.map((column) => column.name);

describe("placeColumns", () => {
  it("puts open statuses before finished ones and keeps existing columns in place", () => {
    const first = placeColumns([], [closed("Done"), open("To Do")], [], []);
    expect(names(first)).toEqual(["To Do", "Done"]);
    // Done has no cards any more, and still keeps its place as a finished column.
    expect(names(placeColumns(first, [open("In Progress")], [], []))).toEqual([
      "To Do",
      "In Progress",
      "Done",
    ]);
    expect(placeColumns(first, [open("To Do")], [], [])).toBe(first);
  });

  it("follows the saved order, then Jira's order, for statuses new to the board", () => {
    const saved = ["Done", "To Do"];
    expect(names(placeColumns([], [open("To Do"), closed("Done")], saved, []))).toEqual([
      "Done",
      "To Do",
    ]);
    const hints = [open("To Do"), open("In Review"), closed("Done")];
    expect(names(placeColumns([open("To Do"), closed("Done")], [], [], hints))).toEqual([
      "To Do",
      "In Review",
      "Done",
    ]);
  });

  it("keeps status names exact", () => {
    expect(names(placeColumns([], [open("In Progress"), open("In progress")], [], []))).toEqual([
      "In Progress",
      "In progress",
    ]);
  });
});

describe("moveColumn", () => {
  it("moves within bounds", () => {
    const columns = [open("A"), open("B"), open("C")];
    expect(names(moveColumn(columns, "A", 1))).toEqual(["B", "A", "C"]);
    expect(moveColumn(columns, "C", 5)).toBe(columns);
  });
});

describe("pending moves", () => {
  const card = issue("ENG-29", open("In Progress"));
  const key = boardCardKey(card);

  it("shows an in-flight move even when a refresh drops the card", () => {
    const pending = new Map<string, PendingMove>([
      [key, { entry: card, target: open("In Review"), landed: null }],
    ]);
    expect(boardEntries([card], pending).map((entry) => entry.state.name)).toEqual(["In Review"]);
    expect(boardEntries([], pending).map((entry) => entry.state.name)).toEqual(["In Review"]);
    expect(settledMoves(pending, [])).toEqual([]);
  });

  it("shows where the issue landed and settles once the list agrees or drops it", () => {
    const pending = new Map<string, PendingMove>([
      [key, { entry: card, target: open("In Review"), landed: open("QA") }],
    ]);
    expect(boardEntries([card], pending).map((entry) => entry.state.name)).toEqual(["QA"]);
    expect(settledMoves(pending, [card])).toEqual([]);
    expect(settledMoves(pending, [issue("ENG-29", open("QA"))])).toEqual([key]);
    // Moved to a finished status while the list shows open issues only.
    expect(settledMoves(pending, [])).toEqual([key]);
  });
});

describe("boardSite", () => {
  it("names the site most cards live on", () => {
    expect(
      boardSite([
        issue("A-1", open("To Do"), "one.atlassian.net"),
        issue("B-1", open("To Do"), "two.atlassian.net"),
        issue("B-2", open("To Do"), "two.atlassian.net"),
      ]),
    ).toBe("two.atlassian.net");
  });
});
