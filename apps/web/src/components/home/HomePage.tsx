import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ScheduledTaskId, type ScheduledTask } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { T, useGT, useLocale, Var } from "gt-react";
import { NewspaperIcon, PencilIcon, RefreshCwIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { isElectron } from "../../env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  useAssistantMessageText,
  useProjects,
  useQuietThreadShells,
  useThreadShell,
} from "../../state/entities";
import { environmentIdsKey } from "../../state/environmentAtomList";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { buildThreadRouteParams } from "../../threadRoutes";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import { SettingsScopeProvider, useSettingsScope } from "../settings/SettingsScopeContext";
import {
  ScheduledTaskEditorDialog,
  scheduledTasksListAtom,
  useScheduledTaskActions,
  type ScheduledTaskPreset,
} from "../settings/ScheduledTasksSettings";
import { scheduledTaskRunAvailability } from "../settings/scheduledTasksSettings.logic";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  type HomeActivity,
  type HomeActivityState,
  homeActivity,
  localDay,
} from "./homeTimeline.logic";

const ALL_ENVIRONMENTS = {};

// Kept per browser, so Home works against servers that predate it.
const BriefPointer = Schema.NullOr(
  Schema.Struct({ environmentId: EnvironmentId, taskId: ScheduledTaskId }),
);

function useBriefPointer() {
  return useLocalStorage("t3code.homeBrief", null, BriefPointer);
}

const BRIEF_PRESET: ScheduledTaskPreset = {
  prompt: [
    "Write my morning brief from what happened since the last brief.",
    "Use the T3 tools: t3_thread_list with allProjects, t3_thread_read for threads that finished, failed or wait on me, list_scheduled_tasks for failed runs, and pull_request_list where a project has one.",
    "Reply in at most 150 words: one opening line, a short bulleted list that names each thread by its link, then one suggested first move.",
    "Only read. Do not edit files or start other work.",
  ].join("\n"),
  timeOfDay: "08:00",
  weekdays: new Set([1, 2, 3, 4, 5]),
  threadMode: "continue",
  workspaceMode: "root",
};

export function HomePage() {
  return (
    // The task editor reads its environment and project choices from this scope.
    <SettingsScopeProvider search={ALL_ENVIRONMENTS} onChange={() => undefined}>
      <HomePageContent />
    </SettingsScopeProvider>
  );
}

function HomePageContent() {
  const gt = useGT();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [brief] = useBriefPointer();
  const briefEnvironmentId = brief?.environmentId ?? primaryEnvironmentId;
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="relative bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Home breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">
              <T>Home</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer width="expanded">
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            {briefEnvironmentId ? <BriefCard environmentId={briefEnvironmentId} /> : null}
            <TodayTimeline />
          </div>
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

function SectionTitle({ children }: { readonly children: ReactNode }) {
  return (
    <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
      {children}
    </h2>
  );
}

function BriefCard({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [brief, setBrief] = useBriefPointer();
  const briefTaskId = brief?.environmentId === environmentId ? brief.taskId : null;
  const [listResult] = useAtomValue(scheduledTasksListAtom(environmentIdsKey([environmentId])));
  const list = listResult ? AsyncResult.getOrElse(listResult, () => null) : null;
  const task = list?.tasks.find((entry) => entry.id === briefTaskId) ?? null;
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const actions = useScheduledTaskActions();
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const threadRef = task?.threadId ? scopeThreadRef(environmentId, task.threadId) : null;
  const shell = useThreadShell(threadRef);
  const text = useAssistantMessageText(
    threadRef,
    shell?.latestRun?.assistantMessageId ?? undefined,
  );
  const provider = (
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS
  ).find((entry) => entry.instanceId === task?.modelSelection.instanceId);
  const modelName =
    provider?.models.find((model) => model.slug === task?.modelSelection.model)?.name ??
    task?.modelSelection.model;
  const writtenAt = shell?.latestRun?.completedAt ?? task?.lastRunAt ?? null;
  const running = task?.lastRunStatus === "running" || shell?.latestRun?.completedAt === null;

  const editor = editing ? (
    <ScheduledTaskEditorDialog
      initialEnvironmentId={environmentId}
      task={editing === "edit" ? task : null}
      {...(editing === "new" ? { preset: { ...BRIEF_PRESET, title: gt`Morning brief` } } : {})}
      onSaved={(savedEnvironmentId, saved) =>
        setBrief({ environmentId: savedEnvironmentId, taskId: saved.id })
      }
      onClose={() => setEditing(null)}
    />
  ) : null;

  if (list === null) {
    return (
      <section className="space-y-2">
        <SectionTitle>
          <T>Your brief</T>
        </SectionTitle>
        <p className="text-sm text-muted-foreground">
          <T>Loading…</T>
        </p>
      </section>
    );
  }

  if (task === null) {
    return (
      <section className="space-y-2">
        <SectionTitle>
          <T>Your brief</T>
        </SectionTitle>
        <div className="space-y-3 rounded-xl border border-dashed p-5">
          <NewspaperIcon className="size-5 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            <T>
              Each morning an agent reads what happened across your projects and writes a short
              summary here. It runs as a scheduled task you can change or delete at any time.
            </T>
          </p>
          <Button size="sm" disabled={!canOperate} onClick={() => setEditing("new")}>
            <T>Set up morning brief</T>
          </Button>
        </div>
        {editor}
      </section>
    );
  }

  return (
    <section className="space-y-2">
      <SectionTitle>
        <T>Your brief</T>
      </SectionTitle>
      <article className="space-y-3 rounded-xl border bg-card p-5">
        {task.lastRunStatus === "failed" && task.lastRunError ? (
          <Alert variant="error">
            <AlertDescription>{task.lastRunError}</AlertDescription>
          </Alert>
        ) : null}
        {text ? (
          <ChatMarkdown
            text={text}
            cwd={undefined}
            environmentId={environmentId}
            {...(threadRef ? { threadRef } : {})}
            isStreaming={running}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {running ? (
              <T>Writing your brief…</T>
            ) : task.nextRunAt ? (
              <T>
                Your first brief arrives{" "}
                <Var>{formatDateTimeTimestamp(task.nextRunAt, timestampFormat)}</Var>.
              </T>
            ) : (
              <T>The brief task is paused. Turn it on in Scheduled tasks.</T>
            )}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          {writtenAt && !running ? (
            <span>
              {gt`Written ${{ time: formatDateTimeTimestamp(writtenAt, timestampFormat) }} by ${{ model: modelName ?? "" }}`}
            </span>
          ) : null}
          <span className="ms-auto flex gap-1">
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={
                !canOperate ||
                actions.isPending(environmentId, task) ||
                scheduledTaskRunAvailability(task) !== "ready"
              }
              onClick={() => void actions.act(environmentId, task, "run")}
            >
              <RefreshCwIcon className="size-3" />
              <T>Write again</T>
            </Button>
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={!canOperate}
              onClick={() => setEditing("edit")}
            >
              <PencilIcon className="size-3" />
              <T>Edit</T>
            </Button>
          </span>
        </div>
      </article>
      {editor}
    </section>
  );
}

const ATTENTION = new Set<HomeActivityState>(["waiting", "failed"]);
const COLLAPSED_ROWS = 8;

function TodayTimeline() {
  const gt = useGT();
  const locale = useLocale();
  const shells = useQuietThreadShells();
  const projects = useProjects();
  const { connectedEnvironments } = useSettingsScope();
  const connectedIds = connectedEnvironments.map((entry) => entry.environmentId);
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  const tasks = connectedIds.flatMap((environmentId, index) => {
    const result = queries[index];
    const data = result ? AsyncResult.getOrElse(result, () => null) : null;
    return (data?.tasks ?? []).map((task: ScheduledTask) => ({ environmentId, task }));
  });
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const [daysAgo, setDaysAgo] = useState<0 | 1>(0);
  const [expanded, setExpanded] = useState(false);
  const rows = homeActivity(shells, tasks, localDay(nowMs, daysAgo));
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const projectTitles = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );
  const hourFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const stateLabels: Record<HomeActivityState, string> = {
    waiting: gt({ context: "timeline: an agent waits for the user" })`Needs you`,
    failed: gt({ context: "timeline: an agent run failed" })`Failed`,
    working: gt({ context: "timeline: an agent is running" })`Working`,
    finished: gt({ context: "timeline: an agent finished its run" })`Finished`,
    started: gt({ context: "timeline: a thread was created" })`Started`,
  };
  const pickDay = (offset: 0 | 1) => {
    setDaysAgo(offset);
    setExpanded(false);
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <SectionTitle>{daysAgo === 0 ? <T>Today</T> : <T>Yesterday</T>}</SectionTitle>
        <div className="flex gap-1" role="group" aria-label={gt`Day`}>
          {([0, 1] as const).map((offset) => (
            <Button
              key={offset}
              size="xs"
              variant={daysAgo === offset ? "secondary" : "ghost-muted"}
              aria-pressed={daysAgo === offset}
              onClick={() => pickDay(offset)}
            >
              {offset === 0 ? <T>Today</T> : <T>Yesterday</T>}
            </Button>
          ))}
        </div>
      </div>
      <div className="rounded-xl border bg-card p-1">
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {daysAgo === 0 ? <T>Nothing has happened yet today.</T> : <T>Nothing happened.</T>}
          </p>
        ) : (
          <ol>
            {shown.map((row) => (
              <li key={`${row.environmentId}:${row.taskId ?? row.threadId}`}>
                <ActivityLink row={row}>
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{row.title}</span>
                    <time className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {hourFormat.format(row.at)}
                    </time>
                  </span>
                  <span className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
                    <span
                      className={cn(
                        "shrink-0",
                        ATTENTION.has(row.state) && "font-medium text-destructive",
                      )}
                    >
                      {stateLabels[row.state]}
                    </span>
                    <span aria-hidden>·</span>
                    <span className="truncate">
                      {row.detail ??
                        (row.projectId
                          ? projectTitles.get(`${row.environmentId}:${row.projectId}`)
                          : null) ??
                        (row.taskId ? gt`Scheduled task` : "")}
                    </span>
                  </span>
                </ActivityLink>
              </li>
            ))}
          </ol>
        )}
        {rows.length > COLLAPSED_ROWS ? (
          <Button
            size="xs"
            variant="ghost-muted"
            className="m-1"
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? <T>Show less</T> : gt`Show all ${{ count: rows.length }}`}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function ActivityLink({
  row,
  children,
}: {
  readonly row: HomeActivity;
  readonly children: ReactNode;
}) {
  const className =
    "block space-y-0.5 rounded-lg px-3 py-2 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none";
  if (row.threadId) {
    return (
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(scopeThreadRef(row.environmentId, row.threadId))}
        className={className}
      >
        {children}
      </Link>
    );
  }
  if (row.taskId) {
    return (
      <Link
        to="/scheduled-tasks"
        search={{ environmentId: row.environmentId, taskId: row.taskId }}
        className={className}
      >
        {children}
      </Link>
    );
  }
  return <span className={className}>{children}</span>;
}
