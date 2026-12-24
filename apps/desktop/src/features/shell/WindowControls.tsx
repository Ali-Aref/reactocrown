import { Minus, Square, X } from "lucide-react";
import { useWindowControls } from "@/features/shell/use-window-controls";

const CONTROL_CLASS =
  "inline-flex size-[26px] items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground";

export function WindowControls() {
  const { isMaximized, minimize, toggleMaximize, close } = useWindowControls();

  return (
    <div className="flex h-[26px] shrink-0 items-center">
      <button
        type="button"
        aria-label="Minimize window"
        title="Minimize"
        className={CONTROL_CLASS}
        onClick={() => {
          void minimize();
        }}
      >
        <Minus aria-hidden="true" className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={isMaximized ? "Restore window" : "Maximize window"}
        title={isMaximized ? "Restore" : "Maximize"}
        className={CONTROL_CLASS}
        onClick={() => {
          void toggleMaximize();
        }}
      >
        <Square aria-hidden="true" className="size-[11px]" />
      </button>
      <button
        type="button"
        aria-label="Close window"
        title="Close"
        className={`${CONTROL_CLASS} hover:bg-error hover:text-white`}
        onClick={() => {
          void close();
        }}
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}
