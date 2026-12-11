import { RegistryContext } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import {
  DEFAULT_UNIFIED_SETTINGS,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ProviderDriverKind,
  type ServerProvider,
  type UnifiedSettings,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { createModelCapabilities } from "@t3tools/shared/model";
import { act, render } from "../../../test/render";
import { ScheduledTasksSettings } from "./ScheduledTasksSettings";
import { ScheduledTasksPage } from "./ScheduledTasksPage";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { SidebarSlotContext } from "../sidebar/sidebarSlot";
import { HomePage } from "../home/HomePage";

const environmentId = EnvironmentId.make("laptop");
const projectId = ProjectId.make("project");
const task: ScheduledTask = {
  id: ScheduledTaskId.make("nightly"),
  title: "Review issues",
  prompt: "Review open issues",
  enabled: true,
  schedule: { type: "interval", everyMs: 60_000 },
  projectId,
  threadId: ThreadId.make("older-thread"),
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "web",
  createdAt: "2026-09-17T00:00:00.000Z",
  updatedAt: "2026-09-17T00:00:00.000Z",
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
};

// Stands in for the thread family read the editor makes when the shell lacks the bound thread.
const threadFamilyRead = {
  snapshotSequence: 1,
  threads: [
    {
      id: task.threadId,
      title: "Fix login bug",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.5" },
    },
  ],
};

const state = vi.hoisted(() => ({
  connected: true,
  tasksLoaded: true,
  remove: vi.fn(),
  tasks: [] as ScheduledTask[],
  secondary: false,
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  settings: null as unknown as UnifiedSettings,
  upsert: vi.fn(),
  run: vi.fn(),
  briefText: null as string | null,
}));
const route = vi.hoisted(() => ({
  search: {} as Record<string, unknown>,
  navigate: vi.fn(),
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useSearch: (() => route.search) as never,
  useNavigate: (() => route.navigate) as never,
}));
const secondaryId = EnvironmentId.make("secondary");
const permissions = new Map<string, Atom.Writable<boolean>>();
type TaskList = { readonly tasks: ReadonlyArray<ScheduledTask>; readonly timeZone: string };
// The list each machine streams when several are in scope; unset machines are still loading.
const taskLists = new Map<string, Atom.Writable<AsyncResult.AsyncResult<TaskList>>>();
function taskList(id: string) {
  const existing = taskLists.get(id);
  if (existing) return existing;
  const created = Atom.make<AsyncResult.AsyncResult<TaskList>>(AsyncResult.initial());
  taskLists.set(id, created);
  return created;
}

function setup() {
  state.connected = true;
  state.tasksLoaded = true;
  state.remove.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  state.tasks = [task];
  state.secondary = false;
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([]);
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.upsert.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  state.run.mockReset().mockReturnValue(Effect.succeed({ task, threadId: task.threadId }));
  route.search = {};
  route.navigate.mockReset();
  permissions.clear();
  taskLists.clear();
  permissions.set(environmentId, Atom.make(true));
  permissions.set(secondaryId, Atom.make(true));
  permissions.set("", Atom.make(false));
}

function secondaryEnvironment() {
  return { ...environment(), environmentId: secondaryId, label: "Secondary" };
}

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => true,
}));

function environment() {
  return {
    environmentId,
    label: "Laptop",
    entry: { target: { _tag: "PrimaryConnectionTarget" } },
    connection: { phase: state.connected ? "connected" : "disconnected" },
    serverConfig: state.connected
      ? { environment: { platform: "linux", capabilities: { oneTimeSchedules: true } } }
      : null,
  };
}

vi.mock(import("./SettingsScopeContext"), async (original) => {
  const scope = () => {
    const entry = environment();
    return {
      scope: { kind: "all", label: "All", members: [], environmentIds: [environmentId] },
      environments: state.secondary ? [entry, secondaryEnvironment()] : [entry],
      connectedEnvironments: state.connected
        ? state.secondary
          ? [entry, secondaryEnvironment()]
          : [entry]
        : [],
      environment: entry,
      target: null,
      targets: [],
    };
  };
  return {
    ...(await original()),
    useSettingsScope: scope as never,
    SettingsScopeProvider: (({ children }: { children: ReactNode }) => children) as never,
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();

  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      runScheduledTaskNow: {
        ...actual.serverEnvironment.runScheduledTaskNow,
        run: state.run,
      },
      deleteScheduledTask: {
        ...actual.serverEnvironment.deleteScheduledTask,
        run: state.remove,
      },
      providersValueAtom: (() => state.providers) as never,
      scheduledTasksLive: (({ environmentId }: { environmentId: string }) =>
        taskList(environmentId)) as never,
      upsertScheduledTask: {
        ...actual.serverEnvironment.upsertScheduledTask,
        run: state.upsert,
        permissionAtom: (id: string | null) => permissions.get(id ?? "")!,
      },
    },
  };
});
vi.mock(import("../../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    threadFamilies: { ...actual.threadFamilies, familyAtom: (() => threadFamilyRead) as never },
  };
});
// Mirrors the real query: a null request (disconnected environment) has no data.
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((request: unknown) => ({
    data:
      request === null || request === threadFamilyRead
        ? request
        : { tasks: state.tasksLoaded ? state.tasks : [] },
    error: null,
    isPending: false,
    refresh: vi.fn(),
  })) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: ((id: EnvironmentId) =>
    id === secondaryId ? secondaryEnvironment() : environment()) as never,
  usePrimaryEnvironmentId: (() => environmentId) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [{ id: projectId, environmentId, title: "Project" }]) as never,
  useQuietThreadShells: (() => []) as never,
  useThreadShell: (() => null) as never,
  useAssistantMessageText: (() => state.briefText) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => state.settings) as never,
}));
vi.mock(import("../ChatMarkdown"), () => ({
  default: (({ text }: { text: string }) => <p>{text}</p>) as never,
}));

function setupEffortTask() {
  setup();
  const selection = {
    ...task.modelSelection,
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  state.tasks = [{ ...task, threadId: null, modelSelection: selection }];
  state.settings = { ...DEFAULT_UNIFIED_SETTINGS, defaultModelSelection: selection };
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([
    {
      instanceId: selection.instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-11-03T00:00:00.000Z",
      models: [
        {
          slug: selection.model,
          name: "GPT-5.4",
          isCustom: false,
          capabilities: createModelCapabilities({
            optionDescriptors: [
              {
                id: "reasoningEffort",
                label: "Reasoning effort",
                type: "select",
                options: [
                  { id: "low", label: "Low", isDefault: true },
                  { id: "high", label: "High" },
                ],
                currentValue: "low",
              },
            ],
          }),
        },
        { slug: "plain", name: "Plain model", isCustom: false, capabilities: null },
        { slug: "gpt-5.5", name: "Bound model", isCustom: false, capabilities: null },
      ],
      skills: [],
      slashCommands: [],
    },
  ]);
  return selection;
}

async function fillTitleAndPrompt() {
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Effort task");
  await userEvent.fill(page.getByRole("textbox", { name: "Prompt", exact: true }), "Review issues");
}

describe("ScheduledTasksSettings", () => {
  it("only deletes a scheduled task after confirmation, including after cancelling", async () => {
    setup();
    await using screen = await render(
      <>
        <ScheduledTasksSettings />
        <ConfirmDialogHost />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(state.remove).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    expect(state.remove).not.toHaveBeenCalled();
    await expect
      .element(screen.getByRole("button", { name: "Actions for Review issues" }))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await userEvent.click(page.getByRole("button", { name: "Confirm", exact: true }));
    await vi.waitFor(() =>
      expect(state.remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        environmentId,
        input: { id: task.id },
      }),
    );
  });

  it.each([false])(
    "keeps model options when the same model is reselected (existing task: %s)",
    async (editing) => {
      const selection = setupEffortTask();
      await using screen = await render(
        <ScheduledTasksSettings {...(editing ? { taskId: task.id } : {})} />,
      );
      if (!editing) {
        await screen.getByRole("button", { name: "New task" }).click();
        await page.getByRole("combobox", { name: "Workspace" }).click();
        await page.getByRole("option", { name: "Use the project checkout" }).click();
      }
      await fillTitleAndPrompt();
      await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
      await page.getByRole("option", { name: /GPT-5.4/ }).click();
      await expect.element(page.getByRole("button", { name: "High", exact: true })).toBeVisible();
      await page.getByRole("button", { name: editing ? "Save task" : "Create task" }).click();
      await vi.waitFor(() =>
        expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
          environmentId,
          input: expect.objectContaining({ modelSelection: selection }),
        }),
      );
    },
  );

  it("saves a changed effort and drops options when switching models", async () => {
    const selection = setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await fillTitleAndPrompt();
    await page.getByRole("button", { name: "High", exact: true }).click();
    await page.getByRole("menuitemradio", { name: /^Low/ }).click();
    await expect.element(page.getByRole("button", { name: "Low", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          modelSelection: {
            ...selection,
            options: expect.arrayContaining([{ id: "reasoningEffort", value: "low" }]),
          },
        }),
      }),
    );

    await screen.rerender(<ScheduledTasksSettings />);
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);
    await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
    await page.getByRole("option", { name: /Plain model/ }).click();
    expect(page.getByRole("button", { name: "High", exact: true }).query()).toBeNull();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          modelSelection: { instanceId: selection.instanceId, model: "plain" },
        }),
      }),
    );
  });
  it("creates on a permitted secondary and reacts to permission changes", async () => {
    setup();
    state.secondary = true;
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    registry.set(permissions.get(environmentId)!, false);
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings />
      </RegistryContext.Provider>,
    );
    const create = screen.getByRole("button", { name: "New task" });
    await expect.element(create).toBeEnabled();
    await act(() => registry.set(permissions.get(secondaryId)!, false));
    await expect.element(create).toBeDisabled();
    await act(() => registry.set(permissions.get(secondaryId)!, true));
    await expect.element(create).toBeEnabled();
    await create.click();
    await expect.element(page.getByLabelText("Runs on")).toHaveTextContent("Secondary");
  });
});

const syncDocs: ScheduledTask = {
  ...task,
  id: ScheduledTaskId.make("sync-docs"),
  title: "Sync docs",
  prompt: "Update the changelog",
};
const brokenTask: ScheduledTask = {
  ...task,
  id: ScheduledTaskId.make("broken"),
  title: "Bump dependencies",
  lastRunStatus: "failed",
  lastRunError: "Provider is not signed in",
};
const webhookTask: ScheduledTask = {
  ...task,
  id: ScheduledTaskId.make("deploy"),
  title: "Deploy on push",
  schedule: { type: "webhook", signature: null },
  webhook: { path: "/api/hooks/deploy/token", url: null, hasSecret: false },
};

function RailPage() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  return (
    <SidebarSlotContext value={{ owner: "scheduledTasks", element }}>
      <div ref={setElement} />
      <ScheduledTasksPage />
    </SidebarSlotContext>
  );
}

async function renderRailPage(tasks: ReadonlyArray<ScheduledTask>) {
  const registry = AtomRegistry.make();
  registry.set(taskList(environmentId), AsyncResult.success({ tasks, timeZone: "UTC" }));
  const screen = await render(
    <RegistryContext.Provider value={registry}>
      <RailPage />
    </RegistryContext.Provider>,
  );
  return { screen, registry };
}

describe("ScheduledTasksPage in the sidebar", () => {
  it("runs a task from its row by keyboard without changing the selection", async () => {
    setup();
    route.search = { environmentId, taskId: task.id };
    const { screen, registry } = await renderRailPage([task, syncDocs]);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    await using _screen = screen;
    await expect.element(page.getByText("Review open issues")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: /^Review issues/ }));
    route.navigate.mockClear();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Run Sync docs" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(state.run).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        environmentId,
        input: { id: syncDocs.id },
      }),
    );
    expect(route.navigate).not.toHaveBeenCalled();
  });

  it("filters and searches the list, and clears back to every task", async () => {
    setup();
    const { screen, registry } = await renderRailPage([task, brokenTask, webhookTask]);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    await using _screen = screen;
    await expect.element(page.getByRole("button", { name: /^Deploy on push/ })).toBeVisible();
    expect(page.getByRole("button", { name: "Run Deploy on push" }).query()).toBeNull();
    await userEvent.click(page.getByRole("button", { name: /Show tasks/ }));
    await userEvent.click(page.getByRole("menuitemradio", { name: /Failed/ }));
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("button", { name: /^Review issues/ }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: /^Bump dependencies/ })).toBeVisible();
    await userEvent.fill(
      page.getByRole("searchbox", { name: "Search scheduled tasks" }),
      "nothing",
    );
    await userEvent.click(page.getByRole("button", { name: "Clear filters" }));
    await expect.element(page.getByRole("button", { name: /^Review issues/ })).toBeVisible();
    await expect.element(page.getByRole("button", { name: /^Deploy on push/ })).toBeVisible();
  });

  it("shows the selected task's full detail and blocks actions without permission", async () => {
    setup();
    permissions.set(environmentId, Atom.make(false));
    route.search = { environmentId, taskId: brokenTask.id };
    const { screen, registry } = await renderRailPage([brokenTask]);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    await using _screen = screen;
    await expect.element(page.getByText("Provider is not signed in")).toBeVisible();
    await expect.element(page.getByText("Review open issues")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Edit" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Run now" })).toBeDisabled();
    expect(page.getByRole("button", { name: "Run Bump dependencies" }).query()).toBeNull();
  });
});

describe("Home morning brief", () => {
  const brief: ScheduledTask = {
    ...task,
    id: ScheduledTaskId.make("brief"),
    title: "Morning brief",
    schedule: { type: "fixed_time", timeOfDay: "08:00", weekdays: [1, 2, 3, 4, 5] },
    threadId: ThreadId.make("brief-thread"),
    lastRunAt: "2026-12-10T08:00:00.000Z",
    lastRunStatus: "succeeded",
  };

  it("shows the brief's reply, and offers setup again once its task is gone", async () => {
    const selection = setupEffortTask();
    localStorage.setItem("t3code.homeBrief", JSON.stringify({ environmentId, taskId: brief.id }));
    using _storage = { [Symbol.dispose]: () => localStorage.removeItem("t3code.homeBrief") };
    state.briefText = "Quiet night. One task failed.";
    state.upsert.mockReturnValue(Effect.succeed({ task: brief }));
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    registry.set(taskList(environmentId), AsyncResult.success({ tasks: [brief], timeZone: "UTC" }));
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <HomePage />
      </RegistryContext.Provider>,
    );
    await expect.element(screen.getByText("Quiet night. One task failed.")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Write again" })).toBeEnabled();

    act(() =>
      registry.set(taskList(environmentId), AsyncResult.success({ tasks: [], timeZone: "UTC" })),
    );
    await screen.getByRole("button", { name: "Set up morning brief" }).click();
    await expect.element(page.getByRole("textbox", { name: "Name" })).toHaveValue("Morning brief");
    await page.getByRole("button", { name: "Create task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          schedule: { type: "fixed_time", timeOfDay: "08:00", weekdays: [1, 2, 3, 4, 5] },
          workspaceStrategy: { type: "root" },
          modelSelection: selection,
        }),
      }),
    );
    await vi.waitFor(() =>
      expect(JSON.parse(localStorage.getItem("t3code.homeBrief") ?? "null")).toEqual({
        environmentId,
        taskId: brief.id,
      }),
    );
  });
});
