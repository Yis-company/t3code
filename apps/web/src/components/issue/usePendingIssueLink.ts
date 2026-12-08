import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { DraftPendingIssue } from "~/composerDraftStore";
import { m } from "~/i18n/messages";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { issueEnvironment } from "~/state/issues";
import { environmentServerConfigsAtom } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { toastManager } from "../ui/toast";

/** Links a draft's pending issue to the thread it became. The thread already runs either way. */
export function usePendingIssueLink() {
  const link = useAtomCommand(threadEnvironment.linkIssue, { reportFailure: false });
  return async (environmentId: EnvironmentId, threadId: ThreadId, issue: DraftPendingIssue) => {
    const result = await link({
      environmentId,
      input: { threadId, ...issue, source: "manual" },
    });
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: m(msg("Could not link the issue")),
        description: readableFailure(
          squashAtomCommandFailure(result),
          m(msg("The server refused it.")),
        ),
      });
      return;
    }
    const capabilities = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId)
      ?.environment.capabilities;
    if (capabilities?.issueLinkedThreads !== true) return;
    const { tracker, host, scope, key } = issue;
    appAtomRegistry.refresh(
      issueEnvironment.linkedThreads({ environmentId, input: { tracker, host, scope, key } }),
    );
  };
}
