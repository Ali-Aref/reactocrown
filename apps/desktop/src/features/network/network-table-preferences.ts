import { useCallback, useEffect, useMemo, useState } from "react";
import type { NetworkColumnId, NetworkSortField } from "@/features/network/network-types";

export const NETWORK_TABLE_STORAGE_KEY = "reactocrown.network-table.v1";

export interface NetworkColumnDefinition {
  id: NetworkColumnId;
  label: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  sortField: NetworkSortField;
}

export const NETWORK_COLUMNS: readonly NetworkColumnDefinition[] = [
  {
    id: "method",
    label: "Method",
    defaultWidth: 52,
    minWidth: 44,
    maxWidth: 140,
    sortField: "method",
  },
  {
    id: "endpoint",
    label: "Endpoint",
    defaultWidth: 328,
    minWidth: 120,
    maxWidth: 720,
    sortField: "endpoint",
  },
  {
    id: "status",
    label: "Status",
    defaultWidth: 70,
    minWidth: 48,
    maxWidth: 200,
    sortField: "status",
  },
  {
    id: "type",
    label: "Type",
    defaultWidth: 48,
    minWidth: 40,
    maxWidth: 140,
    sortField: "transport",
  },
  {
    id: "duration",
    label: "Duration",
    defaultWidth: 64,
    minWidth: 48,
    maxWidth: 200,
    sortField: "duration",
  },
  { id: "size", label: "Size", defaultWidth: 62, minWidth: 48, maxWidth: 200, sortField: "size" },
  { id: "time", label: "Time", defaultWidth: 80, minWidth: 56, maxWidth: 220, sortField: "time" },
];

export function defaultColumnWidths(): Record<NetworkColumnId, number> {
  return Object.fromEntries(
    NETWORK_COLUMNS.map((column) => [column.id, column.defaultWidth]),
  ) as Record<NetworkColumnId, number>;
}

export interface StoredNetworkTablePreferences {
  widths: Partial<Record<NetworkColumnId, number>>;
  hidden: NetworkColumnId[];
}

function clampColumnWidth(column: NetworkColumnDefinition, value: number): number {
  if (!Number.isFinite(value)) {
    return column.defaultWidth;
  }
  return Math.min(column.maxWidth, Math.max(column.minWidth, Math.round(value)));
}

export function normalizeNetworkTablePreferences(input: unknown): {
  widths: Record<NetworkColumnId, number>;
  hidden: NetworkColumnId[];
} {
  const widths = defaultColumnWidths();
  const hidden: NetworkColumnId[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { widths, hidden };
  }
  const record = input as { widths?: unknown; hidden?: unknown };
  if (record.widths && typeof record.widths === "object" && !Array.isArray(record.widths)) {
    for (const column of NETWORK_COLUMNS) {
      const raw = (record.widths as Record<string, unknown>)[column.id];
      if (typeof raw === "number") {
        widths[column.id] = clampColumnWidth(column, raw);
      }
    }
  }
  if (Array.isArray(record.hidden)) {
    for (const item of record.hidden) {
      if (
        typeof item === "string" &&
        NETWORK_COLUMNS.some((column) => column.id === item) &&
        !hidden.includes(item as NetworkColumnId)
      ) {
        hidden.push(item as NetworkColumnId);
      }
    }
  }
  if (hidden.length >= NETWORK_COLUMNS.length) {
    hidden.splice(0, hidden.length - 1);
  }
  return { widths, hidden };
}

function readStoredPreferences(): {
  widths: Record<NetworkColumnId, number>;
  hidden: NetworkColumnId[];
} {
  try {
    const raw = window.localStorage.getItem(NETWORK_TABLE_STORAGE_KEY);
    if (!raw) {
      return normalizeNetworkTablePreferences(undefined);
    }
    return normalizeNetworkTablePreferences(JSON.parse(raw) as unknown);
  } catch {
    return normalizeNetworkTablePreferences(undefined);
  }
}

export function useNetworkTablePreferences() {
  const [state, setState] = useState(readStoredPreferences);

  useEffect(() => {
    try {
      window.localStorage.setItem(NETWORK_TABLE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Remembering table layout is best-effort.
    }
  }, [state]);

  const setColumnWidth = useCallback((id: NetworkColumnId, width: number) => {
    const column = NETWORK_COLUMNS.find((item) => item.id === id);
    if (!column) {
      return;
    }
    setState((previous) => ({
      ...previous,
      widths: { ...previous.widths, [id]: clampColumnWidth(column, width) },
    }));
  }, []);

  const toggleColumn = useCallback((id: NetworkColumnId) => {
    setState((previous) => {
      const isHidden = previous.hidden.includes(id);
      if (!isHidden && previous.hidden.length >= NETWORK_COLUMNS.length - 1) {
        return previous;
      }
      return {
        ...previous,
        hidden: isHidden ? previous.hidden.filter((item) => item !== id) : [...previous.hidden, id],
      };
    });
  }, []);

  const reset = useCallback(() => {
    setState({ widths: defaultColumnWidths(), hidden: [] });
  }, []);

  const visibleColumns = useMemo(
    () => NETWORK_COLUMNS.filter((column) => !state.hidden.includes(column.id)),
    [state.hidden],
  );

  return {
    columns: NETWORK_COLUMNS,
    widths: state.widths,
    hidden: state.hidden,
    visibleColumns,
    setColumnWidth,
    toggleColumn,
    reset,
  };
}
