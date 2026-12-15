import { use as register } from "echarts/core";
import { TreeChart, TreemapChart, SunburstChart } from "echarts/charts";

export { init } from "./chartRenderer";
register([TreeChart, TreemapChart, SunburstChart]);
