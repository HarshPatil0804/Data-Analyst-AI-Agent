# AI Data Analyst Agent

[![CI](https://github.com/HarshPatil0804/Data-Analyst-AI-Agent/actions/workflows/ci.yml/badge.svg)](https://github.com/HarshPatil0804/Data-Analyst-AI-Agent/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Deploy%20on%20Vercel-blue?style=flat&logo=vercel)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FHarshPatil0804%2FData-Analyst-AI-Agent)
![zero server cost](https://img.shields.io/badge/server%20cost-%240-blue)

> 🚀 **Live Demo**: [https://data-analyst-ai-agent-nu.vercel.app](https://data-analyst-ai-agent-nu.vercel.app)

Upload a CSV, Excel (.xlsx), or JSON file, ask questions about it in plain English, and get a real, verified, executed answer back — not a guess.

**Data privacy, in one line:** parsing and computation happen in your browser — your dataset is not uploaded and never sent to the AI provider. To generate answers, your question, column names/types (schema metadata), and a compact preview of computed result rows are sent to the configured external LLM provider (Groq, Gemini, Mistral, Cerebras, or Cohere). Conversation history is stored in Supabase only if you log in, and you can delete it at any time. Before asking your first question, the app shows a consent notice and lets you disable sending computed result previews to AI.

## The Problem This Solves

Most "AI + your data" demos are LLM chat wrappers: the model reads a sample of your rows and generates plausible-sounding prose. It's confident, but frequently wrong — there's no code execution, no verification, and nothing stopping it from hallucinating figures that sound convincing.

This project takes a deterministic execution approach:
- For computable questions, the LLM writes **SQL or Python**. That code is **validated** against the real schema and an AST/heuristic safety layer, then **executed directly** against the data, displaying only verified results.
- If code is unsafe, hallucinates nonexistent columns, or errors during runtime, the system **retries with full error context fed back to the model** (up to 3 attempts).
- For open-ended questions (*"summarize this dataset"*, *"what stands out"*), an **insights engine** runs batched DuckDB queries for real summary metrics (min/max/avg/stddev and correlations), then has the model narrate *only* those real numbers.
- For structural inquiries (*"what columns do you have"*, *"what can I ask you"*), a **meta engine** answers instantly and for free from schema facts already known in the browser, requiring no LLM call.
- For unrelated questions, the agent declines honestly instead of fabricating responses.

Every answer displays a badge for the active engine and model provider, and toggling **Dev Mode** reveals the exact generated SQL/Python code.

## Architecture

```mermaid
flowchart TD
    U["Data Upload<br/>(CSV / XLSX / JSON)"] --> P["Client Parse & Type Infer<br/>(PapaParse / SheetJS)"]
    P --> D["DuckDB-WASM<br/>(In-Browser SQL Engine)"]

    Q["Question<br/>(Plain English)"] --> E["Edge Function<br/>/api/generate-query"]
    E --> G["Model Provider Cascade<br/>(Groq → Gemini → Mistral → Cerebras → Cohere)"]
    G -->|"SQL, Python, insights, or meta"| V{"Safety Validator"}

    V -->|"SQL"| D
    V -->|"Python"| PY["Pyodide + pandas<br/>(Dedicated Web Worker)"]
    V -->|"insights"| STAT["Precomputed Stats via DuckDB<br/>(min/max/avg/stddev/top-values)"]
    V -->|"meta"| META["Schema-based Response<br/>(Instant, client-side, zero LLM cost)"]
    V -->|"rejected"| R["Self-Correction Loop<br/>(Max 3 retry attempts)"]
    R --> E

    STAT --> NAR["Edge Function<br/>/api/generate-insights"]
    NAR --> G2["Narrative Generation<br/>(Strictly narrates computed figures)"]
    G2 --> NARR["Narrative"]

    D --> RES["Result"]
    PY --> RES
    RES --> C["Interactive Visualization<br/>(Charts / Tables / Metric Cards)"]
    NARR --> C
    META --> C
```

Everything except the LLM call runs **entirely in the browser** — DuckDB-WASM for SQL queries, Pyodide (in a dedicated Web Worker) for statistical Python, and PapaParse/SheetJS for parsing files locally.

## Screenshots

Screenshot assets are not currently checked in; see `docs/screenshots/README.md`. Run the app locally to view the UI.

## Key Technical Decisions

| Choice | Rationale |
|---|---|
| **DuckDB-WASM over backend DB** | Zero server costs, instant analytics directly inside browser memory; the dataset is never uploaded. |
| **Pyodide in a Web Worker** | Warmed up in the background so heavy statistical libraries (NumPy, pandas) load without freezing the UI thread. |
| **5-Provider Failover Chain** | Supports Groq, Gemini, Mistral, Cerebras, and Cohere. If one provider hits a rate limit, requests automatically cascade to the next available provider. |
| **Validation Layer** | Prevents prompt failures, schema hallucinations, and non-SELECT statements before code reaches the execution engines. |
| **Self-Correction Retry Loop** | Feeds runtime or validation errors directly back into the LLM context to automatically fix syntax and logic errors. |
| **Comprehensive Test Suite** | 450+ unit and integration tests covering parsing, normalization, safety validation, chart and geographic validation, dashboard calculations, failover logic, retry cycles, and API request validation. |

## Feature Overview

- **Multi-Format Ingestion**: Upload CSV, Excel (`.xlsx`, `.xls`), and JSON files, or use the pre-packaged 1,440-row demo dataset.
- **Smart Routing**: Routes plain-English questions to DuckDB SQL, Python/pandas, statistical narrative insights, or instant meta-analysis.
- **Interactive Visualizations**: 28 canvas chart families plus four geographic views (choropleth, bubble, heatmap and flow) powered by Apache ECharts 6.1.0, with KPI cards and full table views always available.
- **Session Dashboards**: Pin charts, maps, KPIs and tables to a responsive `/dashboard` workspace; apply typed filters, click chart marks to cross-filter compatible cards, drill down on dates or categories, and export PNG/CSV/config or print to PDF. Dashboards stay in browser-tab memory only and configuration export excludes dataset rows and snapshots by default.
- **Natural Language Chart Adjustments**: Prompt adjustments like *"change to bar chart"* or *"sort descending"* update visualizations immediately client-side.
- **Multilingual Interface and Voice**: Twelve UI languages with localized controls and chart labels, plus consent-gated speech input and locale-aware playback where the browser supports it.
- **Multi-Turn Memory**: Follow up seamlessly on previous queries (e.g., *"now group that by country"*).
- **Session Cache**: Immediate responses for repeated or sample questions without unnecessary API consumption.
- **Dev Mode & Code Inspection**: Inspect and copy the exact generated SQL or Python code behind every answer.
- **Export Capabilities**: Export rendered charts as PNG images (from the active ECharts canvas), download result tables as CSV, or generate comprehensive Markdown conversation summaries.
- **Optional Google Authentication & History**: Persist conversations securely with Supabase OAuth and Row-Level Security (RLS).
- **API Rate Limiting**: Upstash Redis when configured, with an in-memory per-instance fallback in production.

## Getting Started

### Prerequisites

- Node.js 18+
- [Vercel CLI](https://vercel.com/docs/cli) (recommended for running local API routes)
- At least one free LLM API key (e.g., [Groq](https://console.groq.com), [Google Gemini](https://aistudio.google.com/apikey), [Mistral](https://console.mistral.ai), [Cerebras](https://cloud.cerebras.ai), or [Cohere](https://dashboard.cohere.com))

### Installation & Local Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/HarshPatil0804/Data-Analyst-AI-Agent.git
   cd Data-Analyst-AI-Agent
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.local.example .env.local
   ```
   Add your API key (e.g. `GROQ_API_KEY=...`) to `.env.local`.

4. **Run the development server:**
   ```bash
   vercel dev
   ```
   *(Or run `npm run dev` to preview the frontend only; plain Vite also serves the API routes in local development via the built-in middleware).*

## Running Tests

```bash
npm test            # Run test suite once
npm run test:watch  # Run in watch mode
npm run typecheck   # TypeScript check for frontend and API routes
npm run lint        # Lint
npm run build       # Production build
```

Runs comprehensive tests covering file parsers, normalization, SQL/Python validators, chart validation, failover chains, API request validation, and execution retries. CI runs tests, typecheck, lint, build, and `npm audit --omit=dev` without real provider keys.

## Deployment

1. Push your repository to GitHub.
2. Import the project into [Vercel](https://vercel.com).
3. Set your environment variables (`GROQ_API_KEY`, etc.) in **Project Settings → Environment Variables**.
4. Deploy!
