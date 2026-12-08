import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import type { EnvironmentId, IssueDetail, IssueRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { SquarePenIcon } from "lucide-react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useProjects } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** Opens a draft about the issue in the project it is read through; the first send links them. */
export function IssueStartThreadButton({
  environmentId,
  reference,
  issue,
}: {
  environmentId: EnvironmentId;
  reference: IssueRef & { readonly host: string };
  issue: Pick<IssueDetail, "url" | "displayKey" | "title">;
}) {
  const gt = useGT();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const project = useProjects().find(
    (candidate) =>
      candidate.environmentId === environmentId && candidate.id === reference.projectId,
  );
  const handleNewThread = useNewThreadHandler();
  if (!canOperate || project === undefined) return null;

  const label = gt`Start thread for ${{ issue: issue.displayKey }} in ${{ project: project.title }}`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={label}
          onClick={() =>
            void handleNewThread(scopeProjectRef(environmentId, project.id), {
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
            })
          }
        />
      }
      label={label}
    >
      <SquarePenIcon aria-hidden className="size-3.5" />
    </SharedTooltipTrigger>
  );
}
