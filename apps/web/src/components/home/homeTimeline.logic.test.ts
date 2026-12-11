import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { homeActivity, localDay } from "./homeTimeline.logic";

const environmentId = EnvironmentId.make("local");
const now = new Date(2026, 11, 10, 12, 0).getTime();
const at = (hour: number, dayOffset = 0) =>
  new Date(2026, 11, 10 - dayOffset, hour, 0).toISOString();

function shell(id: string, overrides: Partial<Parameters<typeof homeActivity>[0][number]> = {}) {
  return {
    id: ThreadId.make(id),
    environmentId,
    projectId: ProjectId.make("project"),
    title: id,
    createdAt: at(1, 3),
    updatedAt: at(1, 3),
    archivedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    latestRun: null,
    runtime: null,
    ...overrides,
  };
}

const task: ScheduledTask = {
  id: ScheduledTaskId.make("audit"),
  title: "Nightly audit",
  prompt: "Audit dependencies",
  enabled: true,
  schedule: { type: "fixed_time", timeOfDay: "02:00" },
  projectId: ProjectId.make("project"),
  threadId: ThreadId.make("audit-thread"),
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "web",
  createdAt: at(1, 9),
  updatedAt: at(1, 9),
  nextRunAt: null,
  lastRunAt: at(2),
  lastRunStatus: "failed",
  lastRunError: "Quota exceeded",
  runCount: 3,
};

describe("home timeline", () => {
  const shells = [
    shell("new work", { createdAt: at(9) }),
    shell("gauge", {
      createdAt: at(6),
      latestRun: { status: "completed", startedAt: at(6), completedAt: at(11) },
    }),
    shell("audit-thread", {
      latestRun: { status: "failed", startedAt: at(2), completedAt: at(2) },
    }),
    shell("auth", { hasPendingUserInput: true, pendingUserInputAt: at(10) }),
    shell("docs", {
      latestRun: { status: "completed", startedAt: at(17, 1), completedAt: at(18, 1) },
    }),
    shell("old", { archivedAt: at(1), createdAt: at(8) }),
    shell("broken", {
      latestRun: { status: "failed", startedAt: at(4, 1), completedAt: at(5) },
      runtime: { lastError: "Provider crashed" },
    }),
  ];
  const tasks = [{ environmentId, task }];

  it("shows each thread once at its latest state, folds task threads in, and skips archived ones", () => {
    expect(
      homeActivity(shells, tasks, localDay(now, 0)).map((row) => [
        row.state,
        row.title,
        row.detail,
      ]),
    ).toEqual([
      ["finished", "gauge", null],
      ["waiting", "auth", null],
      ["started", "new work", null],
      ["failed", "broken", "Provider crashed"],
      ["failed", "Nightly audit", "Quota exceeded"],
    ]);
    expect(homeActivity(shells, tasks, localDay(now, 1)).map((row) => row.title)).toEqual([
      "docs",
      "broken",
    ]);
  });
});
