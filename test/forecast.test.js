const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createForecastService, locationFromDevice } = require("../src/forecast");

const providerPayload = {
  timezone: "America/New_York",
  daily: {
    time: ["2026-09-03", "2026-09-04"],
    weather_code: [2, 61],
    temperature_2m_max: [78.4, 74],
    temperature_2m_min: [60.7, 58],
    precipitation_probability_max: [42, 60],
    precipitation_sum: [0.02, 0.3],
    wind_gusts_10m_max: [12, 18],
    sunrise: ["2026-09-03T06:27", "2026-09-04T06:28"],
    sunset: ["2026-09-03T19:27", "2026-09-04T19:25"]
  }
};

test("forecast uses private station coordinates, imperial units, and a server cache", async () => {
  const requests = [];
  const service = createForecastService({
    timezone: "America/New_York",
    fetchImpl: async (url) => {
      requests.push(url);
      return { ok: true, json: async () => providerPayload };
    }
  });

  assert.equal(service.useDevice({
    info: {
      name: "Back Yard",
      coords: { coords: { lat: 40.123, lon: -75.456 } }
    }
  }), true);

  const first = await service.getForecast();
  const second = await service.getForecast();
  assert.equal(requests.length, 1);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(first.locationName, "Back Yard");
  assert.equal(first.days[0].precipitationProbability, 42);
  assert.doesNotMatch(JSON.stringify(first), /40\.123|-75\.456|latitude|longitude/);

  const url = new URL(requests[0]);
  assert.equal(url.pathname, "/v1/forecast");
  assert.equal(url.searchParams.get("temperature_unit"), "fahrenheit");
  assert.equal(url.searchParams.get("wind_speed_unit"), "mph");
  assert.equal(url.searchParams.get("precipitation_unit"), "inch");
  assert.equal(url.searchParams.get("timezone"), "America/New_York");
  assert.equal(service.status().locationSource, "station");
});

test("the ensemble band uses the 10th and 90th percentiles for each timestamp", async () => {
  const times = [1793509200, 1793512800, 1793516400];
  const hourly = { time: times, temperature_2m: [30, null, 0] };
  for (let member = 1; member <= 15; member += 1) {
    const key = `temperature_2m_member${String(member).padStart(2, "0")}`;
    hourly[key] = [30 + member * 2, member, -16 + member];
  }
  hourly.relative_humidity_2m_member01 = [99, 99, 99];
  const requests = [];
  const service = createForecastService({
    latitude: 40.123, longitude: -75.456, timezone: "America/New_York", days: 7,
    fetchImpl: async (url) => {
      requests.push(url);
      return { ok: true, json: async () => ({ timezone: "America/New_York", hourly }) };
    }
  });

  const band = await service.getTemperatureBand();
  assert.deepEqual(band.hours, [
    { time: times[0], lowerF: 33, upperF: 57 },
    { time: times[1], lowerF: null, upperF: null },
    { time: times[2], lowerF: -13.5, upperF: -1.5 }
  ]);
  assert.equal(band.model, "NOAA GFS Ensemble");
  assert.equal(band.timezone, "America/New_York");
  assert.doesNotMatch(JSON.stringify(band), /40\.123|-75\.456|latitude|longitude/);
  assert.equal((await service.getTemperatureBand()).cached, true);
  assert.equal(requests.length, 1);
  const url = requests[0];
  assert.equal(url.origin, "https://ensemble-api.open-meteo.com");
  assert.equal(url.pathname, "/v1/ensemble");
  assert.equal(url.searchParams.get("models"), "gfs_seamless");
  assert.equal(url.searchParams.get("hourly"), "temperature_2m");
  assert.equal(url.searchParams.get("latitude"), "40.123");
  assert.equal(url.searchParams.get("longitude"), "-75.456");
  assert.equal(url.searchParams.get("temperature_unit"), "fahrenheit");
  assert.equal(url.searchParams.get("timezone"), "America/New_York");
  assert.equal(url.searchParams.get("timeformat"), "unixtime");
  assert.equal(url.searchParams.get("forecast_days"), "7");
});

test("an unavailable ensemble leaves the daily forecast and its cache intact", async () => {
  let finishEnsemble;
  let ensembleCalls = 0;
  const service = createForecastService({
    latitude: 40, longitude: -75,
    fetchImpl: async (url) => {
      if (url.pathname === "/v1/forecast") return { ok: true, json: async () => providerPayload };
      ensembleCalls += 1;
      return new Promise((resolve) => { finishEnsemble = resolve; });
    }
  });
  const pendingBand = service.getTemperatureBand();
  const concurrentBand = service.getTemperatureBand();
  const primary = await service.getForecast();
  assert.equal(primary.available, true);
  assert.equal(primary.days[0].highF, 78.4);
  finishEnsemble({ ok: false, status: 503 });
  const unavailable = { enabled: true, available: false, reason: "provider-unavailable" };
  assert.deepEqual(await pendingBand, unavailable);
  assert.deepEqual(await concurrentBand, unavailable);
  assert.deepEqual(await service.getTemperatureBand(), unavailable);
  assert.equal(ensembleCalls, 1);
  assert.deepEqual(await service.getForecast(), { ...primary, cached: true });
  assert.equal(service.status().lastError, null);
});

test("forecast stays gracefully unavailable until a valid location exists", async () => {
  let fetchCount = 0;
  const service = createForecastService({ fetchImpl: async () => { fetchCount += 1; } });
  assert.equal(locationFromDevice({ info: { coords: { coords: { lat: "", lon: "" } } } }), null);
  assert.equal(locationFromDevice({ info: { coords: { coords: { lat: 0, lon: 0 } } } }), null);
  assert.deepEqual(await service.getForecast(), {
    enabled: true,
    available: false,
    reason: "location-unavailable"
  });
  assert.equal(fetchCount, 0);
});

test("concurrent cold and expired forecast requests share a refresh and failure backoff", async () => {
  let clock = Date.parse("2026-09-03T12:00:00Z");
  let fetchCount = 0;
  let release;
  const service = createForecastService({
    latitude: 40, longitude: -75, cacheTtlMs: 15 * 60 * 1000,
    now: () => clock,
    fetchImpl: () => {
      fetchCount += 1;
      return new Promise((resolve, reject) => { release = { resolve, reject }; });
    }
  });
  const cold = Array.from({ length: 20 }, () => service.getForecast());
  assert.equal(fetchCount, 1);
  release.resolve({ ok: true, json: async () => providerPayload });
  assert.ok((await Promise.all(cold)).every((result) => result.available));
  clock += 16 * 60 * 1000;
  const expired = Array.from({ length: 20 }, () => service.getForecast());
  assert.equal(fetchCount, 2);
  release.reject(new Error("provider unavailable"));
  assert.ok((await Promise.all(expired)).every((result) => result.stale));
  assert.equal((await service.getForecast()).stale, true);
  assert.equal(fetchCount, 2);
  clock += 60_001;
  const retry = service.getForecast();
  assert.equal(fetchCount, 3);
  release.resolve({ ok: true, json: async () => providerPayload });
  assert.equal((await retry).stale, false);
});

test("a failed cold refresh releases its pending request after the retry interval", async () => {
  let clock = 1_000_000;
  let fetchCount = 0;
  const service = createForecastService({
    latitude: 40, longitude: -75, now: () => clock,
    fetchImpl: async () => { fetchCount += 1; throw new Error("provider unavailable"); }
  });
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => service.getForecast()));
  assert.ok(results.every((result) => result.status === "rejected"));
  assert.equal(fetchCount, 1);
  await assert.rejects(service.getForecast(), /temporarily delayed/);
  clock += 60_001;
  await assert.rejects(service.getForecast(), /provider unavailable/);
  assert.equal(fetchCount, 2);
});

test("an in-flight forecast cannot populate the cache after station coordinates change", async () => {
  let release;
  let fetchCount = 0;
  const service = createForecastService({
    fetchImpl: () => {
      fetchCount += 1;
      return new Promise((resolve) => { release = resolve; });
    }
  });
  service.useDevice({ info: { latitude: 40, longitude: -75, name: "Old station" } });
  const old = service.getForecast();
  service.useDevice({ info: { latitude: 41, longitude: -75, name: "New station" } });
  const overlapping = service.getForecast();
  assert.equal(fetchCount, 1);
  release({ ok: true, json: async () => providerPayload });
  assert.equal((await old).reason, "location-changed");
  assert.equal((await overlapping).available, false);
  assert.equal(service.status().lastUpdatedAt, null);
  const current = service.getForecast();
  assert.equal(fetchCount, 2);
  release({ ok: true, json: async () => providerPayload });
  assert.equal((await current).locationName, "New station");
});

test("forecast returns its last successful result when the provider is temporarily unavailable", async () => {
  let clock = Date.parse("2026-09-03T12:00:00Z");
  let shouldFail = false;
  let fetchCount = 0;
  const service = createForecastService({
    latitude: 40,
    longitude: -75,
    cacheTtlMs: 15 * 60 * 1000,
    now: () => clock,
    fetchImpl: async () => {
      fetchCount += 1;
      if (shouldFail) throw new Error("temporary outage");
      return { ok: true, json: async () => providerPayload };
    }
  });
  await service.getForecast();
  clock += 16 * 60 * 1000;
  shouldFail = true;
  const fallback = await service.getForecast();
  assert.equal(fallback.cached, true);
  assert.equal(fallback.stale, true);
  assert.equal(fallback.days.length, 2);
  assert.equal(service.status().lastError, "temporary outage");
  const repeatedFallback = await service.getForecast();
  assert.equal(repeatedFallback.stale, true);
  assert.equal(fetchCount, 2);
});

test("forecast failures are throttled before the first successful response", async () => {
  let clock = Date.parse("2026-09-03T12:00:00Z");
  let fetchCount = 0;
  const service = createForecastService({
    latitude: 40,
    longitude: -75,
    failureBackoffMs: 15000,
    now: () => clock,
    fetchImpl: async () => {
      fetchCount += 1;
      throw new Error("provider unavailable");
    }
  });
  await assert.rejects(service.getForecast(), /provider unavailable/);
  await assert.rejects(service.getForecast(), /temporarily delayed/);
  assert.equal(fetchCount, 1);
  assert.ok(service.status().retryAt);
  clock += 15001;
  await assert.rejects(service.getForecast(), /provider unavailable/);
  assert.equal(fetchCount, 2);
});

test("forecast cards convert weather codes into concise accessible labels", () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/forecast.js"), "utf8");
  const context = { window: {}, Intl };
  vm.runInNewContext(source, context);
  const card = context.window.WeatherForecast.cardView(providerPayload.daily.time.length ? {
    date: "2026-09-03",
    weatherCode: 2,
    highF: 78.4,
    lowF: 60.7,
    precipitationProbability: 42,
    maximumGustMph: 12
  } : {}, 0);
  assert.equal(card.dayLabel, "Today");
  assert.equal(card.condition, "Partly cloudy");
  assert.equal(card.high, "78°");
  assert.match(card.accessibleLabel, /High 78°, low 61°\. 42% rain\. Gust 12 mph\./);
  const missing = context.window.WeatherForecast.cardView({ date: "2026-09-04", weatherCode: null }, 1);
  assert.equal(missing.condition, "Forecast unavailable");
  assert.equal(missing.high, "--");
  assert.equal(missing.rain, "Rain --");
});
