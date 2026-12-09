import { useGT } from "gt-react";
import type { ComponentType } from "react";

import { isElectron } from "../../env";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

/** The main area while a sidebar list has nothing open. */
export function SidebarDetailEmpty({
  title,
  message,
  Icon,
}: {
  readonly title: string;
  readonly message: string;
  readonly Icon: ComponentType<{ className?: string }>;
}) {
  const gt = useGT();
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background">
      <WorkspacePageHeader electron={isElectron} className="relative bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`${{ title }} breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">{title}</h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <Empty className="min-h-0 flex-1">
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>{message}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    </div>
  );
}
