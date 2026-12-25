import { usePreferencesStore } from "@/app/preferences-store";
import { AlertTriangle, Database, KeyRound, LoaderCircle, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import type { JsonValue } from "@reactocrown/protocol";
import { CodeBlock } from "@/components/CodeBlock";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import type {
  StorageKeyDetail,
  StorageProviderSummary,
  StorageWriteType,
} from "@/features/storage/storage-types";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

interface StorageDetailProps {
  provider: StorageProviderSummary;
  selectedKey: string | null;
  detail: StorageKeyDetail | null;
  isLoading: boolean;
  error: string | null;
  isLive: boolean;
  isDemo: boolean;
  capabilityAvailable: boolean;
  onRetry: () => void;
  onMutate: (params: {
    operation: "edit" | "delete";
    key: string;
    valueType?: StorageWriteType;
    value?: JsonValue;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const WRITABLE_TYPES: readonly StorageWriteType[] = ["string", "number", "boolean"];

function rawValueText(value: JsonValue): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2) ?? String(value);
}

function parseJsonString(value: JsonValue): { parsed: true; value: JsonValue } | { parsed: false } {
  if (typeof value !== "string") {
    return { parsed: true, value };
  }
  const trimmed = value.trim();
  if (!(
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  )) {
    return { parsed: false };
  }
  try {
    return { parsed: true, value: JSON.parse(value) as JsonValue };
  } catch {
    return { parsed: false };
  }
}

function typeLabel(type: string): string {
  switch (type) {
    case "buffer":
      return "binary buffer";
    default:
      return type;
  }
}

export function StorageDetail({
  provider,
  selectedKey,
  detail,
  isLoading,
  error,
  isLive,
  isDemo,
  capabilityAvailable,
  onRetry,
  onMutate,
}: StorageDetailProps) {
  const revealSensitiveValues = usePreferencesStore(
    (state) => state.preferences.revealSensitiveValues,
  );
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  if (selectedKey === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        <div className="flex items-center gap-2 text-[11px] leading-4 text-muted">
          <Database aria-hidden="true" className="size-3.5 shrink-0" />
          Select a key in the storage table to inspect its metadata and value.
        </div>
        <FieldList
          style="inspector"
          fields={[
            { label: "Provider", value: provider.name },
            { label: "Provider ID", value: provider.providerId },
            { label: "Adapter", value: provider.adapter },
            { label: "Readable types", value: provider.readableTypes.join(", ") || "None" },
            { label: "Writable types", value: provider.writableTypes.join(", ") || "None" },
            {
              label: "Mode",
              value: provider.mutationsEnabled
                ? "Mutations enabled (explicit allowlist)"
                : "Read-only (default)",
            },
            {
              label: "Captured keys",
              value: `${provider.capturedKeys.toLocaleString()} of ${provider.totalKeys.toLocaleString()} reported`,
            },
            {
              label: "Last refresh",
              value:
                provider.refreshedAtMs > 0
                  ? formatFullTimestampMs(provider.refreshedAtMs)
                  : "Not refreshed yet",
            },
          ]}
        />
        {provider.mutationsEnabled ? (
          <div className="rounded-[4px] border border-border bg-background p-2.5">
            <div className="text-[11px] font-semibold leading-4 text-secondary">
              Mutation allowlist
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {provider.canAdd ? <Badge tone="info">add</Badge> : null}
              {provider.canEdit ? <Badge tone="info">edit</Badge> : null}
              {provider.canDelete ? <Badge tone="info">delete</Badge> : null}
              {provider.canClear ? <Badge tone="warning">clear all</Badge> : null}
            </div>
            <ul className="mt-1.5 flex flex-wrap gap-1">
              {provider.allowedKeys.length === 0 ? (
                <li className="text-[11px] leading-4 text-muted">No per-key allowlist entries.</li>
              ) : (
                provider.allowedKeys.map((key) => (
                  <li
                    key={key}
                    className="rounded-[3px] border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-4 text-primary"
                  >
                    {key}
                  </li>
                ))
              )}
            </ul>
          </div>
        ) : (
          <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
            Read-only inspection. This provider has not explicitly enabled storage mutations.
          </div>
        )}
        {provider.keysTruncated ? (
          <div className="flex items-start gap-1.5 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-warning">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            The key listing was truncated at the adapter scan limit; search to narrow the results.
          </div>
        ) : null}
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading storage value…
      </div>
    );
  }

  if (error) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Storage value unavailable"
        description={error}
        action={
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        }
      />
    );
  }

  if (!detail) {
    return (
      <EmptyState
        icon={KeyRound}
        title="Storage key not captured"
        description="The selected key has no captured metadata in this session. Refresh the key listing while connected."
      />
    );
  }

  let readOnlyReason: string | null = null;
  if (isDemo) {
    readOnlyReason = "Demo fixture is fictional and read-only. Storage mutations are unavailable.";
  } else if (!isLive) {
    readOnlyReason = "Historical sessions are read-only. Storage mutations are unavailable.";
  } else if (!capabilityAvailable) {
    readOnlyReason = "The connected application did not report storage capability.";
  } else if (!provider.mutationsEnabled) {
    readOnlyReason = "Read-only. The connected adapter has not enabled storage mutations.";
  } else if (detail.masked) {
    readOnlyReason = revealSensitiveValues
      ? "Sensitive storage keys masked by storage configuration are read-only."
      : "Sensitive storage keys are masked while Show sensitive values is off and are read-only.";
  } else if (!provider.allowedKeys.includes(detail.key)) {
    readOnlyReason = "Read-only key. It is not in the provider allowlist.";
  } else if (detail.type === "unsupported") {
    readOnlyReason = "Unsupported storage types cannot be edited.";
  } else if (detail.type === "buffer") {
    readOnlyReason = "Binary buffers are read-only in the inspector.";
  } else if (detail.value === null) {
    readOnlyReason =
      "Value was not captured. Open this key while live to inspect or edit its current value.";
  }

  const writableType = WRITABLE_TYPES.includes(detail.type as StorageWriteType)
    ? (detail.type as StorageWriteType)
    : null;
  const canEdit =
    readOnlyReason === null && provider.canEdit && writableType !== null && detail.value !== null;
  const canDelete =
    !isDemo &&
    isLive &&
    capabilityAvailable &&
    provider.mutationsEnabled &&
    provider.canDelete &&
    !detail.masked &&
    provider.allowedKeys.includes(detail.key) &&
    detail.type !== "unsupported" &&
    detail.type !== "buffer";

  const rawText = detail.value !== null ? rawValueText(detail.value) : "";
  const parsedJson =
    detail.value !== null ? parseJsonString(detail.value) : { parsed: false as const };
  const valueText =
    detail.value === null
      ? "Not captured"
      : typeof detail.value === "string"
        ? detail.value
        : (JSON.stringify(detail.value, null, 2) ?? String(detail.value));

  const openEditDialog = () => {
    if (typeof detail.value === "string") {
      setDraft(detail.value);
    } else if (detail.value === null) {
      setDraft("");
    } else {
      setDraft(String(detail.value));
    }
    setFormError(null);
    setEditOpen(true);
  };

  const submitEdit = async () => {
    if (!canEdit || writableType === null) {
      return;
    }
    let parsedValue: JsonValue;
    if (writableType === "string") {
      if (Array.from(draft).length > 4096) {
        setFormError("String values must be at most 4096 characters.");
        return;
      }
      parsedValue = draft;
    } else if (writableType === "number") {
      const trimmed = draft.trim();
      if (trimmed.length === 0) {
        setFormError("Enter a finite number.");
        return;
      }
      const numberValue = Number(trimmed);
      if (!Number.isFinite(numberValue)) {
        setFormError("Enter a finite number.");
        return;
      }
      parsedValue = numberValue;
    } else {
      if (draft !== "true" && draft !== "false") {
        setFormError("Choose true or false.");
        return;
      }
      parsedValue = draft === "true";
    }
    setFormError(null);
    setApplying(true);
    try {
      const result = await onMutate({
        operation: "edit",
        key: detail.key,
        valueType: writableType,
        value: parsedValue,
      });
      if (!result.ok) {
        setFormError(result.error ?? "The storage edit was rejected.");
        return;
      }
      setEditOpen(false);
    } finally {
      setApplying(false);
    }
  };

  const submitDelete = async () => {
    if (!canDelete) {
      return;
    }
    setFormError(null);
    setApplying(true);
    try {
      const result = await onMutate({ operation: "delete", key: detail.key });
      if (!result.ok) {
        setFormError(result.error ?? "The storage key could not be deleted.");
        return;
      }
      setDeleteOpen(false);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-[0.05em] text-muted">Selected key</div>
          <div className="break-all font-mono text-[12px] leading-[18px] text-foreground">
            {detail.key}
          </div>
        </div>
        <CopyButton text={detail.key} label="key" />
        {detail.value !== null ? <CopyButton text={valueText} label="value" /> : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="neutral" className="font-mono uppercase tracking-[0.04em]">
          {typeLabel(detail.type)}
        </Badge>
        <Badge tone={isLive ? "info" : "neutral"} className="font-mono uppercase tracking-[0.04em]">
          {isLive ? "Live" : "History · read-only"}
        </Badge>
        {detail.masked ? (
          <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
            Masked
          </Badge>
        ) : null}
        {detail.truncated ? (
          <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
            Truncated
          </Badge>
        ) : null}
        {detail.type === "unsupported" ? (
          <Badge tone="error" className="font-mono uppercase tracking-[0.04em]">
            Unsupported
          </Badge>
        ) : null}
      </div>

      <FieldList
        style="inspector"
        fields={[
          { label: "Provider", value: `${provider.name} (${provider.providerId})` },
          { label: "Type", value: typeLabel(detail.type) },
          { label: "Size", value: formatBytes(detail.sizeBytes) },
          { label: "Captured", value: formatFullTimestampMs(detail.updatedAtMs) },
          ...(detail.unsupportedReason
            ? [{ label: "Reason", value: detail.unsupportedReason }]
            : []),
        ]}
      />

      {detail.masked ? (
        <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-background p-2.5 text-[11px] leading-4 text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {revealSensitiveValues
            ? "Sensitive value masked by storage configuration before transmission. The raw value is not available in this view."
            : "Sensitive value masked because Show sensitive values is off. The raw value is hidden from this view."}
        </div>
      ) : null}

      {detail.type === "unsupported" ? (
        <div className="flex items-start gap-1.5 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          This value type is not supported by the storage adapter (
          {detail.unsupportedReason ?? "unknown"}).
        </div>
      ) : null}

      {detail.type === "buffer" ? (
        <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
          Binary buffer — base64 preview only. Binary values cannot be edited here.
        </div>
      ) : null}

      <section aria-label="Storage value detail">
        <h3 className="mb-1.5 text-[11px] font-semibold leading-4 text-secondary">
          {detail.value === null ? "Captured preview" : "Value"}
        </h3>
        {detail.value === null ? (
          <div className="grid gap-2">
            <div className="rounded-[4px] border border-border bg-background p-2 text-[11px] leading-4 text-muted">
              The full value was not captured for this historical session. Only metadata and a
              bounded preview are available.
            </div>
            <JsonView value={detail.preview} />
          </div>
        ) : detail.masked ? (
          <JsonView value="[redacted]" />
        ) : (
          <Tabs defaultValue="raw" className="gap-2">
            <TabsList aria-label="Storage value view" className="h-8 border-b border-border px-0">
              <TabsTrigger value="raw">Raw</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
            </TabsList>
            <TabsContent value="raw" className="min-h-0">
              <CodeBlock code={rawText} label="raw value" />
            </TabsContent>
            <TabsContent value="json" className="min-h-0">
              {parsedJson.parsed ? (
                <JsonView value={parsedJson.value} />
              ) : (
                <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
                  This value is a plain string, not a JSON object or array. Raw text is shown
                  instead.
                  <div className="mt-1.5">
                    <JsonView value={detail.value} />
                  </div>
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
        {detail.truncated ? (
          <div className="mt-2 flex items-start gap-1.5 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-warning">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            The captured preview/value was truncated to stay within capture and response limits.
            Reported size: {formatBytes(detail.sizeBytes)}.
          </div>
        ) : null}
      </section>

      <section
        aria-label="Storage mutations"
        className="rounded-[4px] border border-border bg-background p-2.5"
      >
        {canEdit || canDelete ? (
          <div className="grid gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold leading-4 text-foreground">
                  Explicitly enabled storage mutations
                </div>
                <div className="text-[10px] leading-4 text-muted">
                  Allowlisted key; destructive actions require confirmation.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {canEdit ? (
                  <Button size="sm" variant="secondary" onClick={openEditDialog}>
                    <Pencil aria-hidden="true" className="size-3.5" />
                    Edit value
                  </Button>
                ) : null}
                {canDelete ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setFormError(null);
                      setDeleteOpen(true);
                    }}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    Delete key
                  </Button>
                ) : null}
              </div>
            </div>
            {!provider.canEdit && writableType !== null ? (
              <div className="text-[10px] leading-4 text-muted">
                Editing is disabled for this provider.
              </div>
            ) : null}
            {!provider.canDelete ? (
              <div className="text-[10px] leading-4 text-muted">
                Deleting keys is disabled for this provider.
              </div>
            ) : null}
          </div>
        ) : (
          <div className="text-[11px] leading-4 text-muted">
            {readOnlyReason ?? "Read-only inspection."}
          </div>
        )}
      </section>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent closeLabel="Cancel storage edit">
          <DialogHeader
            title="Confirm storage edit"
            description="This writes to the registered storage provider in the running application. The adapter validates the allowlisted key, type and bounds before saving."
          />
          <DialogBody className="grid gap-3">
            <FieldList
              style="inspector"
              fields={[
                { label: "Provider", value: `${provider.name} (${provider.providerId})` },
                { label: "Key", value: detail.key },
                { label: "Value type", value: typeLabel(detail.type) },
              ]}
            />
            <div>
              <div className="mb-1 text-[11px] leading-4 text-muted">Current value</div>
              <JsonView value={detail.value} />
            </div>
            <label className="grid gap-1 text-[11px] leading-4 text-secondary">
              New value
              {writableType === "string" ? (
                <textarea
                  aria-label="New storage value"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={3}
                  maxLength={4096}
                  className="w-full resize-y rounded-[4px] border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] text-foreground outline-none focus-visible:border-primary"
                />
              ) : writableType === "boolean" ? (
                <Select
                  ariaLabel="New storage value"
                  value={draft === "false" ? "false" : "true"}
                  onValueChange={setDraft}
                  options={[
                    { value: "true", label: "true" },
                    { value: "false", label: "false" },
                  ]}
                />
              ) : (
                <Input
                  aria-label="New storage value"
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
                Type is preserved from the existing value. Sensitive and allowlist rules are
                enforced by the connected adapter again.
              </p>
            )}
            <div
              className={cn(
                "flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-surface p-2.5 text-[11px] leading-4 text-warning",
              )}
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              Only confirm if you intend to change the running application&apos;s storage.
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setEditOpen(false)}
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
              {applying ? "Saving…" : "Confirm edit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent closeLabel="Cancel storage delete">
          <DialogHeader
            title="Confirm storage key deletion"
            description="This removes the key from the registered provider in the running application. The action requires explicit confirmation and cannot be undone automatically."
          />
          <DialogBody className="grid gap-3">
            <FieldList
              style="inspector"
              fields={[
                { label: "Provider", value: `${provider.name} (${provider.providerId})` },
                { label: "Key", value: detail.key },
                { label: "Type", value: typeLabel(detail.type) },
              ]}
            />
            {formError ? (
              <div
                role="alert"
                className="rounded-[4px] border border-error/40 bg-error/10 px-2.5 py-1.5 text-[11px] leading-4 text-error"
              >
                {formError}
              </div>
            ) : (
              <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-surface p-2.5 text-[11px] leading-4 text-warning">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Destructive action: deleting a key may break the running application. Use synthetic
                test keys only.
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeleteOpen(false)}
              disabled={applying}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="border-error bg-error text-primary-foreground hover:border-error hover:bg-error hover:opacity-90"
              onClick={() => void submitDelete()}
              disabled={applying}
            >
              {applying ? "Deleting…" : "Delete key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
