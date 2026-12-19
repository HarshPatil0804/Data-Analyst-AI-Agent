import { use as register } from "echarts/core";
import { HeatmapChart, CandlestickChart, ThemeRiverChart } from "echarts/charts";
import { CalendarComponent, VisualMapComponent, SingleAxisComponent } from "echarts/components";
export { init } from "./chartRenderer";
register([
  HeatmapChart,
  CandlestickChart,
  ThemeRiverChart,
  CalendarComponent,
  VisualMapComponent,
  SingleAxisComponent,
]);
