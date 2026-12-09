import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScheduledTask, ScheduledTaskId } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { CalendarClockIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "../../env";
import { useClientSettings } from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { cn } from "../../lib/utils";
import { environmentIdsKey } from "../../state/environmentAtomList";
import { SidebarPortal, useOwnsSidebar } from "../sidebar/sidebarSlot";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsScopeProvider, useSettingsScope } from "./SettingsScopeContext";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import {
  ScheduledTaskEditorDialog,
  ScheduledTaskRow,
  ScheduledTasksSettings,
  scheduledTaskCreatePermissionsAtom,
  scheduledTasksListAtom,
} from "./ScheduledTasksSettings";
import { scheduleLabel } from "./scheduledTasksSettings.logic";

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
  readonly tasks: ReadonlyArray<ScheduledTask>;
}

function ScheduledTasksPageContent() {
  const gt = useGT();
  const search = useSearch({ from: "/_chat/scheduled-tasks" });
  const navigate = useNavigate({ from: "/scheduled-tasks" });
  const ownsSidebar = useOwnsSidebar("scheduledTasks");
  const { environments, connectedEnvironments } = useSettingsScope();
  const connectedIds = connectedEnvironments.map((entry) => entry.environmentId);
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  const createPermissions = useAtomValue(
    scheduledTaskCreatePermissionsAtom(environmentIdsKey(connectedIds)),
  );
  const creationEnvironmentId = connectedIds.find((_id, index) => createPermissions[index]);
  const [editor, setEditor] = useState<{
    environmentId: EnvironmentId;
    task: ScheduledTask | null;
  } | null>(null);

  const groups: TaskGroup[] = connectedEnvironments.flatMap((environment, index) => {
    const data = AsyncResult.getOrElse(queries[index]!, () => null);
    return data === null
      ? []
      : [
          {
            environmentId: environment.environmentId,
            label: settingsScopeEnvironmentLabel(environment, environments),
            timeZone: data.timeZone,
            tasks: data.tasks,
          },
        ];
  });
  const loading = groups.length < connectedIds.length;
  const selectedGroup = groups.find((group) => group.environmentId === search.environmentId);
  const selectedTask = selectedGroup?.tasks.find((task) => task.id === search.taskId);
  const select = (environmentId: EnvironmentId, taskId: ScheduledTaskId) =>
    void navigate({ search: { environmentId, taskId } });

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

  return (
    <SidebarInset
      {...workspaceAreaProps("scheduled-tasks", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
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
        ) : selectedTask && selectedGroup ? (
          <WorkspacePageContainer>
            <SettingsGroup>
              <ScheduledTaskRow
                environmentId={selectedGroup.environmentId}
                task={selectedTask}
                timeZone={selectedGroup.timeZone}
                onEdit={() =>
                  setEditor({ environmentId: selectedGroup.environmentId, task: selectedTask })
                }
              />
            </SettingsGroup>
          </WorkspacePageContainer>
        ) : (
          <Empty className="h-full">
            <EmptyMedia variant="icon">
              <CalendarClockIcon />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>
                {!loading && groups.every((group) => group.tasks.length === 0) ? (
                  <T>No scheduled tasks</T>
                ) : (
                  <T>Select a task</T>
                )}
              </EmptyTitle>
            </EmptyHeader>
            <EmptyContent>{newTaskButton}</EmptyContent>
          </Empty>
        )}
      </div>
      {ownsSidebar ? (
        <SidebarPortal>
          <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-2">
            <h2 className="text-xs font-medium text-muted-foreground">
              <T>Scheduled tasks</T>
            </h2>
            {newTaskButton}
          </div>
          <nav
            aria-label={gt`Scheduled tasks`}
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3"
          >
            {loading && groups.length === 0 ? (
              <p className="px-2 text-xs text-muted-foreground" role="status">
                <T>Loading scheduled tasks…</T>
              </p>
            ) : null}
            {groups.map((group) => (
              <section key={group.environmentId} className="flex flex-col gap-0.5">
                {groups.length > 1 || environments.length > 1 ? (
                  <h3 className="truncate px-2 py-1 text-xs text-muted-foreground">
                    {group.label}
                  </h3>
                ) : null}
                {group.tasks.map((task) => (
                  <ScheduledTaskListItem
                    key={task.id}
                    task={task}
                    timeZone={group.timeZone}
                    selected={task === selectedTask}
                    onSelect={() => select(group.environmentId, task.id)}
                  />
                ))}
              </section>
            ))}
          </nav>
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

function ScheduledTaskListItem({
  task,
  timeZone,
  selected,
  onSelect,
}: {
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const messages = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "flex min-w-0 flex-col rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
        selected && "bg-accent",
        !task.enabled && "text-muted-foreground",
      )}
    >
      <span className="truncate text-sm">{task.title}</span>
      <span className="truncate text-xs text-muted-foreground">
        {scheduleLabel(task.schedule, timestampFormat, timeZone, task.nextRunAt, messages, locale)}
      </span>
    </button>
  );
}
