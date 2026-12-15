export interface PythonValidationResult {
  valid: boolean;
  reason?: string;
}

// Defense-in-depth, not the primary safety mechanism — the Pyodide worker
// also runs generated code with restricted builtins and an import allowlist.
// This exists to fail fast with a clear reason and keep generated code within
// the pattern this app supports (operate on `df`, assign to `result`).
const ALLOWED_IMPORT_ROOTS = new Set([
  "pandas", "numpy", "scipy", "math", "statistics", "datetime", "json", "re",
  "collections", "itertools",
]);

const FORBIDDEN_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bopen\s*\(/, label: "open(...)" },
  { pattern: /__import__\s*\(/, label: "__import__(...)" },
  { pattern: /\beval\s*\(/, label: "eval(...)" },
  { pattern: /\bexec\s*\(/, label: "exec(...)" },
  { pattern: /\bcompile\s*\(/, label: "compile(...)" },
  { pattern: /\binput\s*\(/, label: "input(...)" },
  { pattern: /\b(?:getattr|setattr|delattr|globals|locals|vars|breakpoint)\s*\(/, label: "reflection built-in" },
  { pattern: /__builtins__/, label: "__builtins__" },
  { pattern: /\bfrom\s+js\s+import\b|\bimport\s+js\b/, label: "JavaScript interop" },
  { pattern: /\bpyodide\b|\bmicropip\b/, label: "Pyodide runtime APIs" },
  // Block dunder attribute/index access (introspection escape hatches).
  { pattern: /__\w+__/, label: "dunder attribute access" },
];

export function validatePythonCode(code: string): PythonValidationResult {
  const trimmed = code.trim();
  if (!trimmed) {
    return { valid: false, reason: "The model returned empty Python code." };
  }

  for (const { pattern, label } of FORBIDDEN_PATTERNS) {
    if (pattern.test(trimmed)) {
      console.warn("[pythonValidator] rejected code:", { code: trimmed, label });
      return { valid: false, reason: `Generated code uses a disallowed pattern: ${label}.` };
    }
  }

  // Allowlist imports instead of relying only on a denylist.
  const importLines = [...trimmed.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([^\n#]+))/gm)];
  for (const m of importLines) {
    const roots: string[] = [];
    if (m[1]) {
      roots.push(m[1].split(".")[0]);
    } else if (m[2]) {
      for (const part of m[2].split(",")) {
        const mod = part.trim().split(/\s+as\s+/)[0].trim().replace(/^\(+|\)+$/g, "");
        if (mod) roots.push(mod.split(".")[0]);
      }
    }
    for (const root of roots) {
      if (!ALLOWED_IMPORT_ROOTS.has(root)) {
        console.warn("[pythonValidator] rejected import:", { root });
        return { valid: false, reason: `Generated code imports a disallowed module: ${root}.` };
      }
    }
  }

  // Contract: the code must assign its final answer to a variable named
  // `result` — that's what runPythonCode() reads back afterward.
  if (!/\bresult\s*=/.test(trimmed)) {
    return {
      valid: false,
      reason: "Generated code didn't assign an answer to a variable named `result`.",
    };
  }

  // The DataFrame is pre-loaded; reloading/reassigning it would silently
  // discard the real uploaded data.
  if (/\bdf\s*=\s*pd\.read_csv/.test(trimmed)) {
    return {
      valid: false,
      reason: "Generated code tried to reload the dataset instead of using the existing `df`.",
    };
  }

  return { valid: true };
}
