const DEFAULT_ORIGIN = "https://api.open-meteo.com";
const ENSEMBLE_ORIGIN = "https://ensemble-api.open-meteo.com";
const ENSEMBLE_MODEL = "gfs_seamless";
const MIN_ENSEMBLE_MEMBERS = 16;
const DAILY_FIELDS = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "precipitation_sum",
  "wind_gusts_10m_max",
  "sunrise",
  "sunset"
];

function createForecastService(options = {}) {
  const primary = createCachedForecast(options, options.origin || DEFAULT_ORIGIN, forecastUrl, normalizeForecast);
  const ensemble = createCachedForecast(options, options.origin || ENSEMBLE_ORIGIN, ensembleUrl, normalizeEnsemble, false);

  return {
    getForecast: primary.getForecast,
    status: primary.status,
    useDevice(device) {
      ensemble.useDevice(device);
      return primary.useDevice(device);
    },
    async getTemperatureBand() {
      try {
        return await ensemble.getForecast();
      } catch {
        return { enabled: true, available: false, reason: "provider-unavailable" };
      }
    }
  };
}

function createCachedForecast(options, origin, buildUrl, normalize, allowStale = true) {
  const enabled = options.enabled !== false;
  const timezone = options.timezone || "auto";
  const days = clamp(Number(options.days || 5), 3, 7);
  const cacheTtlMs = clamp(Number(options.cacheTtlMs || 60 * 60 * 1000), options.minimumCacheTtlMs ?? 15 * 60 * 1000, 6 * 60 * 60 * 1000);
  const failureBackoffMs = clamp(Number(options.failureBackoffMs || 60 * 1000), 15 * 1000, 15 * 60 * 1000);
  const fetchImpl = options.fetchImpl || fetch;
  const nowMs = options.now || Date.now;
  const configuredLocation = normalizeLocation({
    latitude: options.latitude,
    longitude: options.longitude,
    name: options.locationName,
    source: "environment"
  });
  let location = configuredLocation;
  let cached = null;
  let lastError = null;
  let lastFailureAt = null;
  let pending = null;
  let locationGeneration = 0;

  function useDevice(device) {
    if (!enabled || configuredLocation) return false;
    const detected = locationFromDevice(device);
    if (!detected) return false;
    const changed = !location
      || location.latitude !== detected.latitude
      || location.longitude !== detected.longitude;
    location = detected;
    if (changed) {
      locationGeneration += 1;
      cached = null;
      lastError = null;
      lastFailureAt = null;
    }
    return changed;
  }

  async function getForecast() {
    if (!enabled) return { enabled: false, available: false };
    if (!location) {
      return { enabled: true, available: false, reason: "location-unavailable" };
    }
    const now = nowMs();
    if (cached && now - Date.parse(cached.updatedAt) < cacheTtlMs) {
      return { ...cached, cached: true };
    }
    if (lastFailureAt !== null && now - lastFailureAt < failureBackoffMs) {
      if (cached && allowStale) return { ...cached, cached: true, stale: true };
      const error = new Error("Forecast provider retry is temporarily delayed.");
      error.retryAfterSeconds = Math.ceil((failureBackoffMs - (now - lastFailureAt)) / 1000);
      throw error;
    }

    if (pending) return pending;
    const requestedLocation = location;
    const generation = locationGeneration;
    pending = refresh(requestedLocation, generation, now);
    try {
      return await pending;
    } finally {
      pending = null;
    }
  }

  async function refresh(requestedLocation, generation, now) {
    try {
      const url = buildUrl(origin, requestedLocation, timezone, days);
      const response = await fetchWithTimeout(fetchImpl, url, 12000, options.headers);
      if (!response.ok) throw new Error(`${options.provider || "Open-Meteo"} returned HTTP ${response.status}`);
      const payload = await response.json();
      if (generation !== locationGeneration) {
        return { enabled: true, available: false, reason: "location-changed" };
      }
      cached = {
        ...normalize(payload, requestedLocation, days, new Date(now).toISOString()),
        locationRevision: generation
      };
      lastError = null;
      lastFailureAt = null;
      return { ...cached, cached: false };
    } catch (error) {
      if (generation !== locationGeneration) throw error;
      lastError = error && error.message ? error.message : String(error);
      lastFailureAt = now;
      if (cached && allowStale) return { ...cached, cached: true, stale: true };
      throw error;
    }
  }

  function status() {
    return {
      enabled,
      available: Boolean(location),
      locationName: location?.name || null,
      locationSource: location?.source || null,
      lastUpdatedAt: cached?.updatedAt || null,
      lastError,
      lastFailureAt: lastFailureAt === null ? null : new Date(lastFailureAt).toISOString(),
      retryAt: lastFailureAt === null ? null : new Date(lastFailureAt + failureBackoffMs).toISOString()
    };
  }

  return { getForecast, status, useDevice };
}

function forecastUrl(origin, location, timezone, days) {
  const url = locationUrl("/v1/forecast", origin, location, timezone, days);
  url.searchParams.set("daily", DAILY_FIELDS.join(","));
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("precipitation_unit", "inch");
  return url;
}

function ensembleUrl(origin, location, timezone, days) {
  const url = locationUrl("/v1/ensemble", origin, location, timezone, days);
  url.searchParams.set("models", ENSEMBLE_MODEL);
  url.searchParams.set("hourly", "temperature_2m");
  url.searchParams.set("timeformat", "unixtime");
  return url;
}

function locationUrl(pathname, origin, location, timezone, days) {
  const url = new URL(pathname, origin);
  url.searchParams.set("latitude", String(location.latitude));
  url.searchParams.set("longitude", String(location.longitude));
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("timezone", timezone);
  url.searchParams.set("forecast_days", String(days));
  return url;
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      headers: { accept: "application/json", "user-agent": "ws2000-weather-dashboard", ...headers },
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function createNwsAlertsService(options = {}) {
  const provider = createCachedForecast({
    ...options,
    provider: "National Weather Service",
    minimumCacheTtlMs: 5 * 60 * 1000,
    cacheTtlMs: 5 * 60 * 1000,
    headers: { accept: "application/geo+json", "user-agent": "ws2000-weather-dashboard (https://github.com/ltrain-7/ws2000-weather-dashboard)" }
  }, options.origin || "https://api.weather.gov", nwsAlertsUrl, normalizeNwsAlerts, false);
  const now = options.now || Date.now;

  return {
    useDevice: provider.useDevice,
    async getAlerts() {
      try {
        const result = await provider.getForecast();
        if (!result.available) return result;
        const at = now();
        return { ...result, alerts: result.alerts.filter(({ expires }) => !expires || Date.parse(expires) > at) };
      } catch {
        return { enabled: true, available: false, reason: "provider-unavailable" };
      }
    }
  };
}

function nwsAlertsUrl(origin, location) {
  const url = new URL("/alerts/active", origin);
  url.searchParams.set("point", `${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`);
  return url;
}

function normalizeNwsAlerts(payload, location, _days, updatedAt) {
  if (!Array.isArray(payload?.features)) throw new Error("NWS returned no alert collection");
  const alerts = payload.features.flatMap((feature) => {
    const properties = feature?.properties;
    const event = clean(properties?.event);
    if (!event || properties.status !== "Actual" || properties.messageType === "Cancel") return [];
    const expires = [properties.ends, properties.expires]
      .map(Date.parse).filter(Number.isFinite).sort((a, b) => a - b)[0];
    return [{
      event,
      headline: clean(properties.headline),
      description: clean(properties.description),
      instruction: clean(properties.instruction),
      expires: expires === undefined ? null : new Date(expires).toISOString()
    }];
  });
  return { enabled: true, available: true, locationName: location.name, updatedAt, alerts };
}

function normalizeForecast(payload, location, maximumDays, updatedAt) {
  const daily = payload?.daily || {};
  if (!Array.isArray(daily.time) || daily.time.length === 0) {
    throw new Error("Open-Meteo returned no daily forecast data");
  }
  const days = daily.time.slice(0, maximumDays).map((date, index) => ({
    date: String(date),
    weatherCode: numberOrNull(daily.weather_code?.[index]),
    highF: numberOrNull(daily.temperature_2m_max?.[index]),
    lowF: numberOrNull(daily.temperature_2m_min?.[index]),
    precipitationProbability: numberOrNull(daily.precipitation_probability_max?.[index]),
    precipitationIn: numberOrNull(daily.precipitation_sum?.[index]),
    maximumGustMph: numberOrNull(daily.wind_gusts_10m_max?.[index]),
    sunrise: stringOrNull(daily.sunrise?.[index]),
    sunset: stringOrNull(daily.sunset?.[index])
  }));
  return {
    enabled: true,
    available: true,
    provider: "Open-Meteo",
    providerUrl: "https://open-meteo.com/",
    locationName: location.name,
    timezone: payload.timezone || null,
    updatedAt,
    stale: false,
    days
  };
}

function normalizeEnsemble(payload, _location, maximumDays, updatedAt) {
  const hourly = payload?.hourly;
  if (!Array.isArray(hourly?.time)) throw new Error("Open-Meteo returned no hourly ensemble data");
  // Open-Meteo sends the control as the unsuffixed series and perturbed members separately.
  const members = Object.entries(hourly)
    .filter(([key, values]) => /^temperature_2m(?:_member\d+)?$/.test(key) && Array.isArray(values))
    .map(([, values]) => values);
  const hours = hourly.time.slice(0, maximumDays * 24 + 1).flatMap((time, index) => {
    if (!Number.isSafeInteger(time)) return [];
    const temperatures = members.map((member) => member[index]).filter(Number.isFinite).sort((a, b) => a - b);
    if (temperatures.length < MIN_ENSEMBLE_MEMBERS) return [{ time, lowerF: null, upperF: null }];
    return [{ time, lowerF: percentile(temperatures, 0.1), upperF: percentile(temperatures, 0.9) }];
  });
  if (!hours.some(({ lowerF }) => lowerF !== null)) throw new Error("Open-Meteo returned too few ensemble members");
  return {
    enabled: true,
    available: true,
    model: "NOAA GFS Ensemble",
    timezone: payload.timezone || "UTC",
    updatedAt,
    hours
  };
}

function percentile(sorted, fraction) {
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  return sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower);
}

function locationFromDevice(device) {
  const info = device?.info || {};
  const coordinatePairs = [
    [info.coords?.coords?.lat, info.coords?.coords?.lon],
    [info.coords?.lat, info.coords?.lon],
    [info.latitude, info.longitude],
    [info.coords?.geo?.coordinates?.[1], info.coords?.geo?.coordinates?.[0]],
    [info.geo?.coordinates?.[1], info.geo?.coordinates?.[0]]
  ];
  for (const [latitude, longitude] of coordinatePairs) {
    const normalized = normalizeLocation({
      latitude,
      longitude,
      name: info.location || info.name || "Local forecast",
      source: "station"
    });
    if (normalized) return normalized;
  }
  return null;
}

function normalizeLocation(value) {
  if (value.latitude === undefined || value.latitude === null || value.latitude === "") return null;
  if (value.longitude === undefined || value.longitude === null || value.longitude === "") return null;
  const latitude = Number(value.latitude);
  const longitude = Number(value.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null;
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  if (latitude === 0 && longitude === 0) return null;
  return {
    latitude,
    longitude,
    name: clean(value.name) || "Local forecast",
    source: value.source || "unknown"
  };
}

function numberOrNull(value) {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function stringOrNull(value) {
  return typeof value === "string" && value ? value : null;
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

module.exports = { createForecastService, createNwsAlertsService, forecastUrl, locationFromDevice, normalizeForecast };
