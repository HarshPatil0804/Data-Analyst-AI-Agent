import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ECharts } from "echarts/core";
import type { QueryResult } from "../lib/duckdb";
import { detectGeo, regionLevel, type GeoRole, type GeoFields, type GeoType } from "../lib/geoFields";
import { parseBoundaries, locationIndex, maxBytes, type Boundaries } from "../lib/geoData";
import { analyzeGeo, type GeoConfig, type GeoSelection } from "../lib/geoAnalysis";
import { acquireMap, init, geoOptions } from "../lib/geoRenderer";
import { inferCountryContext, loadCityIndex, type CityIndex } from "../lib/geoCityLookup";
import { downloadChartDataUrl } from "../lib/downloadChartPng";
import { downloadResultAsCsv } from "../lib/downloadCsv";
import type { DashboardGeoConfig } from "../lib/dashboardTypes";

type Upload = { parsed: ReturnType<typeof parseBoundaries>; property: string; map?: Boundaries };
const input = "rounded-lg p-1.5 max-w-full bg-[var(--color-surface-muted)]";
const button = "clay clay-pressable px-3 py-1.5 disabled:opacity-50";
interface Props {
  hint?: { xAxis?: string; yAxis?: string };
  type: GeoType;
  result: QueryResult;
  dark: boolean;
  presetGeo?: DashboardGeoConfig;
  onConfigChange?: (config: DashboardGeoConfig) => void;
  onPin?: (config: DashboardGeoConfig) => void;
  onSelection?: (event: GeoSelection | null) => void;
  onChoroplethFallback?: () => void;
  onChoroplethAvailable?: () => void;
  fallback: () => void;
}
export default function GeoView({
  type,
  hint,
  result,
  dark,
  fallback,
  onSelection,
  presetGeo,
  onConfigChange,
  onPin,
  onChoroplethFallback,
  onChoroplethAvailable,
}: Props) {
  const { t, i18n } = useTranslation();
  const regions = type === "choropleth",
    flow = type === "geoFlow",
    heat = type === "geoHeatmap";
  const [fields, setFields] = useState<GeoFields>(() => {
    if (presetGeo?.type === type) return { ...presetGeo.fields };
    const f = detectGeo(result);
    if (regions && hint?.xAxis) f.region = hint.xAxis;
    if (regions && hint?.yAxis) f.measure = hint.yAxis;
    return f;
  });
  const [cityIndex, setCityIndex] = useState<CityIndex>();
  const [aggregation, setAggregation] = useState<GeoConfig["aggregation"]>(
    presetGeo?.aggregation ?? "unique"
  );
  const [palette, setPalette] = useState<GeoConfig["palette"]>(presetGeo?.palette ?? "auto");
  const [intensity, setIntensity] = useState(presetGeo?.intensity ?? 18);
  const [upload, setUpload] = useState<Upload>();
  const [india, setIndia] = useState(presetGeo?.useIndiaAliases ?? false);
  const [error, setError] = useState(false);
  const [manual, setManual] = useState(new Map<string, string>());
  const [selection, setSelection] = useState<GeoSelection | null>(null);
  const [page, setPage] = useState(0);
  const [reset, setReset] = useState(0);
  const [builtin, setBuiltin] = useState<Boundaries>();
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [serial] = useState(() => ({ version: 0 }));
  const chart = useRef<ECharts | null>(null),
    container = useRef<HTMLDivElement>(null);
  const presetMap = presetGeo?.type === type ? presetGeo.sessionGeoJson : undefined;
  const isCustom = Boolean(upload || presetMap);
  const source = isCustom ? "custom" : regions ? "world" : "land";
  const map = upload ? upload.map : presetMap ?? builtin;
  const config = useMemo(
    () => ({ type, fields, aggregation, palette, intensity }),
    [type, fields, aggregation, palette, intensity]
  );
  useEffect(() => {
    let alive = true;
    const load = regions ? import("../lib/geoWorld.json") : import("../lib/geoLand.json");
    load
      .then((data) => {
        if (alive) setBuiltin(data.default as unknown as Boundaries);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      serial.version++;
    };
  }, [regions, serial]);
  const index = useMemo(
    () =>
      regions && map
        ? locationIndex(
            map,
            upload || presetMap ? (india ? "india" : "custom") : "world"
          )
        : new Map<string, Set<string>>(),
    [regions, map, upload, presetMap, india]
  );
  useEffect(() => {
    if (regions || flow) return;
    let alive = true;
    loadCityIndex()
      .then((loaded) => {
        if (alive) setCityIndex(loaded);
      })
      .catch(() => {
        // Offline lookup is optional; explicit coordinates still work.
      });
    return () => {
      alive = false;
    };
  }, [regions, flow]);
  const cityLookup = useMemo(() => {
    if (!cityIndex || !fields.region || (fields.lon && fields.lat)) return undefined;
    const values = result.rows.map((row) => row[fields.region!]);
    return {
      index: cityIndex,
      context: { country: inferCountryContext(cityIndex, values) },
    };
  }, [cityIndex, fields.region, fields.lon, fields.lat, result.rows]);
  const info = useMemo(
    () => analyzeGeo(result, config, index, manual, !upload, cityLookup),
    [result, config, index, manual, upload, cityLookup]
  );
  const { marks } = info;
  const builtInChoroplethUnavailable =
    regions &&
    !isCustom &&
    Boolean(map) &&
    !error &&
    !info.missing &&
    !info.excessive &&
    Boolean(fields.region && fields.measure) &&
    result.rows.length > 0 &&
    info.matched === 0;
  useEffect(() => {
    if (builtInChoroplethUnavailable) onChoroplethFallback?.();
  }, [builtInChoroplethUnavailable, onChoroplethFallback]);
  useEffect(() => {
    if (
      regions &&
      !error &&
      !info.missing &&
      !info.excessive &&
      (isCustom || info.matched > 0)
    ) {
      onChoroplethAvailable?.();
    }
  }, [regions, error, info.missing, info.excessive, isCustom, info.matched, onChoroplethAvailable]);
  const currentGeo = useCallback(
    (): DashboardGeoConfig => ({
      type,
      fields: { ...fields },
      aggregation,
      palette,
      intensity,
      useIndiaAliases: india,
      ...(upload?.map || presetMap
        ? {
            sessionGeoJson: upload?.map ?? presetMap,
            sessionGeoJsonProperty: upload?.property ?? presetGeo?.sessionGeoJsonProperty,
          }
        : {}),
    }),
    [type, fields, aggregation, palette, intensity, india, upload, presetMap, presetGeo?.sessionGeoJsonProperty]
  );
  const presetKey = useMemo(
    () =>
      presetGeo && presetGeo.type === type
        ? JSON.stringify({
            type: presetGeo.type,
            fields: presetGeo.fields,
            aggregation: presetGeo.aggregation,
            palette: presetGeo.palette,
            intensity: presetGeo.intensity,
            useIndiaAliases: presetGeo.useIndiaAliases ?? false,
            sessionGeoJsonProperty: presetGeo.sessionGeoJsonProperty ?? null,
          })
        : null,
    [presetGeo, type]
  );
  useEffect(() => {
    if (!onConfigChange) return;
    const next = currentGeo();
    if (presetKey !== null && presetKey === JSON.stringify({
      type: next.type,
      fields: next.fields,
      aggregation: next.aggregation,
      palette: next.palette,
      intensity: next.intensity,
      useIndiaAliases: next.useIndiaAliases ?? false,
      sessionGeoJsonProperty: next.sessionGeoJsonProperty ?? null,
    })) {
      return;
    }
    onConfigChange(next);
  }, [currentGeo, onConfigChange, presetKey]);
  const caption = fields.measure ?? (heat ? t("geo.density") : t("chart." + type));
  const mapTitle = [
    caption,
    regions && aggregation !== "unique" && t("geo." + aggregation),
    isCustom ? "GeoJSON" : "Natural Earth",
  ]
    .filter(Boolean)
    .join(" · ");
  const empty = !marks.length || (!regions && fields.measure && marks.every((m) => m.value === 0));
  const pick = useCallback(
    (next: GeoSelection | null) => {
      setSelection(next);
      onSelection?.(next);
    },
    [onSelection]
  );
  function clear() {
    pick(null);
    setReset((v) => v + 1);
  }
  function remap() {
    setManual(new Map());
    setPage(0);
    clear();
  }
  async function read(file?: File) {
    if (!file) return;
    const token = ++serial.version;
    setError(false);
    setUpload(undefined);
    remap();
    try {
      if (file.size > maxBytes) throw Error();
      const raw = await file.text();
      if (token !== serial.version) return;
      const parsed = parseBoundaries(raw);
      const property = parsed.keys.find((k) => k.toLowerCase() === "name") ?? parsed.keys[0];
      chooseProperty(parsed, property);
    } catch {
      if (token === serial.version) setError(true);
    }
  }
  function chooseProperty(parsed: Upload["parsed"], property: string) {
    remap();
    try {
      setUpload({ parsed, property, map: parsed.select(property) });
      setError(false);
    } catch {
      setUpload({ parsed, property });
      setError(true);
    }
  }
  useLayoutEffect(() => {
    const el = container.current;
    if (!map || !el || empty || error) return;
    let handle: ReturnType<typeof acquireMap> | undefined;
    let instance: ECharts | undefined, observer: ResizeObserver | undefined;
    let alive = true;
    function dispose() {
      if (!alive) return;
      alive = false;
      observer?.disconnect();
      instance?.off("click");
      instance?.dispose();
      chart.current = null;
      handle?.release();
    }
    try {
      handle = acquireMap(source, map);
      instance = init(el, dark ? "dark" : undefined, { renderer: "canvas" });
      instance.setOption(geoOptions(handle.key, marks, config, dark, i18n.language, caption, mapTitle), true);
      chart.current = instance;
      instance.on("click", (event) => {
        const data = event.data as { index?: number } | undefined;
        const mark = data?.index == null ? undefined : marks[data.index];
        if (mark) pick({ type, name: mark.name, rowIndices: mark.rows });
        else pick(null);
      });
      observer = new ResizeObserver(() => {
        if (!alive || !el.isConnected || !el.clientWidth || !el.clientHeight || !instance) return;
        if (instance.getWidth() !== el.clientWidth || instance.getHeight() !== el.clientHeight) {
          try {
            instance.resize();
          } catch {
            dispose();
            setFailed(true);
          }
        }
      });
      observer.observe(el);
      queueMicrotask(() => {
        if (alive) {
          setReady(true);
          setFailed(false);
        }
      });
    } catch {
      dispose();
      queueMicrotask(() => setFailed(true));
    }
    return dispose;
  }, [map, source, marks, config, dark, i18n.language, caption, mapTitle, reset, empty, error, type, pick]);
  const roles: GeoRole[] = regions
    ? ["region", "measure"]
    : flow
      ? ["fromLat", "fromLon", "toLat", "toLon", "measure", "region"]
      : ["lat", "lon", "measure", "region", ...(heat ? [] : ["color" as const])];
  const issues = [...info.issues];
  const fmt = new Intl.NumberFormat(i18n.language);
  const exportRows = selection?.rowIndices ?? marks.flatMap((m) => m.rows);
  return (
    <section className="flex flex-col gap-3 text-xs min-w-0" data-map={type}>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
        {roles.map((k) => (
          <label key={k} className="flex flex-col gap-1">
            {t("geo." + k)}
            <select
              className={input}
              value={fields[k] ?? ""}
              data-field={k}
              onChange={(e) => {
                setFields({ ...fields, [k]: e.target.value || undefined });
                remap();
              }}
            >
              <option value="">{k === "measure" && heat ? t("geo.density") : "—"}</option>
              {result.columns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        ))}
        {regions && (
          <>
            <label className="flex flex-col gap-1">
              {t("geo.aggregate")}
              <select
                className={input}
                data-aggregate
                value={aggregation}
                onChange={(e) => {
                  setAggregation(e.target.value as GeoConfig["aggregation"]);
                  clear();
                }}
              >
                {(["unique", "sum", "mean"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t("geo." + k)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              {t("geo.scale")}
              <select
                className={input}
                value={palette}
                onChange={(e) => {
                  setPalette(e.target.value as GeoConfig["palette"]);
                  clear();
                }}
              >
                {["auto", "blue", "diverging"].map((k) => (
                  <option key={k} value={k}>
                    {t("geo." + k)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {heat && (
          <label>
            {t("geo.radius")}{" "}
            <input
              type="range"
              min={4}
              max={48}
              value={intensity}
              onChange={(e) => {
                setIntensity(+e.target.value);
                clear();
              }}
            />
          </label>
        )}
      </div>
      <label className="flex flex-wrap gap-2 items-center">
        {t("geo.import")}{" "}
        <input
          className="max-w-full"
          type="file"
          accept=".geojson,.json"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {upload && (
        <div className="flex gap-2 flex-wrap">
          <label>
            {t("geo.property")}{" "}
            <select
              className={input}
              data-property
              value={upload.property}
              onChange={(e) => chooseProperty(upload.parsed, e.target.value)}
            >
              {upload.parsed.keys.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          {regions && (
            <label>
              <input
                type="checkbox"
                checked={india}
                onChange={(e) => {
                  setIndia(e.target.checked);
                  remap();
                }}
              />{" "}
              {t("geo.india")}
            </label>
          )}
        </div>
      )}
      {(upload || error || presetMap) && (
        <button
          className={button}
          onClick={() => {
            serial.version++;
            setUpload(undefined);
            setError(false);
            if (presetMap) {
              const next = { ...currentGeo() };
              delete next.sessionGeoJson;
              delete next.sessionGeoJsonProperty;
              onConfigChange?.(next);
            }
            remap();
          }}
        >
          {t("geo.world")}
        </button>
      )}
      {regions && fields.measure && (
        <p>
          {fields.region} · {fields.measure} · {t("geo." + aggregation)}
        </p>
      )}
      <p>
        {isCustom
          ? "GeoJSON"
          : regions
            ? "Natural Earth · " + t("geo.coverage")
            : "Natural Earth · " + t("geo.land")}
      </p>
      {flow && <p>{t("geo.connection")}</p>}
      {heat && <p>{fields.measure ? t("geo.weighted") + " · " + fields.measure : t("geo.density")}</p>}
      {error ? (
        <p role="alert">{t("geo.invalidFile")}</p>
      ) : !map && !failed ? (
        <p role="status">{t("viz.loading")}</p>
      ) : (
        <>
          {regions && !upload && regionLevel(fields.region ?? "") !== "country" && <p>{t("geo.confirm")}</p>}
          <p data-summary aria-live="polite">
            {(["matched", "unmatched", "ambiguous", "invalid", "badValue"] as const)
              .map((k) => t("geo." + k) + " " + fmt.format(info[k]))
              .join(" · ")}
          </p>
          {info.missing && (
            <p>
              {t("viz.requires")} ·{" "}
              {(regions
                ? ["region", "measure"]
                : flow
                  ? ["fromLat", "fromLon", "toLat", "toLon"]
                  : ["lat", "lon"]
              )
                .map((role) => t("geo." + role))
                .join(", ")}
            </p>
          )}
          {issues.length > 0 && (
            <details>
              <summary className="cursor-pointer">{t("geo.correct")}</summary>
              {issues.slice(page * 20, page * 20 + 20).map(([raw, options]) => (
                <label key={raw} className="grid grid-cols-2 gap-2 my-1 break-words">
                  {raw || "—"}
                  <select
                    className={input}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        setManual(new Map(manual).set(raw, e.target.value));
                        setPage(0);
                        clear();
                      }
                    }}
                  >
                    <option value="">—</option>
                    {(options.length > 1
                      ? options
                      : (map?.features.map((f) => f.properties.name).sort() ?? [])
                    ).map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
              ))}
              <button disabled={!page} className={button} onClick={() => setPage(page - 1)}>
                ←
              </button>{" "}
              {page + 1} / {Math.ceil(issues.length / 20)}{" "}
              <button
                disabled={(page + 1) * 20 >= issues.length}
                className={button}
                onClick={() => setPage(page + 1)}
              >
                →
              </button>
            </details>
          )}
          {manual.size > 0 && (
            <button className={button} onClick={remap}>
              {t("geo.undo")}
            </button>
          )}
          {empty || failed ? (
            <p role="alert">
              {t(
                failed
                  ? "viz.failed"
                  : info.duplicate
                    ? "geo.repeat"
                    : info.excessive
                      ? "geo.limit"
                      : "answer.chartUnavailable"
              )}{" "}
              <button className="underline" onClick={fallback}>
                {t("chart.table")}
              </button>
            </p>
          ) : null}
          {!empty && (
            <div
              ref={container}
              className="w-full h-[clamp(270px,45vw,480px)]"
              data-geo-canvas
              aria-busy={!ready}
            />
          )}
          {selection && (
            <p data-selection>
              {selection.name} · {fmt.format(selection.rowIndices.length)}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <button className={button} data-reset onClick={clear}>
              {t("answer.resetView")}
            </button>
            {selection && (
              <button className={button} data-clear onClick={clear}>
                {t("geo.clear")}
              </button>
            )}
            <button
              disabled={!ready || !!empty || failed}
              className={button}
              title={t("answer.downloadPng")}
              onClick={() => {
                if (chart.current)
                  downloadChartDataUrl(
                    chart.current.getDataURL({
                      type: "png",
                      pixelRatio: 2,
                      backgroundColor: dark ? "#171729" : "#ffffff",
                    }),
                    type
                  );
              }}
            >
              PNG
            </button>
            <button
              disabled={!exportRows.length}
              className={button}
              data-geo-csv
              onClick={() =>
                downloadResultAsCsv(
                  { columns: result.columns, rows: exportRows.map((i) => result.rows[i]) },
                  type
                )
              }
            >
              {t("tool.downloadCsv")} ({fmt.format(exportRows.length)})
            </button>
            {onPin && (
              <button className={button} data-geo-pin onClick={() => onPin(currentGeo())}>
                {t("answer.pin")}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
