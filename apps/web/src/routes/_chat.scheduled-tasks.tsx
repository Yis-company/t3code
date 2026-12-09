import { createFileRoute } from "@tanstack/react-router";

import { ScheduledTasksPage } from "../components/settings/ScheduledTasksPage";
import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";

export const Route = createFileRoute("/_chat/scheduled-tasks")({
  validateSearch: validateScheduledTasksSearch,
  component: ScheduledTasksPage,
});
