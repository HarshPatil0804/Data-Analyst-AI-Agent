import { useCallback, useRef, useState } from "react";
import { parseDataFile } from "../lib/dataFile";
import type { ParsedCsv } from "../lib/csv";

interface UseCsvDataState {
  data: ParsedCsv | null;
  isLoading: boolean;
  error: string | null;
}

export function useCsvData() {
  const [state, setState] = useState<UseCsvDataState>({
    data: null,
    isLoading: false,
    error: null,
  });
  // Monotonic request id — an older slow parse that finishes after a newer
  // upload must not overwrite the newer file's state.
  const requestId = useRef(0);

  const loadFile = useCallback(async (file: File): Promise<ParsedCsv | null> => {
    const id = ++requestId.current;
    setState({ data: null, isLoading: true, error: null });
    try {
      const parsed = await parseDataFile(file);
      if (id !== requestId.current) return null;
      setState({ data: parsed, isLoading: false, error: null });
      return parsed;
    } catch (err) {
      if (id !== requestId.current) return null;
      const message =
        err instanceof Error ? err.message : "Something went wrong reading that file.";
      setState({ data: null, isLoading: false, error: message });
      return null;
    }
  }, []);

  const reset = useCallback(() => {
    requestId.current += 1;
    setState({ data: null, isLoading: false, error: null });
  }, []);

  return { ...state, loadFile, reset };
}
