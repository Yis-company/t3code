import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { issueTrackerBindings } from "@t3tools/client-runtime/state/issue-trackers";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import type { EnvironmentId, IssueDetail, IssueRef, ProjectId } from "@t3tools/contracts";
import { T } from "gt-react";
import { SquarePenIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useProjects } from "~/state/entities";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useEnvironmentScope } from "~/state/session";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuTrigger,
} from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { startThreadProjects, tracksByBinding } from "./issueStartThread.logic";

type Choice = { readonly id: ProjectId; readonly title: string };

/**
 * Opens a draft about the issue, asking which project when several are bound to its scope. The
 * issue stays linked through the project it was read through. Keyed by issue, so a lookup that
 * settles after the user moved on finds the button unmounted and opens nothing.
 */
export function IssueStartThreadButton({
  environmentId,
  reference,
  issue,
}: {
  environmentId: EnvironmentId;
  reference: IssueRef & { readonly host: string };
  issue: Pick<IssueDetail, "url" | "displayKey" | "title">;
}) {
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const reading = projects.find((project) => project.id === reference.projectId);
  const handleNewThread = useNewThreadHandler();
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<{
    readonly projects: ReadonlyArray<Choice>;
    readonly suggestedId: ProjectId | null;
  } | null>(null);
  const mounted = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks unmount so a late lookup opens nothing
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!canOperate || reading === undefined) return null;

  const startIn = (projectId: ProjectId) => {
    setChoices(null);
    void handleNewThread(scopeProjectRef(environmentId, projectId), {
      prompt: `${issue.displayKey}: ${issue.title}\n\n${issue.url}`,
      issue: {
        tracker: reference.tracker,
        host: reference.host,
        scope: reference.scope,
        key: reference.key,
        projectId: reference.projectId,
        url: issue.url,
        displayKey: issue.displayKey,
        title: issue.title,
      },
    });
  };

  const start = async () => {
    if (busy || choices !== null) return;
    if (!tracksByBinding(reference.tracker) || projects.length <= 1) {
      startIn(reading.id);
      return;
    }
    setBusy(true);
    const connections = await executeAtomQuery(
      appAtomRegistry,
      issueTrackerEnvironment.connections({ environmentId, input: {} }),
      { reportFailure: false },
    );
    if (!mounted.current) return;
    setBusy(false);
    const ranked =
      connections._tag === "Success"
        ? startThreadProjects(reference, projects, issueTrackerBindings(connections.value))
        : null;
    if (ranked === null || ranked.projects.length <= 1) startIn(reading.id);
    else setChoices(ranked);
  };

  return (
    <Menu
      open={choices !== null}
      onOpenChange={(open) => {
        if (!open) setChoices(null);
      }}
    >
      <MenuTrigger render={<Button size="sm" disabled={busy} />} onClick={() => void start()}>
        {busy ? <Spinner /> : <SquarePenIcon aria-hidden />}
        <T>Start thread</T>
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuGroup>
          <MenuGroupLabel>
            <T>Start thread in…</T>
          </MenuGroupLabel>
          {choices?.projects.map((project) => (
            <MenuItem key={project.id} onClick={() => startIn(project.id)}>
              <MenuItemLabel>{project.title}</MenuItemLabel>
              {project.id === choices.suggestedId ? (
                <Badge size="sm" variant="info">
                  <T>Suggested</T>
                </Badge>
              ) : null}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
