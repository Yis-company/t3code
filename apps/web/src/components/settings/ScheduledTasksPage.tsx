import { useAtomValue } from "@effect/atom-react";
import { connectionStatusTitle } from "@t3tools/client-runtime/connection";
import type { EnvironmentId, ScheduledTask, ScheduledTaskId } from "@t3tools/contracts";
import { scheduledTaskThreadMode } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { T, useGT, useLocale, useMessages } from "gt-react";
import {
  CalendarClockIcon,
  CalendarIcon,
  CircleAlertIcon,
  CirclePauseIcon,
  CirclePlayIcon,
  ListIcon,
  InboxIcon,
  ListFilterIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RepeatIcon,
  Trash2Icon,
  WebhookIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { isElectron } from "../../env";
import { useClientSettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { cn } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { environmentIdsKey } from "../../state/environmentAtomList";
import { formatEnvironmentQueryError } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import { PullRequestCompactFilterMenu } from "../pullRequest/PullRequestCompactFilterMenu";
import { PullRequestSearchInput } from "../pullRequest/PullRequestListFilters";
import { SidebarListPane } from "../sidebar/SidebarListPane";
import { SidebarPortal, useOwnsSidebar } from "../sidebar/sidebarSlot";
import { Alert, AlertDescription } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { Switch } from "../ui/switch";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { SettingsScopeProvider, useSettingsScope } from "./SettingsScopeContext";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import {
  RUN_STATUS_LABELS,
  ScheduledTaskEditorDialog,
  ScheduledTasksSettings,
  ScheduledTaskThreadLink,
  THREAD_MODE_LABELS,
  WebhookDeliveriesDialog,
  WebhookEndpointField,
  WORKSPACE_MODE_LABELS,
  scheduledTaskCreatePermissionsAtom,
  scheduledTasksListAtom,
  statusVariant,
  useScheduledTaskActions,
  type ScheduledTaskActions,
} from "./ScheduledTasksSettings";
import {
  SCHEDULED_TASK_FILTERS,
  scheduleLabel,
  scheduledRelativeLabel,
  scheduledTaskRunAvailability,
  scheduledTaskState,
  visibleScheduledTasks,
  type ScheduledTaskFilter,
  type ScheduledTaskState,
} from "./scheduledTasksSettings.logic";

const ALL_ENVIRONMENTS = {};

/** Scheduled tasks as a page of its own, so its list can take the sidebar while the rail shows. */
export function ScheduledTasksPage() {
  return (
    <SettingsScopeProvider search={ALL_ENVIRONMENTS} onChange={() => undefined}>
      <ScheduledTasksPageContent />
    </SettingsScopeProvider>
  );
}

interface TaskGroup {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly timeZone: string | undefined;
  /** Null while loading, disconnected or failed; `status` says which. */
  readonly tasks: ReadonlyArray<ScheduledTask> | null;
  readonly status: string | null;
  readonly canOperate: boolean;
}

const SCHEDULE_ICONS = {
  interval: RepeatIcon,
  fixed_time: CalendarClockIcon,
  once: CalendarIcon,
  webhook: WebhookIcon,
} as const;

const FILTER_ICONS = {
  all: ListIcon,
  active: CirclePlayIcon,
  paused: CirclePauseIcon,
  failed: CircleAlertIcon,
} as const;

function ScheduledTasksPageContent() {
  const gt = useGT();
  const messages = useMessages();
  const search = useSearch({ from: "/_chat/scheduled-tasks" });
  const navigate = useNavigate({ from: "/scheduled-tasks" });
  const ownsSidebar = useOwnsSidebar("scheduledTasks");
  const { environments, connectedEnvironments } = useSettingsScope();
  const connectedIds = connectedEnvironments.map((entry) => entry.environmentId);
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  const operatePermissions = useAtomValue(
    scheduledTaskCreatePermissionsAtom(environmentIdsKey(connectedIds)),
  );
  const creationEnvironmentId = connectedIds.find((_id, index) => operatePermissions[index]);
  const actions = useScheduledTaskActions();
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ScheduledTaskFilter>("all");
  const [editor, setEditor] = useState<{
    environmentId: EnvironmentId;
    task: ScheduledTask | null;
  } | null>(null);

  const groups: TaskGroup[] = environments.map((environment) => {
    const index = connectedIds.indexOf(environment.environmentId);
    const result = index < 0 ? null : queries[index]!;
    const data = result === null ? null : AsyncResult.getOrElse(result, () => null);
    return {
      environmentId: environment.environmentId,
      label: settingsScopeEnvironmentLabel(environment, environments),
      timeZone: data?.timeZone,
      tasks: data?.tasks ?? null,
      status:
        result === null
          ? connectionStatusTitle(environment.connection, messages)
          : result._tag === "Failure"
            ? formatEnvironmentQueryError(result.cause, messages)
            : null,
      canOperate: index >= 0 && operatePermissions[index] === true,
    };
  });
  const loading = groups.some((group) => group.tasks === null && group.status === null);
  const taskCount = groups.reduce((count, group) => count + (group.tasks?.length ?? 0), 0);
  const visibleGroups = groups.map((group) => ({
    ...group,
    visible: group.tasks === null ? [] : visibleScheduledTasks(group.tasks, filter, query),
  }));
  const visibleCount = visibleGroups.reduce((count, group) => count + group.visible.length, 0);
  const selectedGroup = groups.find((group) => group.environmentId === search.environmentId);
  const selectedTask = selectedGroup?.tasks?.find((task) => task.id === search.taskId);
  const select = (environmentId: EnvironmentId, taskId: ScheduledTaskId) =>
    void navigate({ search: { environmentId, taskId } });
  const clearSelection = () => void navigate({ search: {} });
  const filterLabels: Record<ScheduledTaskFilter, string> = {
    all: gt({ context: "filter, every scheduled task" })`All`,
    active: gt({ context: "filter, scheduled tasks that are turned on" })`Active`,
    paused: gt({ context: "filter, scheduled tasks that are turned off" })`Paused`,
    failed: gt({ context: "filter, scheduled tasks whose last run failed" })`Failed`,
  };

  const newTaskButton = (
    <Button
      size="xs"
      variant="ghost-muted"
      disabled={creationEnvironmentId === undefined}
      onClick={() =>
        creationEnvironmentId !== undefined &&
        setEditor({ environmentId: creationEnvironmentId, task: null })
      }
    >
      <PlusIcon className="size-3" />
      <T>New task</T>
    </Button>
  );
  const showGroupHeaders = environments.length > 1;

  return (
    <SidebarInset
      {...workspaceAreaProps("scheduled-tasks", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {ownsSidebar && selectedTask && selectedGroup ? (
        <ScheduledTaskDetail
          environmentId={selectedGroup.environmentId}
          task={selectedTask}
          timeZone={selectedGroup.timeZone}
          canOperate={selectedGroup.canOperate}
          actions={actions}
          nowMs={nowMs}
          onEdit={() =>
            setEditor({ environmentId: selectedGroup.environmentId, task: selectedTask })
          }
          onDeleted={clearSelection}
        />
      ) : (
        <>
          <WorkspacePageHeader electron={isElectron} className="relative bg-background">
            <WorkspaceBreadcrumb ariaLabel={gt`Scheduled tasks breadcrumb`}>
              <WorkspaceBreadcrumbItem current>
                <h1 className="truncate">
                  <T>Scheduled tasks</T>
                </h1>
              </WorkspaceBreadcrumbItem>
            </WorkspaceBreadcrumb>
          </WorkspacePageHeader>
          <div className="topbar-scroll-fade min-h-0 flex-1 overflow-y-auto">
            {!ownsSidebar ? (
              <ScheduledTasksSettings
                {...(search.environmentId ? { environmentId: search.environmentId } : {})}
              />
            ) : (
              <Empty className="h-full">
                <EmptyMedia variant="icon">
                  <CalendarClockIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>
                    {!loading && taskCount === 0 ? <T>No scheduled tasks</T> : <T>Select a task</T>}
                  </EmptyTitle>
                </EmptyHeader>
                <EmptyContent>{newTaskButton}</EmptyContent>
              </Empty>
            )}
          </div>
        </>
      )}
      {ownsSidebar ? (
        <SidebarPortal>
          <SidebarListPane
            label={gt`Scheduled tasks`}
            searchInput={
              <PullRequestSearchInput
                value={query}
                label={gt`Search scheduled tasks`}
                placeholder={gt`Search tasks`}
                onChange={setQuery}
                onSubmit={setQuery}
              />
            }
            toolbar={
              <>
                <PullRequestCompactFilterMenu
                  label={gt`Show tasks`}
                  triggerIcon={<ListFilterIcon aria-hidden className="size-4" />}
                  triggerLabel={filterLabels[filter]}
                  outlined
                  value={filter}
                  options={SCHEDULED_TASK_FILTERS.map((value) => ({
                    value,
                    label: filterLabels[value],
                    Icon: FILTER_ICONS[value],
                  }))}
                  onChange={setFilter}
                />
                <span className="ms-auto">{newTaskButton}</span>
              </>
            }
          >
            <nav aria-label={gt`Scheduled tasks`} className="flex flex-col gap-3 px-1">
              {loading && taskCount === 0 ? (
                <p className="px-2 text-xs text-muted-foreground" role="status">
                  <T>Loading scheduled tasks…</T>
                </p>
              ) : null}
              {visibleGroups.map((group) =>
                group.visible.length === 0 && group.status === null ? null : (
                  <section key={group.environmentId} className="flex flex-col gap-0.5">
                    {showGroupHeaders || group.status !== null ? (
                      <h3 className="flex min-w-0 items-baseline gap-2 px-2 py-1 text-xs text-muted-foreground">
                        {showGroupHeaders ? (
                          <span className="truncate font-medium">{group.label}</span>
                        ) : null}
                        {group.status !== null ? (
                          <span className="truncate" role="status">
                            {group.status}
                          </span>
                        ) : null}
                      </h3>
                    ) : null}
                    {group.visible.map((task) => (
                      <ScheduledTaskListRow
                        key={task.id}
                        task={task}
                        timeZone={group.timeZone}
                        nowMs={nowMs}
                        selected={task === selectedTask}
                        canRun={group.canOperate}
                        running={actions.isPending(group.environmentId, task)}
                        onSelect={() => select(group.environmentId, task.id)}
                        onRun={() => void actions.act(group.environmentId, task, "run")}
                      />
                    ))}
                  </section>
                ),
              )}
              {!loading && taskCount > 0 && visibleCount === 0 ? (
                <div className="flex flex-col items-start gap-1 px-2 text-xs text-muted-foreground">
                  <p role="status">
                    <T>No tasks match.</T>
                  </p>
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    className="-ms-2"
                    onClick={() => {
                      setQuery("");
                      setFilter("all");
                    }}
                  >
                    <T>Clear filters</T>
                  </Button>
                </div>
              ) : null}
            </nav>
          </SidebarListPane>
        </SidebarPortal>
      ) : null}
      {editor ? (
        <ScheduledTaskEditorDialog
          key={`${editor.environmentId}:${editor.task?.id ?? "new"}`}
          initialEnvironmentId={editor.environmentId}
          task={editor.task}
          onSaved={(environmentId, task) => {
            if (editor.task === null && ownsSidebar) select(environmentId, task.id);
          }}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </SidebarInset>
  );
}

function useStateLabel() {
  const messages = useMessages();
  const gt = useGT();
  return (task: ScheduledTask, state: ScheduledTaskState, nowMs: number) => {
    switch (state) {
      case "running":
      case "failed":
        return messages(RUN_STATUS_LABELS[state]);
      case "blocked":
        return gt({ context: "scheduled task blocked by an admin policy" })`Blocked`;
      case "paused":
        return gt({ context: "scheduled task turned off" })`Paused`;
      case "listening":
        return gt({ context: "webhook task waiting for requests" })`Listening`;
      default:
        return scheduledRelativeLabel(task.nextRunAt, nowMs, messages);
    }
  };
}

const STATE_TONE: Partial<Record<ScheduledTaskState, string>> = {
  running: "text-info",
  failed: "text-destructive",
  blocked: "text-warning",
};

function ScheduledTaskListRow({
  task,
  timeZone,
  nowMs,
  selected,
  canRun,
  running,
  onSelect,
  onRun,
}: {
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly nowMs: number;
  readonly selected: boolean;
  readonly canRun: boolean;
  readonly running: boolean;
  readonly onSelect: () => void;
  readonly onRun: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const stateLabel = useStateLabel();
  const state = scheduledTaskState(task);
  const showRun = canRun && scheduledTaskRunAvailability(task) === "ready";
  const Icon = SCHEDULE_ICONS[task.schedule.type];
  // Run takes the state's spot on hover, focus, the selected row, and always on touch screens.
  const revealRun = selected
    ? "opacity-100"
    : "opacity-0 group-hover/task:opacity-100 group-focus-within/task:opacity-100 pointer-coarse:opacity-100";
  const hideState = selected
    ? "invisible"
    : "group-hover/task:invisible group-focus-within/task:invisible pointer-coarse:invisible";
  return (
    <div
      className={cn(
        "group/task relative flex items-center rounded-md",
        selected ? "bg-accent" : "hover:bg-accent/60",
      )}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn("truncate text-sm", !task.enabled && "text-muted-foreground")}>
            {task.title}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {scheduleLabel(
              task.schedule,
              timestampFormat,
              timeZone,
              task.nextRunAt,
              messages,
              locale,
            )}
          </span>
        </span>
        <span
          className={cn(
            "mt-0.5 shrink-0 text-xs text-muted-foreground",
            STATE_TONE[state],
            showRun && hideState,
          )}
        >
          {stateLabel(task, state, nowMs)}
        </span>
      </button>
      {showRun ? (
        <span className={cn("absolute top-1.5 right-1.5", revealRun)}>
          <Button
            size="xs"
            variant="outline"
            disabled={running}
            aria-label={gt`Run ${{ title: task.title }}`}
            onClick={onRun}
          >
            <PlayIcon className="size-3" />
            <T context="verb, run a scheduled task now">Run</T>
          </Button>
        </span>
      ) : null}
    </div>
  );
}

function ScheduledTaskDetail({
  environmentId,
  task,
  timeZone,
  canOperate,
  actions,
  nowMs,
  onEdit,
  onDeleted,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly canOperate: boolean;
  readonly actions: ScheduledTaskActions;
  readonly nowMs: number;
  readonly onEdit: () => void;
  readonly onDeleted: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const stateLabel = useStateLabel();
  const [deliveriesOpen, setDeliveriesOpen] = useState(false);
  const project = useProjects().find(
    (entry) => entry.environmentId === environmentId && entry.id === task.projectId,
  );
  const provider = (
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS
  ).find((entry) => entry.instanceId === task.modelSelection.instanceId);
  const modelName =
    provider?.models.find((model) => model.slug === task.modelSelection.model)?.name ??
    task.modelSelection.model;
  const busy = actions.isPending(environmentId, task);
  const disabled = busy || !canOperate;
  const runAvailability = scheduledTaskRunAvailability(task);
  const state = scheduledTaskState(task);
  const isWebhook = task.schedule.type === "webhook";
  const threadMode = scheduledTaskThreadMode(task);

  return (
    <>
      <WorkspacePageHeader electron={isElectron} className="relative bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Scheduled tasks breadcrumb`}>
          <WorkspaceBreadcrumbItem>
            <T>Scheduled tasks</T>
          </WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbSeparator />
          <WorkspaceBreadcrumbItem current className="min-w-0">
            <h1 className="truncate">{task.title}</h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <Switch
            checked={task.enabled}
            disabled={disabled}
            aria-label={gt`Enable ${{ title: task.title }}`}
            onCheckedChange={() => void actions.act(environmentId, task, "toggle")}
          />
          {runAvailability === "hidden" ? null : (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || runAvailability === "disabled"}
              onClick={() => void actions.act(environmentId, task, "run")}
            >
              <PlayIcon />
              <T>Run now</T>
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={!canOperate} onClick={onEdit}>
            <PencilIcon />
            <T>Edit</T>
          </Button>
          <Menu>
            <MenuTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={disabled}
                  aria-label={gt`More actions for ${{ title: task.title }}`}
                />
              }
            >
              <MoreHorizontalIcon className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem
                onClick={() =>
                  void actions.act(environmentId, task, "delete").then((deleted) => {
                    if (deleted) onDeleted();
                  })
                }
              >
                <Trash2Icon />
                <T context="verb, delete the scheduled task">Delete</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer className="gap-5">
          <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Stat label={gt`Schedule`}>
              {scheduleLabel(
                task.schedule,
                timestampFormat,
                timeZone,
                task.nextRunAt,
                messages,
                locale,
              )}
            </Stat>
            <Stat label={gt`Next run`}>
              {state === "scheduled" && task.nextRunAt ? (
                <>
                  {stateLabel(task, state, nowMs)}
                  <span className="block text-xs text-muted-foreground">
                    {formatDateTimeTimestamp(task.nextRunAt, timestampFormat)}
                  </span>
                </>
              ) : (
                <span className={STATE_TONE[state]}>{stateLabel(task, state, nowMs)}</span>
              )}
            </Stat>
            <Stat label={gt`Last run`}>
              {task.lastRunStatus === "never" ? (
                messages(RUN_STATUS_LABELS.never)
              ) : (
                <>
                  <Badge variant={statusVariant(task.lastRunStatus)}>
                    {messages(RUN_STATUS_LABELS[task.lastRunStatus])}
                  </Badge>
                  {task.lastRunAt ? (
                    <span className="block text-xs text-muted-foreground">
                      {formatDateTimeTimestamp(task.lastRunAt, timestampFormat)}
                    </span>
                  ) : null}
                </>
              )}
            </Stat>
            <Stat label={gt`Runs`}>{task.runCount}</Stat>
          </dl>
          {task.blockedByPolicy !== undefined ? (
            <Alert variant="warning">
              <AlertDescription>{task.blockedByPolicy}</AlertDescription>
            </Alert>
          ) : null}
          {task.lastRunStatus === "failed" && task.lastRunError ? (
            <Alert variant="error">
              <AlertDescription className="whitespace-pre-wrap break-words">
                {task.lastRunError}
              </AlertDescription>
            </Alert>
          ) : null}
          <DetailSection title={gt`Prompt`}>
            <p className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
              {task.prompt}
            </p>
          </DetailSection>
          <DetailSection title={gt`Where it runs`}>
            <dl className="grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">
                <T>Project</T>
              </dt>
              <dd className="min-w-0 truncate">{project?.title ?? task.projectId}</dd>
              <dt className="text-muted-foreground">
                <T>Thread</T>
              </dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-x-2">
                <span>{messages(THREAD_MODE_LABELS[threadMode])}</span>
                {task.threadId !== null && threadMode !== "new_thread" ? (
                  <ScheduledTaskThreadLink environmentId={environmentId} threadId={task.threadId} />
                ) : null}
              </dd>
              <dt className="text-muted-foreground">
                <T>Model</T>
              </dt>
              <dd className="min-w-0 truncate">
                {provider?.displayName ? `${provider.displayName} · ${modelName}` : modelName}
              </dd>
              <dt className="text-muted-foreground">
                <T>Workspace</T>
              </dt>
              <dd className="min-w-0 truncate">
                {messages(WORKSPACE_MODE_LABELS[task.workspaceStrategy.type])}
              </dd>
            </dl>
          </DetailSection>
          {isWebhook ? (
            <DetailSection
              title={gt`Webhook`}
              action={
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!canOperate}
                  onClick={() => setDeliveriesOpen(true)}
                >
                  <InboxIcon className="size-3" />
                  <T>Deliveries</T>
                </Button>
              }
            >
              <WebhookEndpointField environmentId={environmentId} task={task} />
            </DetailSection>
          ) : null}
        </WorkspacePageContainer>
      </div>
      {deliveriesOpen ? (
        <WebhookDeliveriesDialog
          environmentId={environmentId}
          task={task}
          onClose={() => setDeliveriesOpen(false)}
        />
      ) : null}
    </>
  );
}

function Stat({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-sm">{children}</dd>
    </div>
  );
}

function DetailSection({
  title,
  action,
  children,
}: {
  readonly title: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
