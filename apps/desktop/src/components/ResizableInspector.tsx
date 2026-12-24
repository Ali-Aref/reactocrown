import { PanelBottom, PanelRight, X } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import type { InspectorPosition } from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

const KEYBOARD_STEP = 16;

function clampSize(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

interface ResizableInspectorProps {
  title: string;
  position: InspectorPosition;
  size: number;
  minSize: number;
  maxSize: number;
  onSizeCommit: (size: number) => void;
  onPositionChange: (position: InspectorPosition) => void;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  contentScrollable?: boolean;
  testId?: string;
}

export function ResizableInspector({
  title,
  position,
  size,
  minSize,
  maxSize,
  onSizeCommit,
  onPositionChange,
  onClose,
  children,
  footer,
  contentScrollable = true,
  testId,
}: ResizableInspectorProps) {
  const clampedProp = clampSize(size, minSize, maxSize);
  const [dragSize, setDragSize] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const displaySize = dragSize ?? clampedProp;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const commitSize = (nextSize: number) => {
    onSizeCommit(clampSize(nextSize, minSize, maxSize));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    dragCleanupRef.current?.();

    const startCoordinate = position === "right" ? event.clientX : event.clientY;
    const startSize = displaySize;
    const computeNext = (clientCoordinate: number) =>
      clampSize(startSize + (startCoordinate - clientCoordinate), minSize, maxSize);

    const handleMove = (moveEvent: globalThis.PointerEvent) => {
      setDragSize(computeNext(position === "right" ? moveEvent.clientX : moveEvent.clientY));
    };

    const handleUp = (upEvent: globalThis.PointerEvent) => {
      const next = computeNext(position === "right" ? upEvent.clientX : upEvent.clientY);
      cleanup();
      setDragSize(null);
      commitSize(next);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      dragCleanupRef.current = null;
      setDragging(false);
    };

    dragCleanupRef.current = cleanup;
    setDragging(true);
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    const step = event.shiftKey ? KEYBOARD_STEP * 3 : KEYBOARD_STEP;

    if (event.key === "Home") {
      next = minSize;
    } else if (event.key === "End") {
      next = maxSize;
    } else if (position === "right") {
      if (event.key === "ArrowLeft") {
        next = displaySize + step;
      } else if (event.key === "ArrowRight") {
        next = displaySize - step;
      }
    } else if (event.key === "ArrowUp") {
      next = displaySize + step;
    } else if (event.key === "ArrowDown") {
      next = displaySize - step;
    }

    if (next === null) {
      return;
    }
    event.preventDefault();
    commitSize(next);
  };

  const isRight = position === "right";
  const nextPosition: InspectorPosition = isRight ? "bottom" : "right";
  const dockLabel = isRight ? "Dock inspector to bottom" : "Dock inspector to right";
  const orientation = isRight ? "vertical" : "horizontal";

  return (
    <div
      data-testid={testId}
      className={cn(
        "flex min-h-0 min-w-0 shrink-0",
        isRight ? "h-full flex-row" : "w-full flex-col",
      )}
    >
      <div
        role="separator"
        aria-label="Resize inspector"
        aria-orientation={orientation}
        aria-valuemin={minSize}
        aria-valuemax={maxSize}
        aria-valuenow={displaySize}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onKeyDown={handleKeyDown}
        className={cn(
          "group relative flex shrink-0 touch-none items-center justify-center outline-none",
          isRight ? "w-1.5 cursor-col-resize" : "h-1.5 cursor-row-resize",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "rounded-full transition-colors duration-150",
            isRight ? "h-8 w-[2px]" : "h-[2px] w-8",
            dragging
              ? "bg-primary"
              : "bg-transparent group-hover:bg-border-strong group-focus-visible:bg-primary",
          )}
        />
      </div>

      <aside
        aria-label={title}
        style={isRight ? { width: displaySize } : { height: displaySize }}
        className={cn(
          "flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface",
          isRight ? "border-l border-border" : "border-t border-border",
        )}
      >
        <header className="flex h-[38px] shrink-0 items-center gap-0.5 border-b border-border pl-3 pr-2">
          <h2 className="min-w-0 flex-1 truncate font-display text-[15px] font-medium leading-[22px] text-foreground">
            {title}
          </h2>
          <button
            type="button"
            aria-label={dockLabel}
            title={dockLabel}
            onClick={() => onPositionChange(nextPosition)}
            className="inline-flex size-[26px] items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
          >
            {isRight ? (
              <PanelBottom aria-hidden="true" className="size-3.5" />
            ) : (
              <PanelRight aria-hidden="true" className="size-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label="Close inspector"
            title="Close inspector (Esc)"
            onClick={onClose}
            className="inline-flex size-[26px] items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </header>
        <div
          className={cn(
            "min-h-0 flex-1",
            contentScrollable ? "overflow-auto" : "flex flex-col overflow-hidden",
          )}
        >
          {children}
        </div>
        {footer ? (
          <div className="flex h-[42px] shrink-0 items-center gap-1.5 border-t border-border bg-surface px-2.5">
            {footer}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
