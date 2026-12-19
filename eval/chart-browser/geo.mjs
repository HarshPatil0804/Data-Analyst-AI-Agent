import assert from "node:assert/strict";
import fs from "node:fs";
export async function verifyGeo(page) {
  page.setDefaultTimeout(6000);
  const rows = [
    { country: "USA", sales: 12 },
    { country: "BR", sales: -3 },
    { country: "France", sales: 0 },
  ];
  const points = [
    { latitude: 10, longitude: 0, weight: 1 },
    { latitude: 25, longitude: -45, weight: 4 },
  ];
  const data = {
    choropleth: rows,
    geoBubble: points,
    geoHeatmap: points,
    geoFlow: [{ source_lat: 10, source_lon: 0, destination_lat: 25, destination_lon: -45, weight: 5 }],
  };
  const draw = async (type, records = data[type]) =>
    page.evaluate(
      async ([type, rows]) => {
        const start = performance.now(),
          old = document.querySelector("canvas");
        window.draw(type, 0, { columns: Object.keys(rows[0]), rows });
        while (performance.now() - start < 8000) {
          await new Promise(requestAnimationFrame);
          const c = document.querySelector("[data-geo-canvas] canvas");
          if (
            c &&
            old !== c &&
            c.height &&
            c.width &&
            document.querySelector("[data-geo-canvas][aria-busy=false]")
          ) {
            const pixels = new Uint32Array(
              c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer
            );
            if (new Set(pixels).size > 8) return Math.round(performance.now() - start);
          }
        }
        throw Error(type + " " + document.body.innerText.slice(0, 400));
      },
      [type, records]
    );
  const canvas = page.locator("[data-geo-canvas] canvas").first();
  const box = () => canvas.boundingBox();
  const click = async (coord, series = false) => {
    const [x, y] = await page.evaluate(
      async ([p, s]) => (await window.chart()).convertToPixel(s ? { seriesIndex: 0 } : { geoIndex: 0 }, p),
      [coord, series]
    );
    const b = await box();
    await page.mouse.click(b.x + x, b.y + y);
    await page.locator("[data-selection]").waitFor();
  };
  assert.equal(
    await page.evaluate(() =>
      performance.getEntriesByType("resource").some((e) => /geo(World|Land)/.test(e.name))
    ),
    false
  );
  console.log("first world", await draw("choropleth"));
  if (process.env.MAP_SCREENSHOTS) await page.locator("[data-map]").screenshot({ path: "tmp/d-world.png" });
  console.log(
    "matching",
    await page.evaluate(async () => {
      const { locationIndex } = await import("/src/lib/geoData.ts");
      const { analyzeGeo } = await import("/src/lib/geoAnalysis.ts");
      const map = (await import("/src/lib/geoWorld.json")).default;
      const index = locationIndex(map, "world");
      const input = {
        columns: ["country", "sales"],
        rows: Array.from({ length: 5000 }, (_, i) => ({
          country: ["USA", "UK", "BR", "France", "Congo"][i % 5],
          sales: i,
        })),
      };
      const config = {
        type: "choropleth",
        fields: { region: "country", measure: "sales" },
        aggregation: "sum",
      };
      const times = [];
      for (let i = 0; i < 21; i++) {
        const start = performance.now();
        const info = analyzeGeo(input, config, index, new Map(), true);
        if (info.ambiguous !== 1000 || info.matched !== 4000) throw Error("Counts");
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b)[10];
    })
  );
  await click([-52, -10], true);
  for (const sel of ["[data-map] button[title]", "[data-geo-csv]"]) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator(sel).click()]);
    const bytes = fs.readFileSync(await file.path());
    if (sel.includes("csv")) {
      assert.match(bytes.toString(), /BR/);
      assert.doesNotMatch(bytes.toString(), /USA/);
    } else assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  }
  await page.click("[data-clear]");
  assert.equal(await page.locator("[data-selection]").count(), 0);
  await page.evaluate(() =>
    window.draw("choropleth", 0, {
      columns: ["country", "sales"],
      rows: [
        { country: "US", sales: 2 },
        { country: "USA", sales: 4 },
        { country: "Congo", sales: 1 },
      ],
    })
  );
  await page.locator("[data-aggregate]").selectOption("mean");
  await page.locator("[data-map] summary").click();
  await page.locator("[data-map] details select").selectOption("Republic of the Congo");
  await page.getByText(/Matched 3/).waitFor();
  await canvas.waitFor();
  console.log("bubble", await draw("geoBubble"));
  await click([0, 10]);
  await page.locator("[data-field=measure]").selectOption("weight");
  await page.locator("[data-field=color]").selectOption("weight");
  const b = await box();
  // Use a projected coordinate inside the map, even with horizontal letterboxing.
  const [px, py] = await page.evaluate(async () =>
    (await window.chart()).convertToPixel({ geoIndex: 0 }, [20, 25])
  );
  await page.mouse.move(b.x + px, b.y + py);
  await page.mouse.wheel(0, -240);
  await page.waitForFunction(async () => (await window.chart()).getOption().geo[0].zoom > 1);
  const center = () =>
    page.evaluate(async () => JSON.stringify((await window.chart()).getOption().geo[0].center));
  const before = await center();
  await page.mouse.down();
  await page.mouse.move(b.x + px + 60, b.y + py + 40, { steps: 8 });
  await page.mouse.up();
  assert.notEqual(await center(), before);
  await page.click("[data-reset]");
  await page.waitForFunction(async () => (await window.chart()).getOption().geo[0].zoom === 1);
  console.log("heat", await draw("geoHeatmap"));
  if (process.env.MAP_SCREENSHOTS) await page.locator("[data-map]").screenshot({ path: "tmp/d-heat.png" });
  console.log("flow", await draw("geoFlow"));
  await click([-22.5, 17.5]);
  console.log("cached world", await draw("choropleth"));
  const upload = async (obj) =>
    page.locator("[data-map] input[type=file]").setInputFiles({
      name: "fixture.geojson",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(obj)),
    });
  await upload({
    type: "Feature",
    properties: { name: "Other", key: "USA" },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [5, 0],
          [5, 5],
          [0, 5],
          [0, 0],
        ],
      ],
    },
  });
  await page.locator("[data-property]").selectOption("key");
  await canvas.waitFor();
  assert.match(await page.locator("[data-summary]").innerText(), /Matched 1/);
  await upload({ type: "Point", coordinates: [0, 0] });
  await page.locator("[data-map] [role=alert]").waitFor();
  await page.evaluate(() =>
    window.draw("geoBubble", 0, { columns: ["lat", "lon"], rows: [{ lat: 95, lon: 0 }] })
  );
  await page.getByText(/Invalid coordinates 1/).waitFor();
  await page.locator("select").first().selectOption("hi");
  await page.click("#theme");
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 850 });
    for (const type of Object.keys(data)) await draw(type);
    if (process.env.MAP_SCREENSHOTS && width === 390)
      await page.locator("[data-map]").screenshot({ path: "tmp/d-mobile.png" });
    assert.match(await page.locator("[data-summary]").innerText(), /मिले/);
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
  }
  const cdp = await page.context().newCDPSession(page);
  async function heap() {
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Runtime.getHeapUsage")).usedSize;
  }
  const initial = await heap(),
    times = [];
  for (let i = 0; i < 20; i++) times.push(await draw(Object.keys(data)[i % 4]));
  console.log("median", times.sort((a, b) => a - b).slice(9, 11), "heap", initial, await heap());
  await page.evaluate(() => {
    for (const type of ["geoFlow", "choropleth", "geoBubble", "table"]) window.draw(type);
  });
  await page.waitForTimeout(200);
  assert.equal(await page.locator("canvas").count(), 0);
}
