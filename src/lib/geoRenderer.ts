import { use as register, registerMap, init, type EChartsCoreOption } from "echarts/core";
import { MapChart, LinesChart, HeatmapChart, ScatterChart } from "echarts/charts";
import { GeoComponent, VisualMapComponent, TooltipComponent, TitleComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { numberOf } from "./chartStats";
import type { Boundaries } from "./geoData";
import type { GeoConfig, Mark } from "./geoAnalysis";

register([
  MapChart,
  LinesChart,
  HeatmapChart,
  ScatterChart,
  GeoComponent,
  VisualMapComponent,
  TooltipComponent,
  TitleComponent,
  CanvasRenderer,
]);
export { init };
const installed = new Set<string>();
const free: string[] = [];
let next = 0;
function install(key: string, map: Boundaries) {
  registerMap(key, map as unknown as Parameters<typeof registerMap>[1]);
}
// ECharts has no public unregisterMap. Reuse cleared per-view slots so
// concurrent imports never overwrite another viewer's private boundaries.
export function acquireMap(source: "land" | "world" | "custom", data: Boundaries) {
  if (source !== "custom") {
    if (!installed.has(source)) {
      install(source, data);
      installed.add(source);
    }
    return { key: source, release() {} };
  }
  const key = free.pop() ?? "local-" + next++;
  install(key, data);
  let active = true;
  return {
    key,
    release() {
      if (active) {
        active = false;
        install(key, { type: "FeatureCollection", features: [] });
        free.push(key);
      }
    },
  };
}
const colors = ["#0284c7", "#ea580c", "#16a34a", "#9333ea", "#be123c", "#0d9488", "#ca8a04", "#64748b"];
export function geoOptions(
  map: string,
  marks: Mark[],
  config: GeoConfig,
  dark: boolean,
  locale: string,
  caption: string,
  title = caption
): EChartsCoreOption {
  const { type, palette, intensity, fields } = config;
  const values = marks.map((m) => m.value);
  const max = Math.max(...values),
    min = Math.min(...values),
    span = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const diverge = palette === "diverging" || (palette === "auto" && min < 0);
  const format = new Intl.NumberFormat(locale, { maximumSignificantDigits: 10 });
  const ink = dark ? "#f1f5f9" : "#1e293b";
  const style = {
    areaColor: dark ? "#39455b" : "#dce3eb",
    borderColor: dark ? "#8795ac" : "#fff",
    borderWidth: 0.6,
  };
  const frame = {
    map,
    // Keep longitude and latitude at the same scale when the container changes.
    preserveAspect: "contain",
    aspectScale: 1,
    roam: true,
    scaleLimit: { min: 1, max: 32 },
    top: 30,
    bottom: 65,
    left: 10,
    right: 10,
    itemStyle: style,
    emphasis: { itemStyle: { areaColor: "#eab308" } },
    selectedMode: "single",
  };
  const base = {
    animation: false,
    title: {
      text: title,
      top: 5,
      left: "center",
      textStyle: { color: ink, fontSize: 12, overflow: "truncate", width: 280 },
    },
    tooltip: {
      renderMode: "richText",
      confine: true,
      formatter: ({ name, data }: { name: string; data?: { index: number } }) => {
        const mark = data && marks[data.index];
        if (!mark) return name + "  —";
        return (
          mark.name +
          "\n" +
          caption +
          "  " +
          format.format(mark.value) +
          (mark.color != null ? "\n" + fields.color + "  " + mark.color : "")
        );
      },
    },
  };
  const visual = {
    type: "continuous",
    seriesIndex: 0,
    orient: "horizontal",
    bottom: 3,
    left: "center",
    itemWidth: 12,
    itemHeight: 120,
    textStyle: { color: ink },
    formatter: (v: number) => format.format(v),
    calculable: true,
  };
  if (type === "choropleth")
    return {
      ...base,
      visualMap: {
        ...visual,
        min: diverge ? -span : Math.min(0, min),
        max: diverge ? span : max || 1,
        inRange: { color: diverge ? ["#b91c1c", "#faf5df", "#087f8c"] : ["#dbeafe", "#0284c7", "#312e81"] },
      },
      series: [
        {
          ...frame,
          type: "map",
          data: marks.map(({ name, value }, index) => ({ name, value, index })),
          select: { itemStyle: { borderColor: "#eab308", borderWidth: 3 } },
        },
      ],
    };
  const geo = {
    ...frame,
    selectedMode: false,
    silent: false,
    tooltip: { show: false },
    emphasis: { disabled: true },
  };
  const points = marks.map((m, index) => ({ index, value: [...m.point!, m.value], name: m.name }));
  if (type === "geoFlow")
    return {
      ...base,
      geo,
      series: [
        {
          type: "lines",
          coordinateSystem: "geo",
          symbol: ["none", "arrow"],
          symbolSize: 9,
          lineStyle: { opacity: 0.8, color: dark ? "#7dd3fc" : "#0369a1" },
          data: marks.map((m, index) => ({
            name: m.name,
            coords: [m.point, m.target],
            index,
            value: m.value,
            lineStyle: { width: fields.measure ? 1 + 6 * Math.sqrt(m.value / span) : 2 },
          })),
        },
      ],
    };
  if (type === "geoHeatmap")
    return {
      ...base,
      geo,
      visualMap: {
        ...visual,
        min: 0,
        max: span,
        dimension: 2,
        inRange: { color: ["#312e81", "#06b6d4", "#fde047", "#dc2626"] },
      },
      series: [
        {
          type: "heatmap",
          coordinateSystem: "geo",
          data: points.filter((p) => p.value[2] > 0),
          pointSize: intensity,
          blurSize: intensity,
          silent: true,
        },
        {
          type: "scatter",
          coordinateSystem: "geo",
          symbolSize: 12,
          itemStyle: { opacity: 0.01 },
          data: points,
        },
      ],
    };
  const categories = new Map([...new Set(marks.map((m) => m.color))].map((c, i) => [c, i]));
  const numeric = fields.color && marks.every((m) => Number.isFinite(numberOf(m.color)));
  const colorValues = marks.map((m) => numberOf(m.color));
  const minimum = Math.min(...colorValues),
    maximum = Math.max(...colorValues);
  const continuous = numeric && minimum < maximum;
  return {
    ...base,
    geo,
    visualMap: continuous
      ? { ...visual, min: minimum, max: maximum, dimension: 3, inRange: { color: ["#22d3ee", "#6d28d9"] } }
      : undefined,
    series: [
      {
        type: "scatter",
        coordinateSystem: "geo",
        selectedMode: "single",
        select: { itemStyle: { borderColor: "#fbbf24", borderWidth: 3 } },
        data: points.map((p, i) => ({
          ...p,
          value: continuous ? [...p.value, colorValues[i]] : p.value,
          symbolSize: fields.measure ? 42 * Math.sqrt(marks[i].value / span) : 12,
          itemStyle: {
            color: continuous ? undefined : colors[categories.get(marks[i].color)! % colors.length],
            opacity: 0.8,
            borderWidth: 1,
            borderColor: ink,
          },
        })),
      },
    ],
  };
}
