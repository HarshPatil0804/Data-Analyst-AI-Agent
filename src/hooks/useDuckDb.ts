import { useCallback, useRef, useState } from "react";
import { loadDatasetAsTable } from "../lib/duckdb";
import { MAIN_TABLE_NAME } from "../lib/schema";
import type { ParsedCsv } from "../lib/csv";

export { MAIN_TABLE_NAME };

interface UseDuckDbState {
  isTableReady: boolean;
  isLoadingTable: boolean;
  tableError: string | null;
}

const IDLE_STATE: UseDuckDbState = {
  isTableReady: false,
  isLoadingTable: false,
  tableError: null,
};

/** Manages loading the uploaded dataset into DuckDB-WASM as a queryable table. */
export function useDuckDb() {
  const [state, setState] = useState<UseDuckDbState>(IDLE_STATE);
  const requestId = useRef(0);

  const loadTable = useCallback(async (parsed: ParsedCsv): Promise<void> => {
    const id = ++requestId.current;
    setState({ isLoadingTable: true, isTableReady: false, tableError: null });
    try {
      await loadDatasetAsTable(parsed, MAIN_TABLE_NAME);
      if (id !== requestId.current) return;
      setState({ isLoadingTable: false, isTableReady: true, tableError: null });
    } catch (err) {
      if (id !== requestId.current) return;
      const message = err instanceof Error ? err.message : "Failed to load table into DuckDB.";
      setState({ isLoadingTable: false, isTableReady: false, tableError: message });
    }
  }, []);

  const resetTable = useCallback(() => {
    requestId.current += 1;
    setState(IDLE_STATE);
  }, []);

  return { ...state, loadTable, resetTable };
}
