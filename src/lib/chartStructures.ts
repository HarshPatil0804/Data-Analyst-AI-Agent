type Row = Record<string, unknown>;
type Node = { name: string; value?: number; children: Node[] };
import { numberOf } from "./chartStats";

function label(v: unknown) {
  if (typeof v !== "string" && !Number.isFinite(v)) return "";
  const s = String(v);
  return s.trim() && s.length <= 200 && !Object.hasOwn(Object.prototype, s) ? s : "";
}

export function hierarchy(rows: Row[], id: string, parent: string, value?: string) {
  if (!rows.length || rows.length > 1500) return null;
  const nodes = new Map<string, Node>(),
    parents = new Map<string, string>();
  for (const r of rows) {
    const name = label(r[id]);
    if (!name || nodes.has(name)) return null;
    nodes.set(name, { name, children: [] });
    if (r[parent] != null && r[parent] !== "") {
      const p = label(r[parent]);
      if (!p) return null;
      parents.set(name, p);
    }
  }
  const roots: Node[] = [];
  for (const [name, node] of nodes) {
    let key = name;
    for (let depth = 0; parents.has(key); depth++) {
      key = parents.get(key)!;
      if (depth >= 20 || !nodes.has(key)) return null;
    }
    const p = parents.get(name);
    if (p) nodes.get(p)!.children.push(node);
    else roots.push(node);
  }
  if (!parents.size) return null;
  if (value) {
    for (const r of rows) {
      const node = nodes.get(label(r[id]))!;
      if (!node.children.length) {
        const v = numberOf(r[value]);
        if (!(v >= 0)) return null;
        node.value = v;
      }
    }
    // Parent weights come only from descendants. Never add parent totals twice.
    function total(node: Node): number {
      return node.value ?? node.children.reduce((sum, n) => sum + total(n), 0);
    }
    const sum = roots.reduce((a, n) => a + total(n), 0);
    if (!Number.isFinite(sum) || sum <= 0) return null;
  }
  return roots;
}

export function edges(
  rows: Row[],
  source: string,
  target: string,
  weight: string | undefined,
  flow: boolean
) {
  if (!rows.length || rows.length > 1000 || (flow && !weight)) return null;
  const nodes = new Map<string, Set<string>>();
  const links = [];
  for (const r of rows) {
    const a = label(r[source]),
      b = label(r[target]);
    const value = weight ? numberOf(r[weight]) : undefined;
    if (!a || !b || a === b || (value !== undefined && !(value > 0))) return null;
    if (!nodes.has(a)) nodes.set(a, new Set());
    if (!nodes.has(b)) nodes.set(b, new Set());
    if (nodes.size > 250 || nodes.get(a)!.has(b)) return null;
    nodes.get(a)!.add(b);
    links.push({ source: a, target: b, value });
  }
  const active = new Set<string>(),
    done = new Set<string>();
  function cyclic(a: string): boolean {
    if (active.has(a)) return true;
    if (done.has(a)) return false;
    active.add(a);
    for (const b of nodes.get(a)!) if (cyclic(b)) return true;
    active.delete(a);
    done.add(a);
    return false;
  }
  const names = [...nodes.keys()];
  if (flow && names.some(cyclic)) return null;
  return { data: names.map((name) => ({ name })), links };
}

export function waterfall(values: number[], kinds: string[]) {
  let sum = 0;
  const data: number[][] = [];
  for (const [i, v] of values.entries()) {
    const kind = kinds[i];
    if (!Number.isFinite(v) || !["change", "subtotal", "total"].includes(kind)) return null;
    const start = kind === "change" ? sum : 0;
    if (
      kind !== "change" &&
      i > 0 &&
      Math.abs(sum - v) > Number.EPSILON * 16 * Math.max(1, Math.abs(sum), Math.abs(v))
    )
      return null;
    sum = start + v;
    if (!Number.isFinite(sum)) return null;
    data.push([start, sum, Math.min(start, sum), Math.max(start, sum)]);
  }
  return data;
}
