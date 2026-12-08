import {
  IssueTrackerAccountId,
  IssueTrackerKind,
  ProjectId,
  type IssueTrackerProjectBinding,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { startThreadProjects } from "./issueStartThread.logic";

const jira = IssueTrackerKind.make("jira");
const project = (id: string, title: string) => ({ id: ProjectId.make(id), title });
const bind = (
  scope: string,
  extra: Partial<IssueTrackerProjectBinding> = {},
): IssueTrackerProjectBinding => ({ tracker: jira, scope, ...extra });

const reading = project("reader", "zeta reader");
const projects = [
  reading,
  project("api", "api-server"),
  project("web", "web-app"),
  project("other-site", "other site"),
  project("unrelated", "unrelated"),
];
const reference = { projectId: reading.id, tracker: jira, scope: "ENG" };

describe("startThreadProjects", () => {
  it("offers same-account projects bound to the scope, the main-scope one first and suggested", () => {
    const result = startThreadProjects(reference, projects, {
      reader: bind("OPS", { additionalScopes: ["ENG"] }),
      api: bind("PLAT", { additionalScopes: ["eng"] }),
      web: bind("eng"),
      "other-site": bind("ENG", { accountId: IssueTrackerAccountId.make("second-site") }),
      unrelated: bind("OPS"),
    });

    expect(result.projects.map((candidate) => candidate.id)).toEqual(["web", "api", "reader"]);
    expect(result.suggestedId).toBe("web");
  });

  it("suggests nothing when several projects share the main scope", () => {
    const result = startThreadProjects(reference, projects, {
      reader: bind("ENG"),
      web: bind("ENG"),
    });

    expect(result.suggestedId).toBeNull();
    expect(result.projects.map((candidate) => candidate.id)).toEqual(["web", "reader"]);
  });

  it("offers only the reading project when it has no binding for the tracker", () => {
    const result = startThreadProjects(reference, projects, { web: bind("ENG") });

    expect(result.projects).toEqual([reading]);
  });
});
