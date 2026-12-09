import { useEffect, useRef, type ReactNode } from "react";

const FIND_BLOCKER_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [aria-modal="true"], dialog[open], [data-keybinding-capture]';

/** A page's search, filters and list, drawn in the sidebar while the icon rail shows. */
export function SidebarListPane({
  label,
  searchInput,
  toolbar,
  children,
}: {
  readonly label: string;
  readonly searchInput: ReactNode;
  readonly toolbar: ReactNode;
  readonly children: ReactNode;
}) {
  const searchRef = useRef<HTMLDivElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener focuses the sidebar search on Cmd/Ctrl+F
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key.toLowerCase() !== "f" || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest(FIND_BLOCKER_SELECTOR)) return;
      const input = searchRef.current?.querySelector("input");
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <section aria-label={label} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-3 pb-2">
        <div ref={searchRef}>{searchInput}</div>
        <div className="flex flex-wrap items-center gap-1.5">{toolbar}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-3">{children}</div>
    </section>
  );
}
