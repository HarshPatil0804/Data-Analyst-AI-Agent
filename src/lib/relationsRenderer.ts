import { use as register } from "echarts/core";
import { SankeyChart, GraphChart, ParallelChart } from "echarts/charts";
import { ParallelComponent } from "echarts/components";
export { init } from "./chartRenderer";
register([SankeyChart, GraphChart, ParallelChart, ParallelComponent]);
