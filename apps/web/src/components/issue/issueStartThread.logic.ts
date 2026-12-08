import {
  issueTrackerBindingScopes,
  type IssueRef,
  type IssueTrackerProjectBinding,
  type ProjectId,
} from "@t3tools/contracts";

/** Trackers a project links to by scope in Settings; git-host issues belong to their checkout. */
const STANDALONE_TRACKERS: ReadonlySet<string> = new Set(["jira", "linear"]);

export function tracksByBinding(tracker: string): boolean {
  return STANDALONE_TRACKERS.has(tracker);
}

interface CandidateProject {
  readonly id: ProjectId;
  readonly title: string;
}

/**
 * The projects a thread about this issue could start in: the one the issue was read through,
 * plus every project bound to the issue's scope through the same tracker account, since keys
 * like `ENG` repeat across sites. `suggestedId` is set only when one project has the scope as
 * its main scope, so the badge never picks between equals.
 */
export function startThreadProjects<Project extends CandidateProject>(
  reference: Pick<IssueRef, "projectId" | "tracker" | "scope">,
  projects: ReadonlyArray<Project>,
  bindings: Readonly<Record<string, IssueTrackerProjectBinding>>,
): { readonly projects: ReadonlyArray<Project>; readonly suggestedId: ProjectId | null } {
  const reading = projects.find((project) => project.id === reference.projectId);
  const readingBinding = bindings[reference.projectId];
  if (readingBinding?.tracker !== reference.tracker) {
    return { projects: reading ? [reading] : [], suggestedId: null };
  }
  const scope = reference.scope.toLowerCase();
  const sameAccount = (binding: IssueTrackerProjectBinding | undefined) =>
    binding?.tracker === readingBinding.tracker && binding.accountId === readingBinding.accountId;
  const candidates = projects.filter((project) => {
    if (project.id === reference.projectId) return true;
    const binding = bindings[project.id];
    return (
      sameAccount(binding) &&
      issueTrackerBindingScopes(binding!).some((key) => key.toLowerCase() === scope)
    );
  });
  const main = candidates.filter((project) => {
    const binding = bindings[project.id];
    return sameAccount(binding) && binding!.scope.toLowerCase() === scope;
  });
  const suggestedId = main.length === 1 ? main[0]!.id : null;
  const ordered = candidates.toSorted((left, right) =>
    left.id === suggestedId
      ? -1
      : right.id === suggestedId
        ? 1
        : left.title.localeCompare(right.title),
  );
  return { projects: ordered, suggestedId };
}
