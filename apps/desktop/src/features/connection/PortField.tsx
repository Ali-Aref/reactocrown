import { Check, RotateCw } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePreferencesStore } from "@/app/preferences-store";
import { pushToast } from "@/app/toast-store";
import { MAX_PORT, MIN_PORT, parsePortInput } from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

export function PortField({
  idPrefix = "port",
  variant = "default",
}: {
  idPrefix?: string;
  variant?: "default" | "compact";
}) {
  const port = usePreferencesStore((state) => state.preferences.port);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const [draft, setDraft] = useState(String(port));
  const [error, setError] = useState<string | null>(null);
  const generatedId = useId();
  const inputId = `${idPrefix}-${generatedId}-input`;
  const errorId = `${idPrefix}-${generatedId}-error`;
  const hintId = `${idPrefix}-${generatedId}-hint`;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parsePortInput(draft);
    if (parsed === null) {
      setError(`Enter a whole port number between ${MIN_PORT} and ${MAX_PORT}.`);
      return;
    }
    setError(null);
    setDraft(String(parsed));
    if (parsed !== port) {
      updatePreferences({ port: parsed });
      pushToast({
        title: `Listening port saved as ${parsed}`,
        description: "The loopback server will use this port when it arrives in Sprint 02.",
        variant: "info",
      });
    }
  };

  const errorMessage = error ? (
    <p id={errorId} role="alert" className="text-[11px] leading-4 text-error">
      {error}
    </p>
  ) : null;

  if (variant === "compact") {
    return (
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-1.5">
        <div className="flex h-8 items-center gap-2">
          <label htmlFor={inputId} className="w-6 shrink-0 text-[12px] leading-5 text-secondary">
            Port
          </label>
          <Input
            id={inputId}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
            className={cn(
              "h-8 w-[78px] shrink-0 px-2 font-mono text-[13px]",
              error && "border-error",
            )}
          />
          <Button type="submit" variant="secondary" size="md" className="gap-1.5 px-2.5">
            {draft === String(port) ? (
              <RotateCw aria-hidden="true" className="size-3.5 text-secondary" />
            ) : (
              <Check aria-hidden="true" className="size-3.5 text-secondary" />
            )}
            Save port
          </Button>
          <span className="ml-auto shrink-0 font-mono text-[10px] leading-[14px] text-muted">
            default 9090
          </span>
        </div>
        {errorMessage}
        <p id={hintId} className="text-[11px] leading-4 text-muted">
          Port is saved locally. The server will bind it in Sprint 02; clients must match it.
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[12px] font-medium leading-4 text-foreground">
        Listening port
      </label>
      <div className="flex flex-wrap items-start gap-2">
        <Input
          id={inputId}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) {
              setError(null);
            }
          }}
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
          className={cn("w-28 font-mono", error && "border-error")}
        />
        <Button type="submit" variant="secondary" size="md">
          Save port
        </Button>
      </div>
      {errorMessage}
      <p id={hintId} className="text-[11px] leading-4 text-muted">
        Loopback only, default 9090. Saved locally; no port is bound until the connection server
        ships in Sprint 02.
      </p>
    </form>
  );
}
