import { expect, it } from "vitest";
import { boxSummary, correlations, histogram, pareto, pearson, validDay } from "./chartStats";

it("counts interior boundaries once and includes the maximum", () => {
  expect(histogram([-4, -2, 0, 2, 4, null, "", Infinity, "bad"], 4)).toEqual([
    { lo: -4, hi: -2, count: 1 },
    { lo: -2, hi: 0, count: 1 },
    { lo: 0, hi: 2, count: 1 },
    { lo: 2, hi: 4, count: 2 },
  ]);
  expect(histogram([3, 3])).toEqual([{ lo: 3, hi: 3, count: 2 }]);
  expect(histogram([])).toEqual([]);
  expect(histogram([1], -1)).toEqual([]);
  expect(histogram([0, 1, 2, 3])).toHaveLength(3);
});
it("interpolates quartiles and uses observed whiskers", () => {
  expect(boxSummary([1, 2, 3, 4, 5, 100, null])).toEqual({
    min: 1,
    max: 100,
    q1: 2.25,
    median: 3.5,
    q3: 4.75,
    iqr: 2.5,
    lower: 1,
    upper: 5,
    outliers: [100],
  });
  expect(boxSummary([])).toBeNull();
  expect(boxSummary([2, 2, 2, 2])).toEqual({
    min: 2,
    max: 2,
    q1: 2,
    median: 2,
    q3: 2,
    iqr: 0,
    lower: 2,
    upper: 2,
    outliers: [],
  });
});
it("uses complete pairs, even at large offsets", () => {
  expect(pearson([1e14, 1e14 + 1, 1e14 + 2, null], [3, 2, 1, 40])).toBeCloseTo(-1);
  expect(pearson([-1, 0, 1], [1, 0, 1])).toBe(0);
  expect(pearson([1, 2, 3], [2, 3, 5])).toBeCloseTo(0.981980506);
  expect(pearson([1], [1])).toBeNull();
  const m = correlations([
    [1, 2, 3],
    [3, 4, 5],
    [1, 1, 1],
  ]);
  expect(m[1][0]).toBeCloseTo(1);
  expect(m[0][1]).toBe(m[1][0]);
  expect(m[2]).toEqual([null, null, null]);
});
it("sorts ties stably and rejects undefined shares", () => {
  expect(pareto([2, 6, 2])).toEqual({ order: [1, 0, 2], percent: [60, 80, 100] });
  expect(pareto([])).toBeNull();
  expect(pareto([0])).toBeNull();
  expect(pareto([-1, 2])).toBeNull();
  expect(validDay("2024-02-29")).toBe(true);
  expect(validDay("2023-02-29")).toBe(false);
});
