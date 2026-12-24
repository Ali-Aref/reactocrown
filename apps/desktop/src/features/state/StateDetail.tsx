import { AlertTriangle, Braces, Pencil, RotateCw } from "lucide-react";
import { useMemo, useState } from "react";
import type { JsonValue } from "@reactocrown/protocol";
import { CopyButton } from "@/components/CopyButton";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import {
  isStatePathAllowed,
  latestChangeForPath,
  parseStateEditInput,
  readStateValueAtPath,
  stateEditAllowedForValue,
  stateValueType,
} from "@/features/state/state-path";
import type { StateStoreDetail } from "@/features/state/state-types";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

interface StateDetailProps {
  detail: StateStoreDetail;
  isLive: boolean;
  isDemo?: boolean;
  capabilityAvailable: boolean;
  selectedPath: string | null;
  onEditValue: (
    path: string,
    value: string | number | boolean,
  ) => Promise<{ ok: boolean; error?: string }>;
}

function copyTextForValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return "[Value could not be serialized for copy]";
  }
}

function valueForDisplay(value: JsonValue | undefined, present: boolean): string {
  if (!present) {
    return "Not present in the current snapshot";
  }
  if (value === undefined) {
    return "Not captured";
  }
  return copyTextForValue(value);
}

export function StateDetail({
  detail,
  isLive,
  isDemo = false,
  capabilityAvailable,
  selectedPath,
  onEditValue,
}: StateDetailProps) {
  const store = detail;
  const selection = useMemo(() => {
    if (selectedPath === null) {
      return { found: false, value: undefined };
    }
    return readStateValueAtPath(store.snapshot, selectedPath);
  }, [selectedPath, store.snapshot]);
  const latestChange =
    selectedPath === null ? null : latestChangeForPath(store.changes, selectedPath);
  const pathAllowed =
    selectedPath !== null &&
    selectedPath.length > 0 &&
    isStatePathAllowed(selectedPath, store.allowedPaths);
  const valueEditable = selection.found && stateEditAllowedForValue(selection.value);

  let readOnlyReason: string | null = null;
  if (selectedPath === null) {
    readOnlyReason = null;
  } else if (isDemo) {
    readOnlyReason = "Demo fixture is fictional and read-only. State edits are unavailable.";
  } else if (!isLive) {
    readOnlyReason = "Historical sessions are read-only. State edits are unavailable.";
  } else if (!capabilityAvailable) {
    readOnlyReason = "The connected application did not report state capability.";
  } else if (!store.editable) {
    readOnlyReason = "Read-only. The connected adapter has not enabled edits for this store.";
  } else if (!pathAllowed) {
    readOnlyReason = "Read-only path. It is not in the adapter allowlist for this store.";
  } else if (!selection.found) {
    readOnlyReason = "This path is not present in the current snapshot.";
  } else if (!valueEditable) {
    readOnlyReason = "Only primitive string, number or boolean values can be edited.";
  }
  const canEdit = selectedPath !== null && readOnlyReason === null;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  const openEditDialog = () => {
    if (typeof selection.value === "string") {
      setDraft(selection.value);
    } else if (typeof selection.value === "number" || typeof selection.value === "boolean") {
      setDraft(String(selection.value));
    } else {
      setDraft("");
    }
    setFormError(null);
    setDialogOpen(true);
  };

  const submitEdit = async () => {
    if (selectedPath === null || !selection.found || applying) {
      return;
    }
    const parsed = parseStateEditInput(selection.value, draft);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }
    setFormError(null);
    setApplying(true);
    try {
      const result = await onEditValue(selectedPath, parsed.value);
      if (!result.ok) {
        setFormError(result.error ?? "The state edit was rejected.");
        return;
      }
      setDialogOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error && error.message.length > 0
          ? error.message
          : "The state edit request failed.",
      );
    } finally {
      setApplying(false);
    }
  };

  if (selectedPath === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        <div className="flex items-center gap-2 text-[11px] leading-4 text-muted">
          <Braces aria-hidden="true" className="size-3.5 shrink-0" />
          Select a property in the state tree to inspect its current and previous value.
        </div>
        <FieldList
          style="inspector"
          fields={[
            { label: "Store", value: store.name },
            { label: "Store ID", value: store.storeId },
            { label: "Revision", value: `r${store.revision}` },
            { label: "State size", value: formatBytes(store.snapshotBytes) },
            { label: "Updates", value: store.updateCount.toLocaleString() },
            { label: "Last update", value: formatFullTimestampMs(store.updatedAtMs) },
            { label: "Changes captured", value: store.changeCount.toLocaleString() },
            { label: "Mode", value: store.editable ? "Edits allowed (allowlist)" : "Read-only" },
          ]}
        />
        {store.editable ? (
          <div className="rounded-[4px] border border-border bg-background p-2.5">
            <div className="text-[11px] font-semibold leading-4 text-secondary">
              Editable allowlist
            </div>
            <ul className="mt-1.5 flex flex-wrap gap-1">
              {store.allowedPaths.map((path) => (
                <li
                  key={path}
                  className="rounded-[3px] border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-4 text-primary"
                >
                  {path}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {store.snapshotTruncated ? (
          <div className="flex items-start gap-1.5 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-warning">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            The captured snapshot was truncated to stay within capture and storage limits.
          </div>
        ) : null}
        {store.resyncRequired ? (
          <div className="flex items-start gap-1.5 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-warning">
            <RotateCw aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />A revision gap was
            detected. Refresh requests a fresh snapshot from the connected application.
          </div>
        ) : null}
        <div>
          <div className="mb-1.5 text-[11px] font-semibold leading-4 text-muted">
            Current snapshot
          </div>
          <JsonView value={store.snapshot} className="max-h-[320px]" />
        </div>
      </div>
    );
  }

  const pathLabel = selectedPath.length > 0 ? selectedPath : "state";
  const currentPresent = selection.found;
  const currentText = copyTextForValue(selection.value);
  const previousPresent = Boolean(latestChange && "previous" in latestChange);
  const previousText = valueForDisplay(latestChange?.previous, previousPresent);
  const hasDiff = latestChange !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-[0.05em] text-muted">Selected path</div>
          <div className="break-all font-mono text-[12px] leading-[18px] text-foreground">
            {pathLabel}
          </div>
        </div>
        <CopyButton text={selectedPath} label="path" />
        <CopyButton text={currentText} label="value" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="neutral" className="font-mono uppercase tracking-[0.04em]">
          {stateValueType(selection.value)}
        </Badge>
        <Badge tone={isLive ? "info" : "neutral"} className="font-mono uppercase tracking-[0.04em]">
          {isLive ? "Live" : "History · read-only"}
        </Badge>
        {latestChange ? (
          <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
            Changed r{latestChange.revision}
          </Badge>
        ) : null}
      </div>

      <section aria-label="Current value">
        <h3 className="mb-1.5 text-[11px] font-semibold leading-4 text-secondary">Current value</h3>
        <JsonView value={currentPresent ? selection.value : "Not present in current snapshot"} />
      </section>

      <section aria-label="Previous value and diff">
        <h3 className="mb-1.5 text-[11px] font-semibold leading-4 text-secondary">
          Previous value &amp; diff
        </h3>
        {hasDiff ? (
          <div className="grid gap-2">
            <div className="rounded-[4px] border border-border bg-background p-2">
              <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.04em] text-muted">
                <span>Previous</span>
                <span>
                  {latestChange.kind === "delete" ? "deleted" : "replaced"} · r
                  {latestChange.revision}
                </span>
              </div>
              <JsonView value={previousText} />
            </div>
            <div className="rounded-[4px] border border-border bg-background p-2">
              <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.04em] text-muted">
                <span>Current</span>
                <span>r{store.revision}</span>
              </div>
              <JsonView value={currentText} />
            </div>
          </div>
        ) : (
          <p className="rounded-[4px] border border-dashed border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
            No previous value captured for this path yet. Previous/current differences appear when
            the application updates the store while connected.
          </p>
        )}
      </section>

      <section aria-label="Update metadata">
        <h3 className="mb-1.5 text-[11px] font-semibold leading-4 text-secondary">
          Last modification
        </h3>
        <FieldList
          style="inspector"
          fields={[
            {
              label: "Last update",
              value: formatFullTimestampMs(latestChange?.timestampMs ?? store.updatedAtMs),
            },
            {
              label: "Store revision",
              value: `r${store.revision}`,
            },
            {
              label: "Update count",
              value: store.updateCount.toLocaleString(),
            },
            {
              label: "Captured changes",
              value: store.changeCount.toLocaleString(),
            },
            {
              label: "Truncated",
              value: store.snapshotTruncated ? "Yes — bounded snapshot" : "No",
            },
          ]}
        />
      </section>

      <section
        aria-label="State editing"
        className="rounded-[4px] border border-border bg-background p-2.5"
      >
        {canEdit ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold leading-4 text-foreground">
                Explicitly enabled edit
              </div>
              <div className="text-[10px] leading-4 text-muted">
                Allowed by the connected adapter; requires confirmation.
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={openEditDialog}>
              <Pencil aria-hidden="true" className="size-3.5" />
              Edit value
            </Button>
          </div>
        ) : (
          <div className="text-[11px] leading-4 text-muted">
            {readOnlyReason ?? "Read-only inspection."}
          </div>
        )}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent closeLabel="Cancel state edit">
          <DialogHeader
            title="Confirm state edit"
            description="This modifies live application state through the connected SDK. The adapter validates the allowlisted path and value before applying it."
          />
          <DialogBody className="grid gap-3">
            <FieldList
              style="inspector"
              fields={[
                { label: "Store", value: `${store.name} (${store.storeId})` },
                { label: "Path", value: pathLabel },
                { label: "Expected revision", value: `r${store.revision}` },
              ]}
            />
            <div>
              <div className="mb-1 text-[11px] leading-4 text-muted">Current value</div>
              <JsonView value={copyTextForValue(selection.value)} />
            </div>
            <label className="grid gap-1 text-[11px] leading-4 text-secondary">
              New value
              {typeof selection.value === "string" ? (
                <textarea
                  aria-label="New state value"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={3}
                  maxLength={1024}
                  className="w-full resize-y rounded-[4px] border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] text-foreground outline-none focus-visible:border-primary"
                />
              ) : typeof selection.value === "boolean" ? (
                <Select
                  ariaLabel="New state value"
                  value={draft === "false" ? "false" : "true"}
                  onValueChange={setDraft}
                  options={[
                    { value: "true", label: "true" },
                    { value: "false", label: "false" },
                  ]}
                />
              ) : (
                <Input
                  aria-label="New state value"
                  value={draft}
                  inputMode="decimal"
                  onChange={(event) => setDraft(event.target.value)}
                  className="font-mono"
                />
              )}
            </label>
            {formError ? (
              <div
                role="alert"
                className="rounded-[4px] border border-error/40 bg-error/10 px-2.5 py-1.5 text-[11px] leading-4 text-error"
              >
                {formError}
              </div>
            ) : (
              <p className="text-[10px] leading-4 text-muted">
                Type is preserved from the current value. Object, array and null values cannot be
                edited.
              </p>
            )}
            <div
              className={cn(
                "flex items-start gap-1.5 rounded-[4px] border border-border bg-surface p-2.5 text-[11px] leading-4 text-warning",
              )}
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              Only confirm if you intend to change the running application.
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDialogOpen(false)}
              disabled={applying}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void submitEdit()}
              disabled={applying}
            >
              {applying ? "Applying…" : "Confirm edit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
