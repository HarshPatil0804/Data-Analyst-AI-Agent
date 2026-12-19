import { use as register } from "echarts/core";
import { FunnelChart, GaugeChart, CandlestickChart } from "echarts/charts";

export { init } from "./chartRenderer";
register([FunnelChart, GaugeChart, CandlestickChart]);
