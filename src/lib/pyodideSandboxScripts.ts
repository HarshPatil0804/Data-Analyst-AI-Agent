// Python snippets executed inside the Pyodide worker. Kept in a plain module
// (no worker globals) so they can also be exercised by verification scripts.
export const MAX_PYTHON_RESULT_ROWS = 5000;

export const PY_SETUP = `
import pandas as _pd
import numpy as _np
import json as _json
import builtins as _builtins
import datetime as _datetime

def _serialize_result(_value):
    _is_frame = False
    if isinstance(_value, _pd.DataFrame):
        _frame = _value.head(${MAX_PYTHON_RESULT_ROWS}).copy()
        _is_frame = True
    elif isinstance(_value, _pd.Series):
        _frame = _value.reset_index().head(${MAX_PYTHON_RESULT_ROWS}).copy()
        _is_frame = True
    elif hasattr(_value, "item") and not isinstance(_value, (str, bytes, int, float, bool)):
        try:
            _value = _value.item()
        except Exception:
            pass
    if _is_frame:
        for _col in _frame.columns:
            if _pd.api.types.is_datetime64_any_dtype(_frame[_col]):
                _frame[_col] = _frame[_col].dt.strftime("%Y-%m-%d")
        _records = _json.loads(_frame.to_json(orient="records", date_format="iso"))
        return _json.dumps({"columns": [str(c) for c in _frame.columns.tolist()], "records": _records})
    if _value is None or isinstance(_value, (str, int, float, bool)):
        return _json.dumps({"columns": ["result"], "records": [{"result": _value}]})
    return _json.dumps({"columns": ["result"], "records": [{"result": str(_value)}]})

def _execute_user_code(_user_code, _source_df):
    _allowed_roots = {"pandas", "numpy", "scipy", "math", "statistics", "datetime", "json", "re", "collections", "itertools"}
    _real_import = _builtins.__import__
    def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
        _root = str(name).split(".")[0]
        if level != 0 or _root not in _allowed_roots:
            raise ImportError("Import of module '%s' is not allowed." % name)
        return _real_import(name, globals, locals, fromlist, level)
    _safe_names = [
        "len", "range", "sum", "min", "max", "abs", "round", "sorted", "list",
        "dict", "set", "tuple", "str", "int", "float", "bool", "enumerate",
        "zip", "map", "filter", "any", "all", "isinstance", "print", "repr",
        "format", "ValueError", "TypeError", "KeyError", "IndexError",
        "Exception", "RuntimeError", "ArithmeticError", "ZeroDivisionError",
    ]
    _safe_builtins = {}
    for _n in _safe_names:
        _safe_builtins[_n] = getattr(_builtins, _n)
    _safe_builtins["__import__"] = _safe_import
    _scope = {
        "__builtins__": _safe_builtins,
        "df": _source_df.copy(deep=True),
        "pd": _pd,
        "np": _np,
    }
    exec(compile(_user_code, "<generated>", "exec"), _scope, _scope)
    if "result" not in _scope:
        raise ValueError("Generated code did not assign a variable named result.")
    return _serialize_result(_scope["result"])
`;

export const LOAD_DATASET = `
_payload = _json.loads(_payload_json)
_columns = [str(c["name"]) for c in _payload["columns"]]
_types = [c["type"] for c in _payload["columns"]]
_frame = _pd.DataFrame(_payload["rows"], columns=_columns)
for _name, _type in zip(_columns, _types):
    if _type == "number":
        _frame[_name] = _pd.to_numeric(_frame[_name], errors="coerce")
    elif _type == "boolean":
        _frame[_name] = _frame[_name].map(lambda v: None if v is None else bool(v)).astype("boolean").astype("object").where(_frame[_name].notna(), None)
    elif _type == "date":
        _frame[_name] = _pd.to_datetime(_frame[_name], errors="coerce")
    else:
        _frame[_name] = _frame[_name].astype("object").where(_frame[_name].notna(), None)
_df = _frame
`;
