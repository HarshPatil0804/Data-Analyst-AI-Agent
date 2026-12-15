/// <reference lib="webworker" />
import { loadPyodide, type PyodideAPI } from "pyodide";
import { PY_SETUP, LOAD_DATASET } from "./lib/pyodideSandboxScripts";

// Must match the installed npm "pyodide" package version.
const PYODIDE_VERSION = "314.0.3";
const PYODIDE_CDN_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

let pyodide: PyodideAPI | null = null;

async function ensurePyodide(): Promise<PyodideAPI> {
  if (pyodide) return pyodide;

  const instance = await loadPyodide({ indexURL: PYODIDE_CDN_INDEX_URL });
  // Required — if this throws, `pyodide` stays null so the NEXT call
  // retries from scratch instead of being permanently stuck.
  await instance.loadPackage(["pandas"]);
  await instance.loadPackage(["numpy"]);

  // scipy is optional: regression/statistical questions can use it, but a
  // failure to load must not make the whole Python engine unusable.
  try {
    await instance.loadPackage(["scipy"]);
  } catch (err) {
    console.error("scipy failed to load — Python will still work without it:", err);
  }

  await instance.runPythonAsync(PY_SETUP);
  pyodide = instance;
  return pyodide;
}

interface WorkerRequest {
  id: number;
  type: "loadDataset" | "runCode";
  payload: string;
}

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: string;
  error?: string;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, payload } = event.data;

  try {
    const py = await ensurePyodide();

    if (type === "loadDataset") {
      py.globals.set("_payload_json", payload);
      await py.runPythonAsync(LOAD_DATASET);
      const response: WorkerResponse = { id, ok: true };
      self.postMessage(response);
      return;
    }

    if (type === "runCode") {
      // Generated code runs inside a restricted scope: custom builtins with
      // an import allowlist and no file/network/reflection helpers, on a copy
      // of the loaded DataFrame. This is layered defense on top of the
      // browser/WASM sandbox and the client-side Python validator.
      py.globals.set("_user_code", payload);
      const jsonResult = await py.runPythonAsync("_execute_user_code(_user_code, _df)");
      const response: WorkerResponse = { id, ok: true, result: jsonResult as string };
      self.postMessage(response);
      return;
    }
  } catch (err) {
    const response: WorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(response);
  }
};
