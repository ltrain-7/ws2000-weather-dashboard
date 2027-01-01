const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const baseUrl = process.env.BROWSER_TEST_BASE_URL || "http://127.0.0.1:3100";
const chromePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const stationMac = "browser-test-station";
const stationWithoutSensors = "browser-test-station-without-sensors";
const aqiCases = [
  [50, "good", "Good"],
  ["51", "moderate", "Moderate"],
  [100, "moderate", "Moderate"],
  [101, "sensitive", "Unhealthy for sensitive groups"],
  [150, "sensitive", "Unhealthy for sensitive groups"],
  [151, "unhealthy", "Unhealthy"],
  [200, "unhealthy", "Unhealthy"],
  [201, "very-unhealthy", "Very unhealthy"],
  [300, "very-unhealthy", "Very unhealthy"],
  [301, "hazardous", "Hazardous"],
  [null],
  [-1],
  ["  "]
];
const now = Date.now();
const latest = {
  macAddress: stationMac,
  dateutc: now,
  tempf: 78,
  feelsLike: 79,
  humidity: 55,
  windspeedmph: 4,
  windgustmph: 8,
  baromrelin: 30.02,
  dailyrainin: 0.2,
  hourlyrainin: 0,
  tempinf: 72,
  humidityin: 48,
  solarradiation: 400,
  uv: 3,
  dewPoint: 61,
  battout: 1,
  winddir: 0,
  pm25: 0,
  pm25_24h: 12.2,
  aqi_pm25: 0,
  lightning_day: 0,
  lightning_time: now - 86400000,
  lightning_distance: 5
};

async function main() {
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  try {
    await testDashboardInteractions(browser);
    await testOfflineShell(browser);
    await testUpdateStatus(browser);
    console.log("Browser interaction and offline-shell checks passed.");
  } finally {
    await browser.close();
  }
}

async function testDashboardInteractions(browser) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 }
  });
  const page = await context.newPage();
  let lastHistoryRequest = null;
  let ensembleAvailable = true;
  let alertsAvailable = true;

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/config") {
      return json(route, {
        configured: true,
        historyLimit: 96,
        historyMaxPoints: 480,
        stationTimezone: "America/New_York",
        forecastEnabled: true,
        nwsAlertsEnabled: true
      });
    }
    if (url.pathname === "/api/latest") {
      return json(route, {
        configured: true,
        targetMac: stationMac,
        devices: [
          { macAddress: stationMac, info: { name: "Browser Test Station" }, lastData: latest },
          { macAddress: stationWithoutSensors, info: { name: "Station without accessory sensors" }, lastData: { dateutc: now, winddir: null, pm25_in: 42 } },
          ...aqiCases.map(([value], index) => ({
            macAddress: `aqi-test-${index}`,
            info: { name: `AQI test ${index}` },
            lastData: { dateutc: now, pm25: 12.3, aqi_pm25: value }
          }))
        ],
        latest: [latest],
        stationHealth: [{ macAddress: stationMac, status: "online", batteryLow: false }],
        realtime: { status: "live" },
        rest: { status: "ok" }
      });
    }
    if (url.pathname === "/api/weather-alerts") {
      if (!alertsAvailable) return json(route, { available: false, reason: "provider-unavailable" });
      return json(route, {
        available: true,
        locationName: "Browser Test Station",
        alerts: [{
          event: "Flood Warning",
          description: "<strong>Flooding is expected.</strong>",
          instruction: "Move to higher ground.",
          expires: new Date(now + 3600000).toISOString()
        }]
      });
    }
    if (url.pathname === "/api/forecast") {
      return json(route, {
        enabled: true,
        available: true,
        locationName: "Browser Test Station",
        timezone: "America/New_York",
        updatedAt: new Date(now).toISOString(),
        days: [
          { date: "2026-09-03", weatherCode: 2, highF: 78, lowF: 61, precipitationProbability: 42, maximumGustMph: 12 },
          { date: "2026-09-04", weatherCode: 61, highF: 74, lowF: 58, precipitationProbability: 60, maximumGustMph: 18 }
        ]
      });
    }
    if (url.pathname === "/api/forecast/temperature-band") {
      if (!ensembleAvailable) return route.abort();
      return json(route, {
        available: true,
        model: "NOAA GFS Ensemble",
        timezone: "America/New_York",
        hours: [
          { time: Date.parse("2026-09-03T03:00:00Z") / 1000, lowerF: 55, upperF: 57 },
          { time: Date.parse("2026-09-03T04:00:00Z") / 1000, lowerF: 61, upperF: 65 },
          { time: Date.parse("2026-09-03T05:00:00Z") / 1000, lowerF: 61, upperF: 65 },
          { time: Date.parse("2026-09-03T06:00:00Z") / 1000, lowerF: null, upperF: null },
          { time: Date.parse("2026-09-03T07:00:00Z") / 1000, lowerF: 58, upperF: 63 }
        ]
      });
    }
    if (url.pathname === "/api/history") {
      lastHistoryRequest = url;
      return json(route, {
        data: [
          { ...latest, dateutc: now - 2 * 60 * 60 * 1000, pm25: null, lightning_day: null },
          { ...latest, dateutc: now - 60 * 60 * 1000, tempf: 72, pm25: 15.4, lightning_day: 3 },
          { ...latest, dateutc: now, tempf: 78 }
        ]
      });
    }
    if (url.pathname === "/api/analytics") {
      return json(route, {
        timezone: "America/New_York",
        coverage: {
          readingCount: 12000,
          firstReadingAt: new Date(now - 44.5 * 86400000).toISOString(),
          latestReadingAt: new Date(now).toISOString()
        },
        current: {
          averageTempf: 75,
          minimumTempf: 61,
          maximumTempf: 88,
          minimumTempAt: new Date(now - 18 * 60 * 60 * 1000).toISOString(),
          maximumTempAt: new Date(now - 6 * 60 * 60 * 1000).toISOString(),
          averageHumidity: 55,
          maximumGustMph: 12,
          rainfallTotalIn: 0.2
        },
        previous: {
          averageTempf: 73,
          minimumTempf: 59,
          maximumTempf: 85,
          averageHumidity: 58,
          maximumGustMph: 10,
          rainfallTotalIn: 0.1
        },
        rainfall: {}
      });
    }
    if (url.pathname === "/api/events") return route.abort();
    return json(route, {});
  });

  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Browser Test Station", exact: true }).waitFor();
  const weatherAlerts = page.getByRole("region", { name: "NOAA weather alerts" });
  await weatherAlerts.getByText("Alerts for Browser Test Station").waitFor();
  await weatherAlerts.getByText(/Flood Warning/).click();
  await weatherAlerts.getByText("<strong>Flooding is expected.</strong>", { exact: true }).waitFor();
  await weatherAlerts.getByText("Move to higher ground.", { exact: true }).waitFor();
  assert.match(await page.locator("#forecastGrid").innerText(), /Today[\s\S]*Partly cloudy[\s\S]*78° \/ 61°[\s\S]*42% rain/);
  const band = page.locator("#forecastTemperatureBand");
  await band.waitFor();
  assert.match(await band.innerText(), /Middle 80% of ensemble forecasts[\s\S]*NOAA GFS Ensemble/);
  const hour = band.getByRole("slider", { name: "Forecast hour" });
  await hour.press("Home");
  assert.equal(await hour.getAttribute("max"), "3", "Only hours on local forecast dates should appear.");
  assert.match(await hour.getAttribute("aria-valuetext"), /61°F to 65°F/);
  const pixels = await band.locator("canvas").evaluate((canvas) => {
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = canvas.width / width;
    const y = Math.round((10 + (height - 20) * 3 / 8) * ratio);
    const alphaAt = (fraction) => canvas.getContext("2d").getImageData(Math.round((42 + (width - 48) * fraction) * ratio), y, 1, 1).data[3];
    return { shaded: alphaAt(1 / 6), gap: alphaAt(2 / 3) };
  });
  assert.ok(pixels.shaded > 0, "The range between consecutive valid hours should be shaded.");
  assert.equal(pixels.gap, 0, "The band should leave a gap for the missing hour.");
  await hour.press("ArrowRight");
  await hour.press("ArrowRight");
  assert.match(await hour.getAttribute("aria-valuetext"), /Range unavailable/);
  await hour.press("ArrowRight");
  assert.match(await hour.getAttribute("aria-valuetext"), /58°F to 63°F/);

  ensembleAvailable = false;
  alertsAvailable = false;
  const ensembleFailed = page.waitForEvent("requestfailed", { predicate: (request) => request.url().endsWith("/api/forecast/temperature-band") });
  await page.reload({ waitUntil: "domcontentloaded" });
  await ensembleFailed;
  await page.getByRole("heading", { name: "Browser Test Station", exact: true }).waitFor();
  assert.match(await page.locator("#forecastGrid").innerText(), /78° \/ 61°/);
  assert.equal(await band.isVisible(), false);
  await weatherAlerts.getByText("National Weather Service alerts are temporarily unavailable.").waitFor();
  assert.equal(await weatherAlerts.getByText(/Flood Warning/).count(), 0);
  await page.getByRole("button", { name: "Last 24 hours", exact: true }).click();
  await page.getByRole("heading", { name: "Last 24 hours", exact: true }).waitFor();

  await page.locator("#moreConditions > summary").click();
  const conditions = page.getByRole("region", { name: "More conditions" });
  const cardPositions = await conditions.locator(".metric-card:visible").evaluateAll(
    (cards) => cards.map((card) => card.getBoundingClientRect().top)
  );
  assert.equal(cardPositions.length, 6);
  assert.equal(new Set(cardPositions).size, 1, "Condition cards should stay in one row.");
  assert.ok(await conditions.evaluate((row) => row.scrollWidth > row.clientWidth), "The row should scroll on mobile.");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "The row should not widen the page.");
  assert.match(await page.locator("#outdoorAirQualityCard").innerText(), /PM2\.5 concentration[\s\S]*0 µg\/m³[\s\S]*PM2\.5 AQI 0 · Good[\s\S]*24h avg 12\.2 µg\/m³/);
  assert.match(await page.locator("#lightningCard").innerText(), /0 today[\s\S]*Last strike .+ · 5 mi/);
  const compass = page.locator("#compass");
  const needle = page.locator("#compassNeedle");
  const direction = page.locator("#windDirectionValue");
  assert.equal(await page.getByRole("img", { name: "Wind direction N, 0 degrees" }).count(), 1);
  assert.equal(await direction.innerText(), "N");
  assert.equal(await compass.getAttribute("aria-label"), "Wind direction N, 0 degrees");
  assert.equal(await needle.isVisible(), true);
  await page.locator("#stationSelect").selectOption(stationWithoutSensors);
  assert.equal(await direction.innerText(), "--");
  assert.equal(await compass.getAttribute("aria-label"), "Wind direction unavailable");
  assert.equal(await page.getByRole("img", { name: "Wind direction unavailable" }).count(), 1);
  assert.equal(await needle.isVisible(), false);
  assert.equal(await page.locator("#outdoorAirQualityCard").isVisible(), false);
  assert.equal(await page.locator("#lightningCard").isVisible(), false);
  await page.locator("#stationSelect").selectOption(stationMac);
  assert.equal(await needle.isVisible(), true);

  const aqiLabel = page.locator("#outdoorAqiValue");
  const badgeColors = new Set();
  for (const [index, [value, category, label]] of aqiCases.entries()) {
    await page.locator("#stationSelect").selectOption(`aqi-test-${index}`);
    assert.equal(await page.locator("#outdoorPm25Value").innerText(), "12.3 µg/m³");
    if (category) {
      assert.equal(await aqiLabel.innerText(), `PM2.5 AQI ${value} · ${label}`);
      assert.equal(await aqiLabel.getAttribute("data-aqi-category"), category);
      badgeColors.add(await aqiLabel.evaluate((badge) => getComputedStyle(badge).backgroundColor));
    } else {
      assert.equal(await aqiLabel.isVisible(), false);
    }
  }
  assert.equal(badgeColors.size, 6, "Every AQI category should have a distinct background.");
  await page.locator("#stationSelect").selectOption(stationMac);

  await page.getByRole("tab", { name: "Air quality", exact: true }).click();
  await page.getByRole("img", { name: /Outdoor PM2\.5 history chart/ }).waitFor();
  await page.getByText(/Outdoor PM2\.5: 2 plotted values.*minimum 0 µg\/m³, maximum 15\.4 µg\/m³/i).waitFor();
  await page.locator("#chartLegend").getByText(/EPA 24-hour PM2\.5/).waitFor();
  const swatches = await page.locator("#chartLegend .legend-item").evaluateAll((items) =>
    items.slice(1).map((item) => ({
      label: item.textContent.trim(),
      color: getComputedStyle(item.querySelector(".legend-swatch")).backgroundColor
    }))
  );
  assert.deepEqual(swatches, [
    { label: "Good", color: "rgb(214, 242, 217)" },
    { label: "Moderate", color: "rgb(255, 241, 173)" },
    { label: "Unhealthy for sensitive groups", color: "rgb(255, 228, 198)" },
    { label: "Unhealthy", color: "rgb(255, 221, 221)" },
    { label: "Very unhealthy", color: "rgb(237, 220, 247)" },
    { label: "Hazardous", color: "rgb(242, 212, 225)" }
  ]);
  const airQualityColors = await page.locator("#historyChart").evaluate((canvas) => {
    const height = canvas.getBoundingClientRect().height;
    const ratio = window.devicePixelRatio;
    const bottom = -15.4 * 0.12;
    const top = 15.4 - bottom;
    const colorAt = (value) => {
      const y = 20 + (height - 54) * (top - value) / (top - bottom);
      return [...canvas.getContext("2d").getImageData(Math.round(80 * ratio), Math.round(y * ratio), 1, 1).data];
    };
    return [colorAt(5), colorAt(12)];
  });
  assert.deepEqual(airQualityColors, [[214, 242, 217, 255], [255, 241, 173, 255]]);
  await page.getByRole("tab", { name: "Air quality", exact: true }).press("ArrowRight");
  await page.getByRole("tab", { name: "Lightning", selected: true }).waitFor();
  await page.getByText(/Lightning strikes today: 2 plotted values.*minimum 0 strikes, maximum 3 strikes/i).waitFor();
  await page.getByRole("button", { name: "Last 1 month", exact: true }).click();
  await page.getByRole("heading", { name: "Last 1 month · Daily peaks", exact: true }).waitFor();
  await page.getByRole("tab", { name: "Temp", exact: true }).click();
  await page.getByRole("button", { name: "Last 24 hours", exact: true }).click();

  const summary = await page.locator("#summaryGrid").innerText();
  assert.match(summary, /High temp\s*88(?:\.0)?°F/i);
  assert.match(summary, /Low temp\s*61(?:\.0)?°F/i);
  assert.match(summary, /Observed\s+[A-Z][a-z]{2}\s+\d{1,2}/);
  assert.ok(lastHistoryRequest, "The 24H control should request stored history.");
  assert.equal(
    Date.parse(lastHistoryRequest.searchParams.get("endDate")) - Date.parse(lastHistoryRequest.searchParams.get("startDate")),
    86400000
  );

  for (const [buttonName, headingName] of [
    ["Last 7 days", "Last 7 days"],
    ["Last 1 month", "Last 1 month · 6h average"],
    ["Last 3 months", "Last 3 months · 24h average"],
    ["Last 9 months", "Last 9 months · 48h average"]
  ]) {
    await page.getByRole("button", { name: buttonName, exact: true }).click();
    await page.getByRole("heading", { name: headingName, exact: true }).waitFor();
  }

  await page.getByRole("button", { name: "Last 12 months", exact: true }).click();
  await page.getByRole("heading", { name: "Last 12 months · 48h average", exact: true }).waitFor();
  assert.match(await page.locator("#historyCoverage").innerText(), /Partial range: \d+ of 365 days available/);

  await page.locator("#historyOptions > summary").click();
  await page.locator("#historyDate").fill("2026-03-08");
  await page.locator("#historyDate").press("Tab");
  await page.getByRole("heading", { name: /Mar 8, 2026/ }).waitFor();
  const selectedDuration = Date.parse(lastHistoryRequest.searchParams.get("endDate"))
    - Date.parse(lastHistoryRequest.searchParams.get("startDate")) + 1;
  assert.ok(
    Math.abs(selectedDuration - (23 * 60 * 60 * 1000)) <= 1,
    "DST transition days should use the station timezone."
  );

  const firstRow = await Promise.all(["Last 24 hours", "Last 7 days", "Last 1 month"].map(async (name) => {
    const box = await page.getByRole("button", { name, exact: true }).boundingBox();
    return box.y;
  }));
  const secondRow = await page.getByRole("button", { name: "Last 3 months", exact: true }).boundingBox();
  assert.ok(Math.max(...firstRow) - Math.min(...firstRow) < 2, "The first three mobile ranges should share a row.");
  assert.ok(secondRow.y > firstRow[0] + 20, "The remaining mobile ranges should use a second row.");

  await page.getByRole("button", { name: "Customize dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Move History chart up", exact: true }).click();
  assert.deepEqual(
    await page.locator("#dashboardModules > [data-dashboard-module]").evaluateAll((modules) => modules.map((module) => module.dataset.dashboardModule)),
    ["current", "conditions", "history", "forecast", "insights"]
  );
  await page.getByRole("button", { name: "Hide Local forecast", exact: true }).click();
  await page.getByRole("button", { name: "Add Local forecast", exact: true }).waitFor();
  assert.equal(await page.locator('[data-dashboard-module="forecast"]').isVisible(), false);
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.deepEqual(
    await page.locator("#dashboardModules > [data-dashboard-module]").evaluateAll((modules) => modules.map((module) => module.dataset.dashboardModule)),
    ["current", "conditions", "history", "forecast", "insights"]
  );
  assert.equal(await page.locator('[data-dashboard-module="forecast"]').isVisible(), false);
  await page.getByRole("button", { name: "Customize dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Add Local forecast", exact: true }).click();
  await page.getByRole("button", { name: "Reset layout", exact: true }).click();
  assert.deepEqual(
    await page.locator("#dashboardModules > [data-dashboard-module]").evaluateAll((modules) => modules.map((module) => module.dataset.dashboardModule)),
    ["current", "conditions", "forecast", "history", "insights"]
  );

  await page.setViewportSize({ width: 1280, height: 960 });
  await conditions.waitFor();
  assert.ok(await conditions.evaluate((row) => row.scrollWidth <= row.clientWidth), "All cards should fit at desktop widths.");
  await context.close();
}

async function testOfflineShell(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload({ waitUntil: "domcontentloaded" });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Last 24 hours", exact: true }).waitFor();
  await context.close();
}

function json(route, body) {
  return route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(body)
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function testUpdateStatus(browser) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let state = "available";
  let checks = 0;
  await page.route("**/api/admin/updates", async (route) => {
    checks++;
    if (state === "network-error") return route.abort();
    return json(route, { state, installedVersion: "1.9.2", latestVersion: state === "unavailable" ? null : "v1.10.0", checkedAt: new Date().toISOString() });
  });
  await page.goto(`${baseUrl}/admin.html`);
  await page.getByText("Status refreshed.", { exact: true }).waitFor();
  assert.equal(checks, 0, "Opening Administration should not contact GitHub");
  for (const [next, label] of [
    ["available", "Update available"],
    ["current", "Version matches the latest stable release"],
    ["ahead", "Installed version is newer than the latest stable release"],
    ["unknown", "Installed version cannot be compared"],
    ["unavailable", "Could not check for updates. Try again in a minute."],
    ["network-error", "Could not check for updates. Check your connection and try again."]
  ]) {
    state = next;
    await page.getByRole("button", { name: "Check for updates", exact: true }).click();
    await page.getByText(label, { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Check for updates", exact: true }).isEnabled(), true);
    const releaseUrl = await page.locator("#releaseLink").getAttribute("href");
    assert.equal(releaseUrl, `https://github.com/ltrain-7/ws2000-weather-dashboard/releases${["unavailable", "network-error"].includes(state) ? "" : "/tag/v1.10.0"}`);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await context.close();
}
