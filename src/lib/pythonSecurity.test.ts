import { describe, it, expect } from "vitest";
import { validatePythonCode } from "./pythonValidator";

describe("validatePythonCode — stronger isolation", () => {
  it("allows supported scientific imports", () => {
    expect(validatePythonCode("import numpy as np\nresult = np.mean(df['x'])").valid).toBe(true);
    expect(
      validatePythonCode("from scipy import stats\nresult = stats.linregress(df['x'], df['y']).slope")
        .valid
    ).toBe(true);
  });

  it("blocks imports outside the allowlist, including from-imports", () => {
    expect(validatePythonCode("import importlib\nresult = 1").valid).toBe(false);
    expect(validatePythonCode("from os import listdir\nresult = 1").valid).toBe(false);
    expect(validatePythonCode("import js\nresult = 1").valid).toBe(false);
    expect(validatePythonCode("from pyodide.http import open_url\nresult = 1").valid).toBe(false);
  });

  it("blocks reflection and dunder escape hatches", () => {
    expect(validatePythonCode("result = getattr(df, 'x')").valid).toBe(false);
    expect(validatePythonCode("result = ().__class__.__bases__").valid).toBe(false);
    expect(validatePythonCode("result = __builtins__").valid).toBe(false);
    expect(validatePythonCode("result = globals()").valid).toBe(false);
  });

  it("blocks compile and input", () => {
    expect(validatePythonCode("result = compile('1', 'x', 'eval')").valid).toBe(false);
    expect(validatePythonCode("result = input()").valid).toBe(false);
  });
});
