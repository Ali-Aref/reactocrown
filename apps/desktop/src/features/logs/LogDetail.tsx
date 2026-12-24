import { Copy } from "lucide-react";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { LevelBadge } from "@/components/TechnicalBadges";
import { Button } from "@/components/ui/button";
import { DEMO_SESSION, type DemoLogEntry } from "@/features/demo/demo-data";
import { copyText } from "@/lib/clipboard";
import { formatFullTimestamp } from "@/lib/format";

const SECTION_LABEL =
  "font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted";

function shortEntryId(id: string): string {
  return `#${id.split("-").pop() ?? id}`;
}

export function LogDetail({ entry }: { entry: DemoLogEntry }) {
  const stackLines = entry.stack?.split("\n") ?? [];

  return (
    <div className="flex flex-col gap-3 px-3 pb-2 pt-3">
      <div className="flex items-center gap-2">
        <LevelBadge level={entry.level} variant="pill" />
        <span className="font-mono text-[11px] leading-4 text-secondary">
          {formatFullTimestamp(entry.timestamp)}
        </span>
        <span className="ml-auto font-mono text-[10px] leading-[14px] text-muted">
          {shortEntryId(entry.id)}
        </span>
      </div>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <h3 className={SECTION_LABEL}>Message</h3>
        <p className="break-words text-[13px] leading-5 text-foreground">{entry.message}</p>
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <h3 className={SECTION_LABEL}>Source</h3>
        <FieldList
          style="inspector"
          align="right"
          fields={[
            { label: "Source", value: entry.source },
            { label: "Level", value: entry.level },
            { label: "Device", value: DEMO_SESSION.device },
            { label: "Platform", value: DEMO_SESSION.platform },
            { label: "Session", value: "Demo fixture (fictional)" },
            { label: "Timestamp", value: formatFullTimestamp(entry.timestamp) },
          ]}
        />
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <h3 className={SECTION_LABEL}>Stack trace</h3>
        {entry.stack ? (
          <pre className="overflow-auto whitespace-pre-wrap break-words rounded-[4px] border border-border bg-background p-2.5 font-mono text-[11px] leading-[18px]">
            <span className="block text-error">{stackLines[0]}</span>
            <span className="block text-secondary">{stackLines.slice(1).join("\n")}</span>
          </pre>
        ) : (
          <p className="text-[11px] leading-4 text-muted">
            No stack trace was captured for this fixture entry.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <h3 className={SECTION_LABEL}>Structured data</h3>
        {entry.data ? (
          <JsonView value={entry.data} />
        ) : (
          <p className="text-[11px] leading-4 text-muted">
            No structured data was attached to this fixture entry.
          </p>
        )}
      </section>
    </div>
  );
}

export function LogDetailFooter({ entry }: { entry: DemoLogEntry }) {
  const structured = entry.data ? JSON.stringify(entry.data, null, 2) : null;

  return (
    <>
      <Button
        variant="outline"
        size="xs"
        onClick={() => {
          void copyText(entry.message, "Message");
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        Copy message
      </Button>
      {entry.stack ? (
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            void copyText(entry.stack ?? "", "Stack trace");
          }}
        >
          <Copy aria-hidden="true" className="size-3" />
          Copy stack
        </Button>
      ) : (
        <span title="No stack trace in this fixture entry." className="inline-flex">
          <Button variant="outline" size="xs" disabled>
            <Copy aria-hidden="true" className="size-3" />
            Copy stack
          </Button>
        </span>
      )}
      {structured ? (
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            void copyText(structured, "JSON");
          }}
        >
          <Copy aria-hidden="true" className="size-3" />
          JSON
        </Button>
      ) : (
        <span title="No structured data in this fixture entry." className="inline-flex">
          <Button variant="outline" size="xs" disabled>
            <Copy aria-hidden="true" className="size-3" />
            JSON
          </Button>
        </span>
      )}
    </>
  );
}
