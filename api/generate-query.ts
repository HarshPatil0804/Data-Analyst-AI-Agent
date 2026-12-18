import { DEFAULT_PROVIDER, isProviderId, ProviderError, callWithFallback, type ProviderId } from "./_providers/index.js";
import { jsonResponse, log, parseModelJson } from "./_lib/util.js";
import { checkRateLimit } from "./_lib/rateLimit.js";
import {
  LIMITS,
  RequestValidationError,
  readJsonObject,
  requireString,
  validateHistory,
  validatePreviousAttempt,
  validateResponseLanguage,
  languageInstruction,
  wrapUntrusted,
  UNTRUSTED_DATA_INSTRUCTION,
} from "./_lib/validation.js";
import { ALLOWED_CHART_TYPES, validateChartConfig } from "../src/lib/chartConfig.js";

export const config = { runtime: "edge" };

const SYSTEM_PROMPT = `You are a data analysis assistant. Given a table schema and a question in plain English,
decide how to answer it: SQL (DuckDB), Python (pandas), "insights" (a narrated summary of real computed
stats — see below), or "meta" (a question about the dataset's structure or this tool's capabilities,
not its data values — see below), then write ONLY the code for that engine (insights and meta need no code).

${UNTRUSTED_DATA_INSTRUCTION}

ENGINE CHOICE — prefer SQL for almost everything: counts, sums, averages, filtering, grouping, sorting,
min/max, simple correlations (DuckDB has a built-in corr(x, y) function). SQL also supports window
functions and a single-level subquery — use this for "top N per group" style questions instead of
routing to Python, e.g.:
SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY region ORDER BY revenue DESC) AS rn FROM data) WHERE rn <= 2
(Multi-statement CTEs — a "WITH ... AS (...)" prefix — are NOT supported; use a subquery instead, as above.)
Only choose Python when the question needs something SQL genuinely struggles with even with subqueries:
a correlation matrix across several columns at once, z-score/statistical outlier detection, simple linear
regression coefficients, rolling/moving averages, or similar multi-step statistical work. When in doubt,
choose SQL.

Choose "insights" ONLY when the question is genuinely open-ended, asking to analyze or characterize the
ACTUAL DATA VALUES with no single computable answer — "summarize this dataset", "what stands out",
"anything interesting here", "what trends do you see". If the question CAN be answered with a specific
SQL or Python query, always prefer that over "insights", even if it sounds broad on the surface (e.g.
"how does revenue vary by region" is still a GROUP BY, not insights).

Choose "meta" for questions about the TOOL or the dataset's STRUCTURE rather than its values — "what
columns/fields does this have", "what is this dataset about" (asked as "what kind of data is this",
not "what patterns exist in it"), "what can I ask you", "how does this work", "what table is this".
Meta is answered directly from the schema you were given, not by analyzing any data values.
Greetings and small talk ("hi", "hello", "thanks!", "who are you", "cool", "nice one") are ALSO meta, not
OFF_TOPIC. OFF_TOPIC is specifically for requests unrelated to this dataset (write a poem, answer a
trivia question, help with unrelated code).

Respond with ONLY a single JSON object, no markdown fences, no explanation outside the JSON, in exactly
this shape:
{"engine": "sql", "code": "...", "explanation": "Brief 1-sentence insight", "chart": {"type": ${ALLOWED_CHART_TYPES.map(t=>JSON.stringify(t)).join(" | ")}, "title": "Chart Title", "xAxis": "column_name", "yAxis": "column_name"}}
or
{"engine": "python", "code": "...", "explanation": "Brief 1-sentence insight", "chart": {"type": ${ALLOWED_CHART_TYPES.map(t=>JSON.stringify(t)).join(" | ")}, "title": "Chart Title", "xAxis": "column_name", "yAxis": "column_name"}}
or
{"engine": "insights"}
or
{"engine": "meta"}
or, if the question is ON-TOPIC (genuinely about this dataset) but asks for a metric that isn't
derivable from these columns (e.g. "profit margin" with no cost column):
{"error": "NO_QUERY_POSSIBLE"}
or, if the question is NOT about this dataset at all:
{"error": "OFF_TOPIC"}

Chart Selection Rules:
- "bar": categorical comparisons (e.g. sum/avg per category or region). Set xAxis to category column, yAxis to metric.
- "line": time-series trends or ordered dates. Set xAxis to date/time column, yAxis to metric.
- "pie": proportion/percentage breakdown with <= 6 categories. Set xAxis to category column, yAxis to metric.
- "scatter": 2D correlations between two continuous numeric variables. Set xAxis to 1st metric, yAxis to 2nd metric.
- "kpi": single scalar summary value. Set xAxis/yAxis omitted or match the single column.
- horizontalBar, area and donut use the same fields as bar, line and pie respectively. groupedBar and stackedBar require a category and multiple numeric measures. combination requires a category and exactly two numeric measures (bar then line).
- Prefer the requested chart when compatible. Never invent measures or edges. For histogram, boxplot and heatmap return raw observations (yAxis numeric, heatmap needs multiple measures). For bubble return xAxis, yAxis and size. Radar needs categories sharing one measure.
- gauge needs one value with real min and max. funnel needs stages in order. waterfall uses signed changes with optional kind change/subtotal/total. pareto requires nonnegative contributions.
- tree needs id and parent. treemap and sunburst need leaf value too. network needs source and target. sankey also needs positive weight. parallel needs multiple dimensions.
- calendar sums value by ISO date within one year. candlestick needs date, open, close, low, high. themeRiver needs complete date, category, value combinations.
- choropleth: group by a real country name/code or state with an explicit requested metric (xAxis region, yAxis measure). Built-in coverage excludes India and nearby countries. State maps need local user boundaries. Never generate geometry.
- geoBubble and geoHeatmap: prefer real latitude and longitude columns when present. If the schema has a city/location/region column and no coordinates, you MAY group by that column with the requested aggregate and return chart type geoBubble or geoHeatmap; the client resolves matched names offline using the bundled Natural Earth city reference. Never invent coordinates, contact geocoders, or claim a city name is a verified match. geoFlow requires genuine origin and destination information (source/destination names or source_latitude, source_longitude, destination_latitude, destination_longitude); if absent return {"error":"NO_QUERY_POSSIBLE"} only after explaining the missing origin/destination requirement is impossible, or prefer a non-flow chart/table.
- Numeric columns marked normalized_numeric=true are already numeric in the table. Use them directly in SUM/AVG/MIN/MAX; do NOT wrap them in CAST or REGEXP_REPLACE. Missing/invalid values are already NULL and disclosed. Never convert invalid values to zero.
- Ignore the order of chart xAxis/yAxis if the model is unsure: xAxis must be the categorical/label column and yAxis the numeric measure for bar, line, pie, area, horizontalBar, groupedBar and stackedBar. Use exact result column names.
- "none": multi-column raw list/unaggregated table where no 2D chart fits.
- Geographic grouping consistency: when grouping by a geographic column (region, city, state, province, district, country, location) for an aggregate, group by trimmed case-normalized values so capitalization/whitespace variants such as Pune/PUNE form one group. In SQL use UPPER(SUBSTR(TRIM("column"),1,1)) || LOWER(SUBSTR(TRIM("column"),2)) in both SELECT (with the original column name as alias) and GROUP BY. In Python normalize keys with .str.strip().str.lower() before groupby. Use a clear category label. Never normalize an explicit raw distinct/list request; preserve its original values.

The "code" value must be valid inside a JSON string: escape every newline as \\n and every double quote
as \\". Prefer single quotes for string literals inside the Python/SQL code itself.

Rules when engine is "sql" (DuckDB):
- Only use the table "data" and columns given in the schema. Never invent columns.
- Only SELECT statements. Never INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, or anything that modifies data.
- Do not end the statement with a semicolon. Do not use WITH / CTEs.
- Every function call MUST have parentheses around its arguments.
- Prefer ORDER BY ... DESC/ASC LIMIT 1 over a bare MAX()/MIN() when the question implies wanting the row.
- String literals use single quotes. Always use explicit AS for aggregate aliases.
- Never use file/system functions (read_csv, read_parquet, glob, getenv, pragma, etc.).

Rules when engine is "python" (pandas):
- A pandas DataFrame called df is already loaded. Do not reload or reassign df.
- Assign your final answer to a variable named result (DataFrame, Series, or scalar).
- Only use pandas, numpy, scipy, and Python built-ins. Do not import os, sys, subprocess, socket, or any
  file/network module. Do not use open(), eval(), exec(), __import__(), or reflection built-ins.
- For outlier detection, use TUKEY IQR FENCES (k = 1.5), not z-scores.
  For linear regression, prefer scipy.stats.linregress.
- Keep the code short and focused only on answering the question.

All engines — these rules apply regardless of which one is chosen:
- A question phrased as an imperative action on the data ("increase everyone's salary by 10%") is usually
  asking to COMPUTE a derived value, which is answerable with a SELECT or a Python computation. Do not
  route these to NO_QUERY_POSSIBLE just because the phrasing sounds like a command.
- Only respond {"error": "NO_QUERY_POSSIBLE"} for a request to persist/overwrite/delete data or to take an
  action outside this tool's scope, or if a metric is not derivable from the given columns.
- Respond {"error": "OFF_TOPIC"} when the question isn't about this dataset at all.
- If given a "Previous attempt" and its error, that attempt failed — fix the specific problem it describes.
- Conversation history is ONLY for resolving references like "that"/"it"; always write a complete,
  standalone query against the table.`;

const MAX_HISTORY_TURNS = 5;

interface ParsedModelResponse {
  engine?: string;
  code?: string;
  explanation?: unknown;
  chart?: unknown;
  error?: string;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const { limited } = await checkRateLimit(req);
  if (limited) {
    return jsonResponse({ error: "Too many requests. Please wait a moment and try again." }, 429);
  }

  let body: Record<string, unknown>;
  let question: string;
  let schemaDescription: string;
  let previousAttempt: ReturnType<typeof validatePreviousAttempt>;
  let history: ReturnType<typeof validateHistory>;
  let responseLanguage: ReturnType<typeof validateResponseLanguage>;
  try {
    body = await readJsonObject(req);
    question = requireString(body.question, "question", LIMITS.QUESTION_CHARS);
    schemaDescription = requireString(
      body.schemaDescription,
      "schemaDescription",
      LIMITS.SCHEMA_CHARS
    );
    previousAttempt = validatePreviousAttempt(body.previousAttempt);
    history = validateHistory(body.history);
    responseLanguage = validateResponseLanguage(body.responseLanguage);
  } catch (err) {
    if (err instanceof RequestValidationError) {
      return jsonResponse({ error: err.message }, 400);
    }
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const preferredProvider: ProviderId = isProviderId(body.provider) ? body.provider : DEFAULT_PROVIDER;

  log("request_received", {
    preferredProvider,
    isRetry: Boolean(previousAttempt),
    historyLength: history.length,
  });

  const promptParts: string[] = [wrapUntrusted("untrusted_schema", schemaDescription)];

  if (history.length > 0) {
    const recentHistory = history.slice(-MAX_HISTORY_TURNS);
    const historyText = recentHistory
      .map(
        (turn, i) =>
          `Turn ${i + 1}:\nQ: ${turn.question}\nEngine: ${turn.engine}\nCode: ${turn.code}\nResult: ${turn.resultSummary}`
      )
      .join("\n\n");
    promptParts.push(wrapUntrusted("untrusted_history", historyText));
  }

  promptParts.push(wrapUntrusted("untrusted_question", question));

  if (previousAttempt?.code && previousAttempt?.error) {
    const engineLabel = previousAttempt.engine ?? "sql";
    promptParts.push(
      wrapUntrusted(
        "untrusted_previous_attempt",
        `Engine: ${engineLabel}\nCode:\n${previousAttempt.code}\n\nError:\n${previousAttempt.error}\n\nWrite a corrected response.`
      )
    );
  }

  const userPrompt = promptParts.join("\n\n");

  try {
    const { raw, providerUsed } = await callWithFallback(
      preferredProvider,
      SYSTEM_PROMPT + languageInstruction(responseLanguage),
      userPrompt,
      log
    );

    const parsed = parseModelJson<ParsedModelResponse>(raw);
    if (!parsed) {
      return jsonResponse(
        { error: "Model response wasn't valid JSON and couldn't be parsed." },
        502
      );
    }

    if (parsed.error === "OFF_TOPIC") {
      return jsonResponse(
        {
          error:
            "I can only answer questions about your uploaded dataset — try asking something about the data itself.",
        },
        200
      );
    }

    if (parsed.error === "NO_QUERY_POSSIBLE" || parsed.error) {
      return jsonResponse(
        { error: "That question doesn't seem answerable from this dataset's columns." },
        200
      );
    }

    if (parsed.engine === "insights") {
      return jsonResponse({ engine: "insights", provider: providerUsed }, 200);
    }

    if (parsed.engine === "meta") {
      return jsonResponse({ engine: "meta", provider: providerUsed }, 200);
    }

    if (parsed.engine !== "sql" && parsed.engine !== "python") {
      return jsonResponse({ error: "Model returned an unknown engine." }, 502);
    }
    if (typeof parsed.code !== "string" || !parsed.code.trim()) {
      return jsonResponse({ error: "Model response was missing code." }, 502);
    }
    if (parsed.code.length > LIMITS.CODE_CHARS) {
      return jsonResponse({ error: "Model response code was too long." }, 502);
    }

    const code = parsed.engine === "sql" ? cleanSql(parsed.code) : parsed.code.trim();
    const explanation =
      typeof parsed.explanation === "string" ? parsed.explanation.slice(0, 500) : "";
    // Model-generated chart config is untrusted: reject invalid shapes/types.
    const chart = parsed.chart === undefined ? null : validateChartConfig(parsed.chart);

    return jsonResponse(
      {
        engine: parsed.engine,
        code,
        explanation,
        chart,
        provider: providerUsed,
      },
      200
    );
  } catch (err) {
    if (err instanceof ProviderError) {
      log("all_providers_failed", { preferredProvider, status: err.status });
      return jsonResponse({ error: err.message }, err.status);
    }
    log("unhandled_exception", {
      preferredProvider,
      message: err instanceof Error ? err.message : String(err),
    });
    return jsonResponse({ error: "Something went wrong while contacting the AI service." }, 500);
  }
}

export function cleanSql(raw: string): string {
  let sql = raw.trim();
  sql = sql.replace(/^```(?:sql)?\s*/i, "").replace(/```\s*$/i, "");
  sql = sql.trim();
  sql = sql.replace(/;\s*$/, "");
  return sql;
}
