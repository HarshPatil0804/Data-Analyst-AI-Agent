import type { ParsedCsv } from "./csv";
import { toPythonPayload } from "./datasetNormalization";

export class PythonExecutionError extends Error {}

export interface PythonResult {
  columns: string[];
  rows: Record<string, unknown>[];
}

interface PendingRequest {
  resolve: (value: string | undefined) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const RUN_TIMEOUT_MS = 15_000;
const LOAD_TIMEOUT_MS = 120_000;

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();
// Tracks which normalized dataset is currently loaded as `df` in the live worker.
let loadedDataset: ParsedCsv | null = null;
let loadingDataset: ParsedCsv | null = null;
let loadingPromise: Promise<void> | null = null;
let latestLoadId = 0;

function rejectAllPending(message: string): void {
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(new PythonExecutionError(message));
    pending.delete(id);
  }
}

function terminateWorker(message: string): void {
  rejectAllPending(message);
  if (worker) {
    try {
      worker.terminate();
    } catch {
      // Already terminated.
    }
  }
  worker = null;
  loadedDataset = null;
  loadingDataset = null;
  loadingPromise = null;
  latestLoadId += 1;
}

/**
 * Lazily creates a single shared Worker running Pyodide off the main thread
 * (see pyodideWorker.ts). Only created when a question routes to Python or
 * after a data upload warms it up.
 */
function getWorker(): Worker {
  if (worker) return worker;

  worker = new Worker(new URL("../pyodideWorker.ts", import.meta.url), { type: "module" });

  worker.onmessage = (event: MessageEvent) => {
    const { id, ok, result, error } = event.data ?? {};
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
    if (ok) entry.resolve(result);
    else entry.reject(new PythonExecutionError(error ?? "Python execution failed."));
  };

  worker.onerror = (event) => {
    const message = event.message || "The Python worker crashed unexpectedly.";
    terminateWorker(message);
  };

  return worker;
}

function sendToWorker(
  type: "loadDataset" | "runCode",
  payload: string,
  timeoutMs: number
): Promise<string | undefined> {
  const w = getWorker();
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      // Runaway or hung execution — terminate the worker so the next call
      // gets a clean one instead of waiting forever.
      terminateWorker(
        type === "runCode"
          ? `Python execution timed out after ${Math.round(timeoutMs / 1000)}s.`
          : "Loading the Python engine timed out."
      );
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, type, payload });
  });
}

/** Whether this exact parsed dataset is already loaded as `df` in the current worker. */
export function isDataFrameLoaded(dataset: ParsedCsv): boolean {
  return loadedDataset === dataset;
}

/**
 * Loads the normalized dataset into a pandas DataFrame available as `df` in
 * Python. A newer dataset supersedes any older in-flight load.
 */
export function loadDatasetIntoDataframe(dataset: ParsedCsv): Promise<void> {
  if (loadedDataset === dataset) return Promise.resolve();
  if (loadingDataset === dataset && loadingPromise) return loadingPromise;

  const loadId = ++latestLoadId;
  loadingDataset = dataset;
  loadingPromise = (async () => {
    const payload = toPythonPayload(dataset);
    await sendToWorker("loadDataset", payload, LOAD_TIMEOUT_MS);
    if (loadId === latestLoadId) {
      loadedDataset = dataset;
    }
  })().finally(() => {
    if (loadingDataset === dataset) {
      loadingDataset = null;
      loadingPromise = null;
    }
  });
  return loadingPromise;
}

/**
 * Pure logic, exported separately so it's unit-testable without needing a
 * real Worker: whether to skip the background Pyodide warm-up because the
 * browser has signalled the person is on a metered/data-saver connection.
 */
export function shouldSkipBackgroundWarmup(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
    .connection;
  return connection?.saveData === true;
}

/**
 * Kicks off the Pyodide download + dataset load in the background after an
 * upload. Purely an optimization; errors are swallowed so a prefetch failure
 * never surfaces to the user.
 */
export function warmUpPyodide(dataset: ParsedCsv): void {
  if (shouldSkipBackgroundWarmup()) return;
  loadDatasetIntoDataframe(dataset).catch(() => {
    // Swallowed — the normal lazy-load path still runs on the first Python question.
  });
}

/** Terminates the worker, cancels pending work, and frees WASM memory. */
export function resetPythonState(): void {
  terminateWorker("Python worker was reset.");
}

/** Executes generated Python code against the already-loaded `df`. */
export async function runPythonCode(code: string): Promise<PythonResult> {
  const raw = await sendToWorker("runCode", code, RUN_TIMEOUT_MS);
  if (!raw) {
    throw new PythonExecutionError("Python worker returned no result.");
  }
  const parsed = JSON.parse(raw) as {
    columns: string[];
    records: Record<string, unknown>[];
  };
  return { columns: parsed.columns, rows: parsed.records };
}
