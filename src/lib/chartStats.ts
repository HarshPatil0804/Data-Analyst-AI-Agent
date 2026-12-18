export function numberOf(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (
    typeof v === "string" &&
    /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()) &&
    Number.isFinite(+v)
  )
    return +v;
  return NaN;
}

function sorted(input: unknown[]) {
  return input
    .map(numberOf)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

// Equal-width intervals, closed on the left. Only the last includes its upper endpoint.
export function histogram(input: unknown[], count?: number) {
  const a = sorted(input);
  if (!a.length) return [];
  const lo = a[0],
    hi = a[a.length - 1];
  const n = count ?? Math.min(100, Math.ceil(Math.log2(a.length)) + 1);
  if (!Number.isInteger(n) || n < 1 || n > 512) return [];
  if (lo === hi) return [{ lo, hi, count: a.length }];
  const edges = Array.from({ length: n + 1 }, (_, i) => (i === n ? hi : lo + ((hi - lo) * i) / n));
  if (edges.some((v, i) => !Number.isFinite(v) || (i && v <= edges[i - 1]))) return [];
  let j = 0;
  return edges.slice(1).map((upper, i) => {
    const start = j;
    while (j < a.length && (a[j] < upper || i === n - 1)) j++;
    return { lo: edges[i], hi: upper, count: j - start };
  });
}

// Hyndman-Fan type 7, linear interpolation at zero-based rank (n-1)p.
export function boxSummary(input: unknown[]) {
  const a = sorted(input);
  if (!a.length) return null;
  function q(p: number) {
    const rank = (a.length - 1) * p,
      i = Math.floor(rank);
    const weight = rank - i;
    return (1 - weight) * a[i] + weight * a[Math.ceil(rank)];
  }
  const q1 = q(0.25),
    median = q(0.5),
    q3 = q(0.75),
    iqr = q3 - q1;
  if (!Number.isFinite(iqr)) return null;
  const lower = a.find((v) => v >= q1 - 1.5 * iqr)!;
  // Last observation within the upper fence (equivalent to findLast, without ES2023 lib dependency).
  let upper = a[a.length - 1];
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] <= q3 + 1.5 * iqr) {
      upper = a[i];
      break;
    }
  }
  return {
    min: a[0],
    max: a[a.length - 1],
    q1,
    median,
    q3,
    iqr,
    lower,
    upper,
    outliers: a.filter((v) => v < lower || v > upper),
  };
}

export function pearson(x: unknown[], y: unknown[]) {
  // Shift before updating means to retain small differences at large offsets.
  let n = 0,
    ox = 0,
    oy = 0,
    mx = 0,
    my = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  for (let i = 0; i < x.length; i++) {
    const a = numberOf(x[i]),
      b = numberOf(y[i]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (!n) {
      ox = a;
      oy = b;
    }
    const dx = a - ox - mx,
      dy = b - oy - my;
    n++;
    mx += dx / n;
    my += dy / n;
    xx += dx * (a - ox - mx);
    yy += dy * (b - oy - my);
    xy += dx * (b - oy - my);
  }
  if (n < 2 || xx <= 0 || yy <= 0) return null;
  const r = xy / Math.sqrt(xx) / Math.sqrt(yy);
  return Number.isFinite(r) ? Math.min(1, Math.max(-1, r)) : null;
}

export function correlations(cols: unknown[][]) {
  const matrix = cols.map(() => Array<number | null>(cols.length).fill(null));
  cols.forEach((a, i) => {
    for (let j = 0; j <= i; j++) matrix[i][j] = matrix[j][i] = pearson(a, cols[j]);
  });
  return matrix;
}

export function cumulative(values: number[]) {
  let sum = 0;
  return values.map((v) => (sum += v));
}

export function pareto(values: number[]) {
  if (!values.every((v) => Number.isFinite(v) && v >= 0)) return null;
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]);
  const sums = cumulative(order.map((i) => values[i]));
  const total = sums.length ? sums[sums.length - 1] : undefined;
  return total && Number.isFinite(total) ? { order, percent: sums.map((s) => (s / total) * 100) } : null;
}

export function validDay(s: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
