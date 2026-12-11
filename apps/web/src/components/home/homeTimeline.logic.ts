import type {
  EnvironmentThreadShell,
  ThreadRunSummary,
  ThreadRuntimeSummary,
} from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  ProjectId,
  ScheduledTask,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts";

export type HomeActivityState = "waiting" | "failed" | "working" | "finished" | "started";

export interface HomeActivity {
  readonly state: HomeActivityState;
  readonly at: number;
  readonly title: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly threadId: ThreadId | null;
  readonly taskId: ScheduledTaskId | null;
  readonly detail: string | null;
}

type TimelineShell = Pick<
  EnvironmentThreadShell,
  | "id"
  | "environmentId"
  | "projectId"
  | "title"
  | "createdAt"
  | "updatedAt"
  | "archivedAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingUserInputAt"
> & {
  readonly latestRun: Pick<ThreadRunSummary, "status" | "startedAt" | "completedAt"> | null;
  readonly runtime: Pick<ThreadRuntimeSummary, "lastError"> | null;
};

const OPEN_RUN = new Set(["preparing", "queued", "starting", "running", "waiting"]);

/**
 * One row per thread or scheduled task touched during the day, showing where it stands now.
 * A task's own thread is folded into the task's row.
 */
export function homeActivity(
  shells: ReadonlyArray<TimelineShell>,
  tasks: ReadonlyArray<{ readonly environmentId: EnvironmentId; readonly task: ScheduledTask }>,
  day: { readonly start: number; readonly end: number },
): HomeActivity[] {
  const rows: HomeActivity[] = [];
  const inDay = (iso: string | null | undefined) => {
    const at = iso ? Date.parse(iso) : Number.NaN;
    return at >= day.start && at < day.end ? at : null;
  };
  const latest = (...isos: Array<string | null | undefined>) =>
    isos.reduce<number | null>((max, iso) => {
      const at = inDay(iso);
      return at !== null && (max === null || at > max) ? at : max;
    }, null);

  const taskThreads = new Set(tasks.flatMap(({ task }) => (task.threadId ? [task.threadId] : [])));
  for (const shell of shells) {
    if (shell.archivedAt !== null || taskThreads.has(shell.id)) continue;
    const run = shell.latestRun;
    const waiting = shell.hasPendingApprovals || shell.hasPendingUserInput;
    const at = latest(
      shell.createdAt,
      run?.startedAt,
      run?.completedAt,
      waiting ? (shell.pendingUserInputAt ?? shell.updatedAt) : null,
    );
    if (at === null) continue;
    const state: HomeActivityState = waiting
      ? "waiting"
      : run?.status === "failed"
        ? "failed"
        : run && OPEN_RUN.has(run.status)
          ? "working"
          : run?.status === "completed"
            ? "finished"
            : "started";
    rows.push({
      state,
      at,
      title: shell.title,
      environmentId: shell.environmentId,
      projectId: shell.projectId,
      threadId: shell.id,
      taskId: null,
      detail: state === "failed" ? (shell.runtime?.lastError ?? null) : null,
    });
  }
  for (const { environmentId, task } of tasks) {
    const at = inDay(task.lastRunAt);
    if (at === null) continue;
    const state: HomeActivityState =
      task.lastRunStatus === "failed"
        ? "failed"
        : task.lastRunStatus === "running"
          ? "working"
          : "finished";
    rows.push({
      state,
      at,
      title: task.title,
      environmentId,
      projectId: task.projectId,
      threadId: task.threadId,
      taskId: task.id,
      detail: state === "failed" ? task.lastRunError : null,
    });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/** Local midnight-to-midnight bounds for today (offset 0) or an earlier day. */
export function localDay(nowMs: number, offset: number): { start: number; end: number } {
  const start = new Date(nowMs);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - offset);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: start.getTime(), end: end.getTime() };
}
