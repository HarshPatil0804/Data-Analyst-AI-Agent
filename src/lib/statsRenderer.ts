import { use as register } from "echarts/core";
import { BoxplotChart, RadarChart, HeatmapChart } from "echarts/charts";
import { RadarComponent, VisualMapComponent } from "echarts/components";
export { init } from "./chartRenderer";
register([BoxplotChart, RadarChart, HeatmapChart, RadarComponent, VisualMapComponent]);
