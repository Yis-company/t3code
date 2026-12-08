import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { issueWriteAccess } from "@t3tools/client-runtime/issue-presentation";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { IssueListState, IssueState } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowRightLeftIcon,
  GripVerticalIcon,
  MessageSquareIcon,
} from "lucide-react";
import { useContext, useState, type ReactNode } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { issueEnvironment, refreshIssueLists } from "~/state/issues";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { PullRequestActorAvatar } from "../pullRequest/pullRequestPresentation";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { toastManager } from "../ui/toast";
import {
  boardCardKey,
  boardEntries,
  moveColumn,
  placeColumns,
  settledMoves,
  type BoardColumn,
  type PendingMove,
} from "./issueBoard.logic";
import type { IssueRowTarget } from "./IssueRow";
import { issueStatePresentation } from "./issuePresentation";
import { issuePanelReference } from "./useIssueIntentPrefetch";

const SavedColumnOrders = Schema.Record(Schema.String, Schema.Array(Schema.String));
const NO_SAVED_ORDERS: typeof SavedColumnOrders.Type = {};

type DragData = { readonly type: "card"; readonly key: string } | BoardColumnData;
type BoardColumnData = { readonly type: "column"; readonly name: string };

const detailAtomFor = (entry: EnvironmentIssueEntry) =>
  issueEnvironment.detail({
    environmentId: entry.environmentId,
    input: issuePanelReference(entry),
  });

/** Jira issues as one column per status. Keyed by site by the caller, so state starts fresh. */
export function IssueBoard({
  site,
  entries,
  statusFilter,
  selectedKey,
  onSelect,
  onIntent,
  footer,
}: {
  site: string;
  entries: ReadonlyArray<EnvironmentIssueEntry>;
  statusFilter: IssueListState;
  selectedKey: string | null;
  onSelect: (entry: IssueRowTarget) => void;
  onIntent: (entry: IssueRowTarget | null) => void;
  footer?: ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const registry = useContext(RegistryContext);
  const setState = useAtomCommand(issueEnvironment.setState, { reportFailure: false });
  const [savedOrders, setSavedOrders] = useLocalStorage(
    "t3.issues.boardColumns",
    NO_SAVED_ORDERS,
    SavedColumnOrders,
  );
  const saved = savedOrders[site] ?? [];
  const [columns, setColumns] = useState<ReadonlyArray<BoardColumn>>([]);
  const [pending, setPending] = useState<ReadonlyMap<string, PendingMove>>(new Map());
  const [active, setActive] = useState<DragData | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);

  // Reachable statuses for the card being dragged; hovering it already loaded its detail.
  const activeEntry =
    active?.type === "card"
      ? (entries.find((entry) => boardCardKey(entry) === active.key) ?? null)
      : null;
  const canWriteActive = useAtomValue(
    issueEnvironment.setState.permissionAtom(activeEntry?.environmentId ?? null),
  );
  const activeDetail = useEnvironmentQuery(activeEntry ? detailAtomFor(activeEntry) : null).data;
  const reachable =
    activeDetail === null
      ? null
      : new Set([
          activeDetail.state.name,
          ...issueWriteAccess(activeDetail, canWriteActive, messages).states.map((s) => s.name),
        ]);
  const hints = activeDetail?.states ?? [];

  // Adjusting state while rendering, as React documents for derived resets.
  const settled = settledMoves(pending, entries);
  if (settled.length > 0) {
    setPending((current) => {
      const next = new Map(current);
      for (const key of settled) next.delete(key);
      return next;
    });
  }
  const shown = boardEntries(entries, pending);
  const placed = placeColumns(
    columns,
    shown.map((entry) => entry.state),
    saved,
    hints,
  );
  if (placed !== columns) setColumns(placed);

  const cardsByColumn = new Map<string, EnvironmentIssueEntry[]>();
  for (const entry of shown) {
    const list = cardsByColumn.get(entry.state.name) ?? [];
    list.push(entry);
    cardsByColumn.set(entry.state.name, list);
  }

  const reorder = (name: string, steps: number) => {
    const next = moveColumn(placed, name, steps);
    if (next === placed) return;
    setColumns(next);
    setSavedOrders((current) => ({ ...current, [site]: next.map((column) => column.name) }));
  };

  const move = async (entry: EnvironmentIssueEntry, target: string) => {
    const key = boardCardKey(entry);
    if (pending.has(key) || entry.state.name === target) return;
    const targetState: IssueState = {
      name: target,
      category: placed.find((column) => column.name === target)?.category ?? entry.state.category,
    };
    setPending((current) =>
      new Map(current).set(key, { entry, target: targetState, landed: null }),
    );
    const reference = issuePanelReference(entry);
    const result = await setState({
      environmentId: entry.environmentId,
      input: { ...reference, state: target },
    });
    setFocusKey(key);
    if (result._tag === "Failure") {
      setPending((current) => {
        const next = new Map(current);
        next.delete(key);
        return next;
      });
      const reason = readableFailure(squashAtomCommandFailure(result), gt`The tracker refused it.`);
      toastManager.add({
        type: "error",
        title: gt`${{ issue: entry.displayKey }} was not moved`,
        description: reason,
      });
      setAnnouncement(gt`${{ issue: entry.displayKey }} was not moved: ${{ reason }}`);
      return;
    }
    // The tracker may pick a move that lands elsewhere, so read where the issue is now.
    const fresh = await executeAtomQuery(registry, detailAtomFor(entry), {
      refresh: true,
      reportFailure: false,
    });
    const landed = fresh._tag === "Success" ? fresh.value.state : targetState;
    setPending((current) => {
      const move = current.get(key);
      return move === undefined ? current : new Map(current).set(key, { ...move, landed });
    });
    refreshIssueLists(entry.environmentId);
    const issue = entry.displayKey;
    const status = landed.name;
    if (landed.name !== target) {
      const message = gt`${{ issue }} moved to ${{ status }}, not ${{ target }}: Jira picked that move.`;
      toastManager.add({ type: "info", title: message });
      setAnnouncement(message);
    } else if (statusFilter === "open" && landed.category === "closed") {
      setAnnouncement(gt`${{ issue }} moved to ${{ status }}. The Open filter now hides it.`);
    } else {
      setAnnouncement(gt`${{ issue }} moved to ${{ status }}.`);
    }
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const collisionDetection: CollisionDetection = (args) => {
    const columnsOnly = args.droppableContainers.filter((container) => {
      const data = container.data.current as DragData | undefined;
      if (data?.type !== "column") return false;
      return active?.type !== "card" || reachable === null || reachable.has(data.name);
    });
    return active?.type === "card"
      ? pointerWithin({ ...args, droppableContainers: columnsOnly })
      : closestCenter({ ...args, droppableContainers: columnsOnly });
  };
  const onDragStart = (event: DragStartEvent) =>
    setActive((event.active.data.current as DragData | undefined) ?? null);
  const onDragEnd = (event: DragEndEvent) => {
    setActive(null);
    const from = event.active.data.current as DragData | undefined;
    const to = event.over?.data.current as DragData | undefined;
    if (from === undefined || to?.type !== "column") return;
    if (from.type === "column") {
      const steps =
        placed.findIndex((column) => column.name === to.name) -
        placed.findIndex((column) => column.name === from.name);
      reorder(from.name, steps);
      return;
    }
    const entry = shown.find((candidate) => boardCardKey(candidate) === from.key);
    if (entry !== undefined) void move(entry, to.name);
  };

  if (placed.length === 0) {
    return (
      <p className="px-3 text-sm text-muted-foreground">
        <T>No issues under these filters.</T>
      </p>
    );
  }

  const draggedEntry =
    active?.type === "card"
      ? (shown.find((entry) => boardCardKey(entry) === active.key) ?? null)
      : null;

  return (
    <div className="flex flex-col gap-3">
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActive(null)}
      >
        <SortableContext
          items={placed.map((column) => `column:${column.name}`)}
          strategy={horizontalListSortingStrategy}
        >
          <div className="-mx-1 flex items-start gap-3 overflow-x-auto px-1 pb-2">
            {placed.map((column, index) => (
              <BoardColumnView
                key={column.name}
                column={column}
                count={cardsByColumn.get(column.name)?.length ?? 0}
                index={index}
                columnCount={placed.length}
                dropState={
                  active?.type !== "card" || reachable === null
                    ? "idle"
                    : reachable.has(column.name)
                      ? "reachable"
                      : "unreachable"
                }
                onReorder={(steps) => reorder(column.name, steps)}
              >
                {(cardsByColumn.get(column.name) ?? []).map((entry) => {
                  const key = boardCardKey(entry);
                  return (
                    <BoardCard
                      key={key}
                      cardKey={key}
                      entry={entry}
                      selected={key === selectedKey}
                      moving={pending.has(key)}
                      focus={key === focusKey}
                      onFocused={() => setFocusKey(null)}
                      onSelect={onSelect}
                      onIntent={onIntent}
                      onMove={(target) => void move(entry, target)}
                    />
                  );
                })}
              </BoardColumnView>
            ))}
          </div>
        </SortableContext>
        <DragOverlay dropAnimation={null}>
          {draggedEntry ? <BoardCardFace entry={draggedEntry} lifted /> : null}
        </DragOverlay>
      </DndContext>
      {footer}
    </div>
  );
}

function BoardColumnView({
  column,
  count,
  index,
  columnCount,
  dropState,
  onReorder,
  children,
}: {
  column: BoardColumn;
  count: number;
  index: number;
  columnCount: number;
  dropState: "idle" | "reachable" | "unreachable";
  onReorder: (steps: number) => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const name = column.name;
  const data: BoardColumnData = { type: "column", name };
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging, isOver } =
    useSortable({ id: `column:${name}`, data });
  const presentation = issueStatePresentation({ name, category: column.category });
  return (
    <section
      ref={setNodeRef}
      aria-label={name}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-lg border border-transparent bg-muted/40",
        isDragging && "relative z-10 shadow-md",
        dropState === "reachable" && "border-primary/40",
        dropState === "reachable" && isOver && "border-primary bg-primary/5",
        dropState === "unreachable" && "opacity-45",
      )}
    >
      <header className="flex items-center gap-1 py-1.5 ps-1.5 pe-1">
        <span
          ref={setActivatorNodeRef}
          {...listeners}
          aria-hidden
          className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/70 hover:text-foreground active:cursor-grabbing"
        >
          <GripVerticalIcon className="size-3.5" />
        </span>
        <presentation.Icon
          aria-hidden
          className={cn("size-3.5 shrink-0", presentation.toneClassName)}
        />
        <h3 className="min-w-0 flex-1 truncate text-xs font-medium">{name}</h3>
        <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          disabled={index === 0}
          aria-label={gt`Move the ${{ name }} column left`}
          onClick={() => onReorder(-1)}
        >
          <ArrowLeftIcon />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          disabled={index === columnCount - 1}
          aria-label={gt`Move the ${{ name }} column right`}
          onClick={() => onReorder(1)}
        >
          <ArrowRightIcon />
        </Button>
      </header>
      <div className="flex min-h-16 flex-col gap-1.5 px-1.5 pb-1.5">
        {children}
        {count === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
            <T>No issues</T>
          </p>
        ) : null}
      </div>
    </section>
  );
}

function BoardCard({
  cardKey,
  entry,
  selected,
  moving,
  focus,
  onFocused,
  onSelect,
  onIntent,
  onMove,
}: {
  cardKey: string;
  entry: EnvironmentIssueEntry;
  selected: boolean;
  moving: boolean;
  focus: boolean;
  onFocused: () => void;
  onSelect: (entry: IssueRowTarget) => void;
  onIntent: (entry: IssueRowTarget | null) => void;
  onMove: (target: string) => void;
}) {
  const canWrite = useAtomValue(issueEnvironment.setState.permissionAtom(entry.environmentId));
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `card:${cardKey}`,
    data: { type: "card", key: cardKey } satisfies DragData,
    disabled: !canWrite || moving,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn("relative", isDragging && "opacity-40")}
      onPointerEnter={() => onIntent(entry)}
      onPointerLeave={() => onIntent(null)}
    >
      <button
        type="button"
        // Focus follows a card into its new column after a move.
        ref={(node) => {
          if (focus && node !== null) {
            node.focus();
            onFocused();
          }
        }}
        aria-current={selected ? "true" : undefined}
        aria-busy={moving || undefined}
        onClick={() => onSelect(entry)}
        onFocus={() => onIntent(entry)}
        className="block w-full rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <BoardCardFace entry={entry} selected={selected} moving={moving} />
      </button>
      <BoardCardMoveMenu entry={entry} disabled={!canWrite || moving} onMove={onMove} />
    </div>
  );
}

function BoardCardFace({
  entry,
  selected = false,
  moving = false,
  lifted = false,
}: {
  entry: EnvironmentIssueEntry;
  selected?: boolean;
  moving?: boolean;
  lifted?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-md border bg-card p-2.5 pe-9",
        selected ? "border-primary/60 bg-accent" : "border-border hover:bg-accent/60",
        moving && "border-dashed",
        lifted && "cursor-grabbing shadow-lg",
      )}
    >
      <span className="text-xs tabular-nums text-muted-foreground">{entry.displayKey}</span>
      <span className="line-clamp-3 text-sm leading-snug">{entry.title}</span>
      {entry.assignees.length > 0 || entry.commentCount > 0 ? (
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {entry.assignees.length > 0 ? (
            <span className="flex items-center -space-x-1">
              {entry.assignees.slice(0, 3).map((assignee) => (
                <PullRequestActorAvatar
                  key={assignee.login}
                  actor={assignee}
                  className="ring-1 ring-background"
                />
              ))}
            </span>
          ) : null}
          {entry.commentCount > 0 ? (
            <span className="inline-flex items-center gap-0.5 tabular-nums">
              <MessageSquareIcon aria-hidden className="size-3" />
              {entry.commentCount}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

/** The keyboard way to move a card; it reads the reachable statuses when opened. */
function BoardCardMoveMenu({
  entry,
  disabled,
  onMove,
}: {
  entry: EnvironmentIssueEntry;
  disabled: boolean;
  onMove: (target: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [open, setOpen] = useState(false);
  const canWrite = useAtomValue(issueEnvironment.setState.permissionAtom(entry.environmentId));
  const detail = useEnvironmentQuery(open ? detailAtomFor(entry) : null);
  const access = detail.data === null ? null : issueWriteAccess(detail.data, canWrite, messages);
  const issue = entry.displayKey;
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        aria-label={gt`Move ${{ issue }} to…`}
        disabled={disabled}
        // Keeps the press from starting a drag of the card underneath.
        onPointerDown={(event) => event.stopPropagation()}
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            className="absolute end-1.5 top-1.5"
          />
        }
      >
        <ArrowRightLeftIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {access === null ? (
          <MenuItem disabled>{detail.error ?? <T>Loading…</T>}</MenuItem>
        ) : access.states.length === 0 ? (
          <MenuItem disabled>{access.blocked ?? <T>No other status to move to</T>}</MenuItem>
        ) : (
          access.states.map((state) => {
            const presentation = issueStatePresentation(state);
            return (
              <MenuItem key={state.name} onClick={() => onMove(state.name)}>
                <presentation.Icon
                  aria-hidden
                  className={cn("size-3.5 shrink-0", presentation.toneClassName)}
                />
                {state.name}
              </MenuItem>
            );
          })
        )}
      </MenuPopup>
    </Menu>
  );
}
