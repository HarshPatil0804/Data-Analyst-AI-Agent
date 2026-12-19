import { afterAll, expect, it } from "vitest";
import { coordinate, detectGeo, geoTypes, regionLevel, type GeoType } from "./geoFields";
import { parseBoundaries, locationIndex, normalizeLocation, maxBytes, type Boundaries } from "./geoData";
import { analyzeGeo, type GeoConfig } from "./geoAnalysis";
import { recommend, selectableCharts } from "./chartRegistry";
import { validateChartConfig } from "./chartConfig";
import { localizedTweak } from "./chartTweaks";
import { changeUiLanguage } from "../i18n";
import i18n from "../i18n";
import world from "./geoWorld.json";

const map = world as unknown as Boundaries;
const index = locationIndex(map, "world");
const regions: GeoConfig = {
  type: "choropleth",
  fields: { region: "country", measure: "sales" },
  aggregation: "unique",
  palette: "auto",
  intensity: 18,
};
const table = (rows: Record<string, unknown>[]) => ({ columns: Object.keys(rows[0]), rows });
const sales = table([
  { country: "US", sales: 0 },
  { country: "U.S.A.", sales: 20 },
  { country: "GB", sales: null },
  { country: "CA", sales: 0 },
  { country: "Congo", sales: 7 },
  { country: "Atlantis", sales: 99 },
]);
const analyze = (config: GeoConfig, manual = new Map<string, string>()) =>
  analyzeGeo(sales, config, index, manual, true);
it("detects names and ranges without guessing from numbers", () => {
  expect(detectGeo(table([{ age: 80, price: 120 }]))).toEqual({});
  expect(detectGeo(table([{ Latitude: 12, LNG: 15, sales: 7 }]))).toEqual({
    lat: "Latitude",
    lon: "LNG",
    measure: "sales",
  });
  expect(detectGeo(table([{ lat: 1, latitude: 2, lng: 8 }])).lat).toBeUndefined();
  expect(recommend(table([{ source_lat: 5, source_lon: 9, destination_lat: 20, destination_lon: 13 }]))).toBe(
    "geoFlow"
  );
  expect(recommend(table([{ lat: 1, lng: 2 }]))).toBe("geoBubble");
  expect(recommend(table([{ lat: 100, lng: 2 }]))).not.toBe("geoBubble");
  expect(recommend(table([{ country_code: "USA", sales: 15 }]))).toBe("choropleth");
  for (const field of ["state", "province", "city", "district", "region", "subdivision code", "ISO alpha 3"])
    expect(regionLevel(field)).toBeTruthy();
});
it("preserves poles and zero and rejects invalid coordinates", () => {
  expect(coordinate(-180, 90)).toEqual([-180, 90]);
  expect(coordinate("0", 0)).toEqual([0, 0]);
  for (const v of [null, undefined, Infinity, NaN, 181, "", false, "12px"])
    expect(coordinate(v, 5)).toBeNull();
  expect(coordinate(0, -91)).toBeNull();
});
it("matches exact ISO codes, aliases and Unicode, never substrings", () => {
  for (const k of ["US", "USA", "United States", "Estados Unidos", "संयुक्त राज्य अमेरिका"])
    expect([...index.get(normalizeLocation(k))!]).toEqual(["United States of America"]);
  expect(index.get(normalizeLocation("  Côte   d’Ivoire "))).toContain("Ivory Coast");
  expect(index.get("congo")?.size).toBe(2);
  expect(index.get("korea")?.size).toBe(2);
  expect(index.has("united")).toBe(false);
  expect(index.has("india")).toBe(false);
  expect(map.features).toHaveLength(169);
});
it("keeps ambiguity, missing values, zeros and repeats distinct", () => {
  expect(analyze(regions)).toMatchObject({
    matched: 4,
    unmatched: 1,
    ambiguous: 1,
    duplicate: true,
    badValue: 1,
    marks: [],
  });
  const a = analyze({ ...regions, aggregation: "mean" });
  expect(a.marks.map((x) => x.value)).toEqual([10, 0]);
  expect(a.marks[0].rows).toEqual([0, 1]);
  const b = analyze({ ...regions, aggregation: "sum" }, new Map([["Congo", "Republic of the Congo"]]));
  expect(b.marks.map((x) => x.value)).toEqual([20, 0, 7]);
  expect(b.ambiguous).toBe(0);
  expect(sales.rows[0].country).toBe("US");
});
it("does not treat a city name as a confirmed country", () => {
  const data = table([{ city: "Georgia", sales: 2 }]);
  expect(
    analyzeGeo(data, { ...regions, fields: { region: "city", measure: "sales" } }, index, new Map(), true)
      .marks
  ).toHaveLength(0);
});
const square = [
  [
    [1, 1],
    [2, 1],
    [2, 2],
    [1, 2],
    [1, 1],
  ],
];
const polygon = { type: "Polygon", coordinates: square };
const feature = {
  type: "Feature",
  properties: { name: "Maharashtra", id: 1, unsafe: { script: 1 } },
  geometry: polygon,
};
const parse = (v: unknown) => parseBoundaries(JSON.stringify(v));
it("uses only selected scalar identifiers and opt-in Indian aliases on synthetic geometry", () => {
  const parsed = parse(feature);
  expect(parsed.keys).toEqual(["name", "id"]);
  const b = parsed.select("name");
  expect(b.features[0].properties).toEqual({ name: "Maharashtra" });
  expect(locationIndex(b, "custom").has("महाराष्ट्र")).toBe(false);
  for (const key of ["महाराष्ट्र", "IN-MH"])
    expect(locationIndex(b, "india").get(normalizeLocation(key))).toContain("Maharashtra");
  expect(parse({ ...polygon, id: "A" }).select("id").features).toHaveLength(1);
  expect(
    parse({ ...feature, geometry: { type: "MultiPolygon", coordinates: [square] } }).select("id").features
  ).toHaveLength(1);
});
it("prevents duplicate names but permits another unique property", () => {
  const p = parse({
    type: "FeatureCollection",
    features: [feature, { ...feature, properties: { id: 2, name: " MAHARASHTRA " } }],
  });
  expect(() => p.select("name")).toThrow();
  expect(p.select("id").features).toHaveLength(2);
});
it("rejects malformed, nested, open, nonfinite, degenerate and oversized imports", () => {
  for (const v of [
    {},
    null,
    [],
    { type: "Point" },
    polygon,
    { ...feature, properties: null },
    { ...feature, crs: "external" },
    { ...feature, properties: { name: "__proto__" } },
    { type: "FeatureCollection", features: Array(1001).fill(feature) },
  ])
    expect(() => parse(v)).toThrow();
  for (const coords of [
    [],
    [square],
    [
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [2, 2],
      ],
    ],
    [
      [
        [181, 1],
        [2, 1],
        [2, 2],
        [181, 1],
      ],
    ],
    [
      [
        [1, 1],
        [2, 2],
        [3, 3],
        [1, 1],
      ],
    ],
    [
      [
        [1, 1],
        [Infinity, 2],
        [2, 2],
        [1, 1],
      ],
    ],
    [Array(100001).fill([0, 0])],
  ])
    expect(() => parse({ ...polygon, id: 1, coordinates: coords })).toThrow();
  expect(() => parseBoundaries(" ".repeat(maxBytes + 1))).toThrow();
  expect(() => parseBoundaries("{")).toThrow();
  expect(() =>
    parse({
      ...feature,
      properties: { name: "A", nested: JSON.parse("[".repeat(20) + "1" + "]".repeat(20)) },
    })
  ).toThrow();
});
it("checks valid flows, optional weights, negatives and repeated points", () => {
  const r = table([
    { x: 0, y: 0, z: 1, w: 2, v: 4 },
    { x: 0, y: 0, z: 0, w: 0, v: 1 },
    { x: 1, y: 91, z: 0, w: 1, v: 2 },
    { x: 5, y: 5, z: 6, w: 6, v: -1 },
  ]);
  const run = (type: GeoType) =>
    analyzeGeo(
      r,
      {
        ...regions,
        type,
        fields: { lat: "y", lon: "x", fromLat: "y", fromLon: "x", toLat: "w", toLon: "z", measure: "v" },
      },
      index,
      new Map(),
      false
    );
  expect(run("geoFlow")).toMatchObject({ invalid: 2, badValue: 1, matched: 1 });
  expect(run("geoHeatmap")).toMatchObject({ invalid: 1, badValue: 1, matched: 2 });
  expect(run("geoBubble").marks.map((m) => m.value)).toEqual([4, 1]);
});
it("retains measured zero but never adds heat for a missing or zero weight", async () => {
  const { geoOptions } = await import("./geoRenderer");
  const input = table([0, 2, 4, null, -1].map((weight) => ({ lat: 12, lon: 20, weight })));
  const config: GeoConfig = {
    ...regions,
    type: "geoHeatmap",
    fields: { lat: "lat", lon: "lon", measure: "weight" },
  };
  const info = analyzeGeo(input, config, index, new Map(), false);
  expect(info.badValue).toBe(2);
  expect(info.marks.map((m) => m.value)).toEqual([0, 2, 4]);
  expect(geoOptions("land", info.marks, config, false, "en", "weight")).toMatchObject({
    series: [
      { type: "heatmap", data: [{ value: [20, 12, 2] }, { value: [20, 12, 4] }] },
      { type: "scatter" },
    ],
  });
});
it("uses directional flow endpoints in longitude-first order and limits large results", async () => {
  const { geoOptions } = await import("./geoRenderer");
  const row = { a: 0, b: -4, c: 15, d: 40, weight: 4 };
  const config: GeoConfig = {
    ...regions,
    type: "geoFlow",
    fields: { fromLat: "a", fromLon: "b", toLat: "c", toLon: "d", measure: "weight" },
  };
  const get = (n: number) => analyzeGeo(table(Array(n).fill(row)), config, index, new Map(), false);
  expect(get(2001)).toMatchObject({ excessive: true, marks: [] });
  expect(geoOptions("land", get(1).marks, config, true, "en", "weight")).toMatchObject({
    series: [
      {
        type: "lines",
        symbol: ["none", "arrow"],
        data: [
          {
            coords: [
              [-4, 0],
              [40, 15],
            ],
            lineStyle: { width: 7 },
          },
        ],
      },
    ],
  });
});
it("creates safe options, area-scaled bubbles and reusable isolated registrations", async () => {
  const { geoOptions, acquireMap } = await import("./geoRenderer");
  const marks = [
    { name: "<script>", rows: [0], point: [0, 0], value: 1 },
    { name: "B", rows: [1], point: [1, 1], value: 4 },
  ];
  const opts = geoOptions("x", marks, { ...regions, type: "geoBubble" }, true, "en", "sales");
  expect(opts).toMatchObject({
    tooltip: { renderMode: "richText" },
    series: [{ data: [{ symbolSize: 21 }, { symbolSize: 42 }] }],
  });
  expect(geoOptions("x", marks, regions, false, "en", "sales")).toMatchObject({
    series: [{ type: "map", roam: true }],
  });
  const b = parse(feature).select("name");
  const a = acquireMap("custom", b),
    other = acquireMap("custom", b);
  expect(a.key).not.toBe(other.key);
  a.release();
  a.release();
  const reuse = acquireMap("custom", b);
  expect(reuse.key).toBe(a.key);
  reuse.release();
  other.release();
});
for (const type of geoTypes)
  it(type + " strips unsupported model properties and shares lazy imports", async () => {
    expect(validateChartConfig({ type, formatter: "bad", mapUrl: "remote" })).toEqual({ type, title: "" });
    const [a, b] = await Promise.all([selectableCharts[type].load(), selectableCharts[type].load()]);
    expect(a.default).toBe(b.default);
  });
it("distinguishes map switches from new analytical requests", async () => {
  expect(await localizedTweak("Show sales by country on a world map.")).toBeNull();
  expect(await localizedTweak("महाराष्ट्रातील विक्री नकाशावर दाखवा.")).toBeNull();
  for (const [q, id] of [
    ["Display these coordinates as a bubble map.", "geoBubble"],
    ["Show geographic density.", "geoHeatmap"],
    ["Show me a world map", "choropleth"],
    ["Show movement between locations.", "geoFlow"],
    ["इसे भारत के नक्शे पर दिखाओ।", "choropleth"],
  ])
    expect(await localizedTweak(q)).toEqual({ chartType: id });
});
const commands = {
  en: "Show this as a",
  hi: "दिखाओ",
  mr: "दाखवा",
  gu: "બતાવો",
  ta: "காட்டு",
  te: "చూపు",
  bn: "দেখাও",
  kn: "ತೋರಿಸು",
  ml: "കാണിക്കുക",
  pa: "ਦਿਖਾਓ",
  es: "muestra como",
  fr: "Affichez ces données sous forme de",
};
for (const lang of Object.keys(commands) as (keyof typeof commands)[])
  it("switches map labels in " + lang, async () => {
    await changeUiLanguage(lang);
    for (const type of geoTypes)
      expect(await localizedTweak(commands[lang] + " " + i18n.t("chart." + type))).toEqual({
        chartType: type,
      });
  });
afterAll(() => changeUiLanguage("en"));
