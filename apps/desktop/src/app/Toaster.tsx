import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useToastStore, type ToastItem, type ToastVariant } from "@/app/toast-store";
import { cn } from "@/lib/utils";

const VARIANT_META: Record<ToastVariant, { icon: typeof Info; iconClass: string; label: string }> =
  {
    info: { icon: Info, iconClass: "text-info", label: "Information" },
    success: { icon: CheckCircle2, iconClass: "text-success", label: "Success" },
    error: { icon: AlertCircle, iconClass: "text-error", label: "Error" },
  };

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: () => void }) {
  const meta = VARIANT_META[toast.variant];
  const Icon = meta.icon;
  return (
    <div
      role="status"
      className="pointer-events-auto flex items-start gap-2.5 rounded-[4px] border border-border-strong bg-surface-elevated p-3 shadow-[var(--shadow-panel)]"
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", meta.iconClass)} />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium leading-snug text-foreground">{toast.title}</p>
        {toast.description ? (
          <p className="mt-0.5 text-[12px] leading-snug text-secondary">{toast.description}</p>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={`Dismiss ${meta.label.toLowerCase()} notification`}
        onClick={onDismiss}
        className="-mr-1 -mt-1 inline-flex size-6 shrink-0 items-center justify-center rounded-[3px] text-muted hover:bg-surface-hover hover:text-foreground"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);
  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed bottom-9 right-3 z-[80] flex w-[min(340px,calc(100vw-24px))] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onDismiss={() => dismissToast(toast.id)} />
      ))}
    </div>
  );
}
