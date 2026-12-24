import { Lock, Search } from "lucide-react";
import { useRouteStore } from "@/app/router";
import { Kbd } from "@/components/ui/kbd";
import { Logo } from "@/components/Logo";
import { WindowControls } from "@/features/shell/WindowControls";
import { useWindowControls } from "@/features/shell/use-window-controls";
import { modShortcut } from "@/lib/platform";

export function TitleBar({ onOpenPalette }: { onOpenPalette: () => void }) {
  const route = useRouteStore((state) => state.route);
  const { isTauri, toggleMaximize } = useWindowControls();
  const isWelcome = route === "welcome";

  const handleDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!isTauri) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input")) {
      return;
    }
    void toggleMaximize();
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleDoubleClick}
      className="relative flex h-[40px] shrink-0 select-none items-center gap-[10px] border-b border-border bg-sidebar pl-3 pr-2"
    >
      {isWelcome ? (
        <>
          <div
            data-tauri-drag-region
            className="pointer-events-none flex min-w-0 flex-1 items-center gap-[10px]"
          >
            <Logo size="sm" />
            <span className="ml-1 inline-flex h-[18px] shrink-0 items-center rounded-[3px] bg-surface-elevated px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.05em] text-muted">
              First run
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-[11px] leading-4 text-muted">
            <Lock aria-hidden="true" className="size-3" />
            <span>Local-first · no account required</span>
          </div>
        </>
      ) : (
        <>
          <div data-tauri-drag-region className="pointer-events-none flex shrink-0 items-center">
            <Logo size="sm" />
          </div>
          <div
            data-tauri-drag-region
            aria-hidden="true"
            className="pointer-events-none h-4 w-px shrink-0 bg-border"
          />
          <div
            data-tauri-drag-region
            className="pointer-events-none flex min-w-0 flex-1 items-center gap-1.5"
          >
            <span className="truncate text-[13px] font-medium leading-5 text-secondary">
              Demo workspace
            </span>
            <span className="hidden text-[13px] leading-5 text-muted xl:inline">/</span>
            <span className="hidden truncate text-[13px] leading-5 text-muted xl:inline">
              Demo fixture (fictional)
            </span>
          </div>
          <div className="ml-2 flex shrink-0 items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
            <span
              className="hidden text-[12px] leading-4 text-secondary sm:inline"
              title="The local connection server arrives in Sprint 02."
            >
              Server not started
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label={`Open command palette (${modShortcut("K")})`}
            aria-keyshortcuts="Control+K Meta+K"
            className="flex h-[26px] w-[232px] shrink-0 items-center gap-2 rounded-[4px] border border-border bg-surface px-2 text-left text-[12px] leading-4 text-muted transition-colors duration-150 hover:border-border-strong hover:text-secondary"
          >
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">Search or jump to…</span>
            <Kbd className="shrink-0">{modShortcut("K")}</Kbd>
          </button>
        </>
      )}
      <WindowControls />
    </header>
  );
}
