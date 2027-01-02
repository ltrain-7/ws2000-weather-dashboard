const state = {
  config: null,
  devices: [],
  latestByMac: new Map(),
  selectedMac: localStorage.getItem("selectedMac") || "",
  chartMetric: localStorage.getItem("chartMetric") || "tempf",
  historyDate: "",
  historyRangeDays: 1,
  history: [],
  comparisonHistory: [],
  analytics: null,
  stationHealthByMac: new Map(),
  comparePrevious: localStorage.getItem("comparePrevious") === "true",
  insightTab: localStorage.getItem("insightTab") || "summary",
  historyLoading: false,
  historyError: "",
  forecast: null,
  forecastLoading: false,
  forecastRetries: 0,
  eventStreamFailures: 0,
  eventStreamDisconnectedAt: null,
  dashboardLayout: null,
  layoutEditing: false
};
const historyTime = window.WeatherHistoryTime;
const dashboardLayout = window.WeatherDashboardLayout;

let chartModel = null;
let forecastBand = null;
let historyRequestId = 0;
let alertsLoading = false;
let renderedAlerts = "";

const els = {
  stationSelect: document.getElementById("stationSelect"),
  refreshBtn: document.getElementById("refreshBtn"),
  statusPill: document.getElementById("statusPill"),
  updatedAt: document.getElementById("updatedAt"),
  setupBanner: document.getElementById("setupBanner"),
  updateBanner: document.getElementById("updateBanner"),
  reloadUpdate: document.getElementById("reloadUpdate"),
  customizeDashboard: document.getElementById("customizeDashboard"),
  layoutEditor: document.getElementById("layoutEditor"),
  finishDashboardLayout: document.getElementById("finishDashboardLayout"),
  resetDashboardLayout: document.getElementById("resetDashboardLayout"),
  hiddenModules: document.getElementById("hiddenModules"),
  layoutStatus: document.getElementById("layoutStatus"),
  dashboardModules: document.getElementById("dashboardModules"),
  healthBanner: document.getElementById("healthBanner"),
  healthTitle: document.getElementById("healthTitle"),
  healthDetail: document.getElementById("healthDetail"),
  weatherAlerts: document.getElementById("weatherAlerts"),
  weatherAlertsStatus: document.getElementById("weatherAlertsStatus"),
  weatherAlertsList: document.getElementById("weatherAlertsList"),
  temperatureValue: document.getElementById("temperatureValue"),
  feelsLikeValue: document.getElementById("feelsLikeValue"),
  humidityValue: document.getElementById("humidityValue"),
  windValue: document.getElementById("windValue"),
  gustValue: document.getElementById("gustValue"),
  pressureValue: document.getElementById("pressureValue"),
  rainValue: document.getElementById("rainValue"),
  rainDetailValue: document.getElementById("rainDetailValue"),
  indoorValue: document.getElementById("indoorValue"),
  indoorHumidityValue: document.getElementById("indoorHumidityValue"),
  solarValue: document.getElementById("solarValue"),
  uvValue: document.getElementById("uvValue"),
  dewPointValue: document.getElementById("dewPointValue"),
  batteryValue: document.getElementById("batteryValue"),
  outdoorAirQualityCard: document.getElementById("outdoorAirQualityCard"),
  outdoorPm25Value: document.getElementById("outdoorPm25Value"),
  outdoorAqiValue: document.getElementById("outdoorAqiValue"),
  outdoorPm25Average: document.getElementById("outdoorPm25Average"),
  lightningCard: document.getElementById("lightningCard"),
  lightningCount: document.getElementById("lightningCount"),
  lightningLastStrike: document.getElementById("lightningLastStrike"),
  windDirectionValue: document.getElementById("windDirectionValue"),
  compass: document.getElementById("compass"),
  compassNeedle: document.getElementById("compassNeedle"),
  moreConditions: document.getElementById("moreConditions"),
  forecastSection: document.getElementById("forecastSection"),
  forecastTitle: document.getElementById("forecastTitle"),
  forecastStatus: document.getElementById("forecastStatus"),
  forecastGrid: document.getElementById("forecastGrid"),
  chartTitle: document.getElementById("chartTitle"),
  historyOptions: document.getElementById("historyOptions"),
  historyDate: document.getElementById("historyDate"),
  historyCoverage: document.getElementById("historyCoverage"),
  comparePrevious: document.getElementById("comparePrevious"),
  historyChart: document.getElementById("historyChart"),
  chartTooltip: document.getElementById("chartTooltip"),
  chartLegend: document.getElementById("chartLegend"),
  chartMessage: document.getElementById("chartMessage"),
  chartSummary: document.getElementById("chartSummary"),
  chartDataTable: document.getElementById("chartDataTable"),
  summaryGrid: document.getElementById("summaryGrid"),
  comparisonTitle: document.getElementById("comparisonTitle"),
  comparisonGrid: document.getElementById("comparisonGrid"),
  rainfallGrid: document.getElementById("rainfallGrid")
};

const metricConfig = {
  tempf: { label: "Temperature", unit: "°F", color: "#c75545" },
  humidity: { label: "Humidity", unit: "%", color: "#0f8b8d" },
  windspeedmph: { label: "Wind speed", unit: "mph", color: "#2f6f9f" },
  dailyrainin: { label: "Daily rain", unit: "in", color: "#a86f08" },
  pm25: { label: "Outdoor PM2.5", unit: "µg/m³", color: "#2d7860" },
  lightning_day: { label: "Lightning strikes today", unit: "strikes", color: "#7652a0" }
};

// U.S. EPA AQI categories: https://www.airnow.gov/aqi/aqi-basics/
const aqiCategories = [
  { maximum: 50, pm25Start: 0, key: "good", label: "Good" },
  { maximum: 100, pm25Start: 9.1, key: "moderate", label: "Moderate" },
  { maximum: 150, pm25Start: 35.5, key: "sensitive", label: "Unhealthy for sensitive groups" },
  { maximum: 200, pm25Start: 55.5, key: "unhealthy", label: "Unhealthy" },
  { maximum: 300, pm25Start: 125.5, key: "very-unhealthy", label: "Very unhealthy" },
  { maximum: Infinity, pm25Start: 225.5, key: "hazardous", label: "Hazardous" }
];

document.addEventListener("DOMContentLoaded", init);

async function init() {
  bindEvents();
  const bandFigure = document.getElementById("forecastTemperatureBand");
  if (bandFigure) forecastBand = window.WeatherForecast.createTemperatureBand?.(bandFigure);
  initDashboardLayout();
  setMetricButtons();
  setInsightTab(state.insightTab);
  configureResponsiveDisclosures();
  els.comparePrevious.checked = state.comparePrevious;
  els.reloadUpdate.addEventListener("click", () => window.location.reload());

  try {
    state.config = await fetchJson("/api/config");
    els.historyDate.max = toDateInputValue(new Date(), state.config.stationTimezone);
    els.setupBanner.hidden = Boolean(state.config.configured);
    const latest = await fetchJson("/api/latest");
    applyState(latest);
    connectEventStream();
    loadWeatherAlerts();
    window.setInterval(refreshVisibleWeatherAlerts, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", refreshVisibleWeatherAlerts);
    await Promise.all([loadHistory(), loadForecast()]);
    registerServiceWorker();
  } catch (error) {
    setStatus("error", "Offline");
    els.healthTitle.textContent = "Weather service unavailable";
    els.healthDetail.textContent = error.message;
    renderEmpty();
  }
}

function initDashboardLayout() {
  if (!dashboardLayout || !els.dashboardModules) return;
  const modules = dashboardModuleElements();
  const moduleIds = modules.map((module) => module.dataset.dashboardModule);
  state.dashboardLayout = dashboardLayout.loadLayout(localStorage, moduleIds);

  for (const module of modules) {
    const controls = createModuleControls(module);
    const summary = module.matches("details") ? module.querySelector(":scope > summary") : null;
    if (summary) summary.after(controls);
    else module.prepend(controls);
    bindModuleDrag(module, controls.querySelector("[data-layout-drag]"));
  }

  els.customizeDashboard.addEventListener("click", () => {
    setLayoutEditing(!state.layoutEditing);
  });
  els.finishDashboardLayout.addEventListener("click", () => setLayoutEditing(false));
  els.resetDashboardLayout.addEventListener("click", () => {
    localStorage.removeItem(dashboardLayout.STORAGE_KEY);
    state.dashboardLayout = dashboardLayout.normalizeLayout(null, moduleIds);
    applyDashboardLayout();
    announceLayout("Dashboard layout reset to the default order.");
  });
  applyDashboardLayout();
}

function dashboardModuleElements() {
  return Array.from(els.dashboardModules.querySelectorAll(":scope > [data-dashboard-module]"));
}

function createModuleControls(module) {
  const title = module.dataset.moduleTitle || module.dataset.dashboardModule;
  const controls = document.createElement("div");
  controls.className = "module-layout-controls";
  controls.setAttribute("aria-label", `${title} layout controls`);
  controls.innerHTML = `
    <button class="module-drag-handle" type="button" draggable="true" data-layout-drag aria-label="Drag ${escapeHtml(title)}">⋮⋮</button>
    <strong>${escapeHtml(title)}</strong>
    <span class="module-layout-buttons">
      <button type="button" data-layout-move="-1" aria-label="Move ${escapeHtml(title)} up">↑</button>
      <button type="button" data-layout-move="1" aria-label="Move ${escapeHtml(title)} down">↓</button>
      <button type="button" data-layout-hide aria-label="Hide ${escapeHtml(title)}">Hide</button>
    </span>`;
  controls.querySelectorAll("[data-layout-move]").forEach((button) => {
    button.addEventListener("click", () => {
      state.dashboardLayout = dashboardLayout.moveModule(
        state.dashboardLayout,
        module.dataset.dashboardModule,
        Number(button.dataset.layoutMove)
      );
      applyDashboardLayout();
      announceLayout(`${title} moved ${Number(button.dataset.layoutMove) < 0 ? "up" : "down"}.`);
    });
  });
  controls.querySelector("[data-layout-hide]").addEventListener("click", () => {
    const visibleCount = state.dashboardLayout.order.length - state.dashboardLayout.hidden.length;
    if (visibleCount <= 1) {
      announceLayout("At least one dashboard module must remain visible.");
      return;
    }
    state.dashboardLayout = dashboardLayout.setModuleHidden(
      state.dashboardLayout,
      module.dataset.dashboardModule,
      true
    );
    applyDashboardLayout();
    announceLayout(`${title} hidden.`);
  });
  return controls;
}

function bindModuleDrag(module, handle) {
  handle.addEventListener("dragstart", (event) => {
    if (!state.layoutEditing) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", module.dataset.dashboardModule);
    module.classList.add("module-dragging");
  });
  handle.addEventListener("dragend", () => {
    module.classList.remove("module-dragging");
    dashboardModuleElements().forEach((item) => item.classList.remove("module-drag-target"));
  });
  module.addEventListener("dragover", (event) => {
    if (!state.layoutEditing) return;
    event.preventDefault();
    module.classList.add("module-drag-target");
  });
  module.addEventListener("dragleave", () => module.classList.remove("module-drag-target"));
  module.addEventListener("drop", (event) => {
    event.preventDefault();
    module.classList.remove("module-drag-target");
    const source = els.dashboardModules.querySelector(
      `[data-dashboard-module="${cssEscape(event.dataTransfer.getData("text/plain"))}"]`
    );
    if (!source || source === module) return;
    const belowMidpoint = event.clientY > module.getBoundingClientRect().top + module.getBoundingClientRect().height / 2;
    module[belowMidpoint ? "after" : "before"](source);
    state.dashboardLayout.order = dashboardModuleElements().map((item) => item.dataset.dashboardModule);
    persistDashboardLayout();
    updateModuleControls();
    announceLayout(`${source.dataset.moduleTitle || "Module"} moved.`);
  });
}

function applyDashboardLayout() {
  const modules = new Map(dashboardModuleElements().map((module) => [module.dataset.dashboardModule, module]));
  for (const id of state.dashboardLayout.order) {
    if (modules.has(id)) els.dashboardModules.append(modules.get(id));
  }
  const hidden = new Set(state.dashboardLayout.hidden);
  for (const [id, module] of modules) {
    module.classList.toggle("module-user-hidden", hidden.has(id));
    if (hidden.has(id)) module.setAttribute("aria-hidden", "true");
    else module.removeAttribute("aria-hidden");
  }
  persistDashboardLayout();
  renderHiddenModules();
  updateModuleControls();
}

function persistDashboardLayout() {
  try {
    dashboardLayout.saveLayout(localStorage, state.dashboardLayout);
  } catch {}
}

function renderHiddenModules() {
  els.hiddenModules.replaceChildren();
  const hidden = new Set(state.dashboardLayout.hidden);
  const modules = dashboardModuleElements().filter((module) => hidden.has(module.dataset.dashboardModule));
  if (!modules.length) {
    const empty = document.createElement("span");
    empty.className = "muted";
    empty.textContent = "None";
    els.hiddenModules.append(empty);
    return;
  }
  for (const module of modules) {
    const button = document.createElement("button");
    button.className = "layout-action";
    button.type = "button";
    button.textContent = `Add ${module.dataset.moduleTitle || module.dataset.dashboardModule}`;
    button.addEventListener("click", () => {
      state.dashboardLayout = dashboardLayout.setModuleHidden(
        state.dashboardLayout,
        module.dataset.dashboardModule,
        false
      );
      applyDashboardLayout();
      announceLayout(`${module.dataset.moduleTitle || "Module"} added.`);
    });
    els.hiddenModules.append(button);
  }
}

function updateModuleControls() {
  const visibleCount = state.dashboardLayout.order.length - state.dashboardLayout.hidden.length;
  dashboardModuleElements().forEach((module) => {
    const id = module.dataset.dashboardModule;
    const index = state.dashboardLayout.order.indexOf(id);
    const controls = module.querySelector(":scope > .module-layout-controls");
    if (!controls) return;
    controls.querySelector('[data-layout-move="-1"]').disabled = index <= 0;
    controls.querySelector('[data-layout-move="1"]').disabled = index >= state.dashboardLayout.order.length - 1;
    controls.querySelector("[data-layout-hide]").disabled = visibleCount <= 1;
  });
}

function setLayoutEditing(editing) {
  state.layoutEditing = editing;
  els.layoutEditor.hidden = !editing;
  els.customizeDashboard.setAttribute("aria-expanded", String(editing));
  els.customizeDashboard.textContent = editing ? "Editing dashboard" : "Customize dashboard";
  els.dashboardModules.classList.toggle("layout-editing", editing);
  if (editing) els.layoutEditor.querySelector("button")?.focus();
  else els.customizeDashboard.focus();
}

function announceLayout(message) {
  els.layoutStatus.textContent = "";
  window.requestAnimationFrame(() => {
    els.layoutStatus.textContent = message;
  });
}

function cssEscape(value) {
  return window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/[^a-zA-Z0-9_-]/g, "");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
  })[character]);
}

function bindEvents() {
  els.stationSelect.addEventListener("change", async () => {
    state.selectedMac = els.stationSelect.value;
    localStorage.setItem("selectedMac", state.selectedMac);
    render();
    await loadHistory();
  });

  els.refreshBtn.addEventListener("click", async () => {
    els.refreshBtn.disabled = true;
    try {
      const latest = await fetchJson("/api/refresh", { method: "POST" });
      applyState(latest);
      loadWeatherAlerts();
      await Promise.all([loadHistory(), loadForecast()]);
    } catch (error) {
      els.healthDetail.textContent = error.message;
    } finally {
      els.refreshBtn.disabled = false;
    }
  });

  const metricButtons = Array.from(document.querySelectorAll("[data-metric]"));
  metricButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.chartMetric = button.dataset.metric;
      localStorage.setItem("chartMetric", state.chartMetric);
      setMetricButtons();
      drawChart();
    });
  });
  bindTabKeyboard(metricButtons, (button) => button.click());

  const insightButtons = Array.from(document.querySelectorAll("[data-insight]"));
  insightButtons.forEach((button) => {
    button.addEventListener("click", () => setInsightTab(button.dataset.insight));
  });
  bindTabKeyboard(insightButtons, (button) => button.click());

  els.historyDate.addEventListener("change", async () => {
    state.historyDate = els.historyDate.value;
    state.historyRangeDays = state.historyDate ? 0 : 1;
    setRangeButtons();
    await loadHistory();
  });

  document.querySelectorAll("[data-range-days]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.historyRangeDays = Number(button.dataset.rangeDays) || 0;
      state.historyDate = "";
      els.historyDate.value = "";
      setRangeButtons();
      await loadHistory();
    });
  });

  els.comparePrevious.addEventListener("change", async () => {
    state.comparePrevious = els.comparePrevious.checked;
    localStorage.setItem("comparePrevious", String(state.comparePrevious));
    await loadHistory();
    if (state.comparePrevious) setInsightTab("comparison");
  });

  els.historyChart.addEventListener("pointermove", showChartTooltip);
  els.historyChart.addEventListener("pointerleave", hideChartTooltip);
  els.historyChart.addEventListener("pointercancel", hideChartTooltip);
  window.addEventListener("resize", () => {
    hideChartTooltip();
    drawChart();
  });
}

function refreshVisibleWeatherAlerts() {
  if (!document.hidden) loadWeatherAlerts();
}

async function loadWeatherAlerts() {
  if (alertsLoading || state.config?.nwsAlertsEnabled !== true) return;
  alertsLoading = true;
  try {
    renderWeatherAlerts(await fetchJson("/api/weather-alerts", { cache: "no-store" }));
  } catch {
    renderWeatherAlerts({ reason: "provider-unavailable" });
  } finally {
    alertsLoading = false;
  }
}

function renderWeatherAlerts({ reason, locationName, alerts = [] }) {
  const view = JSON.stringify([reason, locationName, alerts]);
  if (view === renderedAlerts) return;
  renderedAlerts = view;
  const unavailable = reason === "provider-unavailable";
  els.weatherAlerts.hidden = alerts.length === 0 && !unavailable;
  els.weatherAlertsStatus.textContent = unavailable
    ? "National Weather Service alerts are temporarily unavailable."
    : alerts.length ? `Alerts for ${locationName || "the forecast location"}` : "";
  els.weatherAlertsList.replaceChildren(...alerts.map((alert) => {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = alert.event;
    details.append(summary);
    for (const text of [alert.headline, alert.description, alert.instruction]) {
      if (!text) continue;
      const paragraph = document.createElement("p");
      paragraph.textContent = text;
      details.append(paragraph);
    }
    if (alert.expires) {
      const time = document.createElement("time");
      time.dateTime = alert.expires;
      time.textContent = `Expires ${new Date(alert.expires).toLocaleString()}`;
      summary.append(" · ", time);
    }
    return details;
  }));
}

async function loadForecast() {
  if (state.forecastLoading || state.config?.forecastEnabled === false) return;
  state.forecastLoading = true;
  try {
    state.forecast = await fetchJson("/api/forecast");
    renderForecast();
    if (state.forecast.enabled && !state.forecast.available && state.forecast.reason === "location-unavailable" && state.forecastRetries < 3) {
      state.forecastRetries += 1;
      window.setTimeout(loadForecast, state.forecastRetries * 5000);
    } else if (state.forecast.available) {
      state.forecastRetries = 0;
      if (forecastBand) loadTemperatureBand(state.forecast);
    }
  } catch {
    state.forecast = { enabled: true, available: false, reason: "provider-unavailable" };
    renderForecast();
  } finally {
    state.forecastLoading = false;
  }
}

async function loadTemperatureBand(forecast) {
  let band;
  try {
    band = await fetchJson("/api/forecast/temperature-band");
  } catch {
    // The daily forecast stays usable if the optional ensemble request fails.
  }
  if (forecast === state.forecast) forecastBand.render(forecast, band);
}

function renderForecast() {
  const forecast = state.forecast;
  forecastBand?.render(forecast);
  if (!forecast?.enabled) {
    els.forecastSection.hidden = true;
    return;
  }
  els.forecastSection.hidden = false;
  if (!forecast.available) {
    els.forecastTitle.textContent = "Local outlook";
    els.forecastStatus.textContent = forecast.reason === "location-unavailable"
      ? "Waiting for station location…"
      : "Forecast temporarily unavailable";
    els.forecastGrid.replaceChildren();
    return;
  }

  els.forecastTitle.textContent = forecast.locationName || "Local outlook";
  els.forecastStatus.textContent = `${forecast.stale ? "Last forecast" : "Updated"} ${formatTime(forecast.updatedAt)}`;
  const fragment = document.createDocumentFragment();
  for (const [index, day] of (forecast.days || []).entries()) {
    const view = window.WeatherForecast.cardView(day, index);
    const card = document.createElement("article");
    card.className = "forecast-card";
    card.setAttribute("aria-label", view.accessibleLabel);

    const heading = document.createElement("div");
    heading.className = "forecast-card-heading";
    const dayName = document.createElement("strong");
    dayName.textContent = view.dayLabel;
    const date = document.createElement("span");
    date.textContent = view.dateLabel;
    heading.append(dayName, date);

    const condition = document.createElement("div");
    condition.className = "forecast-condition";
    const icon = document.createElement("span");
    icon.className = "forecast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = view.icon;
    const description = document.createElement("span");
    description.textContent = view.condition;
    condition.append(icon, description);

    const temperatures = document.createElement("p");
    temperatures.className = "forecast-temperatures";
    temperatures.textContent = `${view.high} / ${view.low}`;
    const details = document.createElement("p");
    details.className = "forecast-details";
    details.textContent = `${view.rain} · ${view.gust}`;
    card.append(heading, condition, temperatures, details);
    fragment.append(card);
  }
  els.forecastGrid.replaceChildren(fragment);
}

function connectEventStream() {
  const source = new EventSource("/api/events");
  source.addEventListener("open", () => {
    state.eventStreamFailures = 0;
    state.eventStreamDisconnectedAt = null;
  });
  source.addEventListener("state", (event) => applyState(JSON.parse(event.data)));
  source.addEventListener("update", (event) => {
    const payload = JSON.parse(event.data);
    applyState(payload.state);
    if (
      !state.historyDate &&
      !state.historyRangeDays &&
      payload.data &&
      payload.data.macAddress === state.selectedMac
    ) {
      mergeHistoryPoint(payload.data);
      drawChart();
    }
  });
  source.addEventListener("error", () => {
    if (!state.config?.configured) return;
    state.eventStreamFailures += 1;
    state.eventStreamDisconnectedAt ||= Date.now();
    const extendedOutage = state.eventStreamFailures >= 5
      || Date.now() - state.eventStreamDisconnectedAt >= 30000;
    setStatus("error", extendedOutage ? "Still reconnecting" : "Reconnecting");
    if (extendedOutage) {
      els.healthDetail.textContent = "Live updates are still unavailable. Try Refresh if the connection does not recover.";
    }
  });
}

function applyState(payload) {
  if (!payload) return;

  state.devices = Array.isArray(payload.devices) ? payload.devices : [];
  state.latestByMac.clear();
  state.stationHealthByMac.clear();
  for (const item of payload.latest || []) {
    if (item && item.macAddress) {
      state.latestByMac.set(item.macAddress, item);
    }
  }
  for (const health of payload.stationHealth || []) {
    if (health?.macAddress) state.stationHealthByMac.set(health.macAddress, health);
  }

  if (!state.selectedMac) {
    state.selectedMac =
      payload.targetMac ||
      state.devices[0]?.macAddress ||
      state.latestByMac.keys().next().value ||
      "";
  }

  const realtime = payload.realtime || {};
  const rest = payload.rest || {};
  const status = realtime.status || rest.status || "idle";
  const label = statusLabel(status);
  setStatus(status, label);

  if (!payload.configured) {
    els.setupBanner.hidden = false;
  }

  renderStationOptions();
  render();
  if (state.config?.forecastEnabled && state.forecast?.reason === "location-unavailable" && !state.forecastLoading) {
    window.setTimeout(loadForecast, 0);
  }
}

async function loadHistory() {
  const requestId = ++historyRequestId;
  const { selectedMac, historyDate, historyRangeDays, comparePrevious } = state;
  state.historyError = "";
  if (!selectedMac) {
    state.history = [];
    state.comparisonHistory = [];
    state.analytics = null;
    state.historyLoading = false;
    setRangeButtons();
    drawChart();
    renderInsights();
    return;
  }

  state.historyLoading = true;
  drawChart();
  const mac = encodeURIComponent(selectedMac);
  const maxPoints = state.config?.historyMaxPoints || 480;
  let history;
  let comparisonHistory = [];
  let analytics = null;
  let historyError = "";
  try {
    const limit = historyDate || historyRangeDays ? maxPoints : state.config?.historyLimit || 96;
    const dateRange = historyDate ? historyDateRange(historyDate) : rollingDateRange(historyRangeDays);
    const dateParams = dateRange
      ? `&startDate=${encodeURIComponent(dateRange.start)}&endDate=${encodeURIComponent(dateRange.end)}&maxPoints=${maxPoints}&source=local`
      : "";
    const result = await fetchJson(
      `/api/history?mac=${mac}&limit=${limit}${dateParams}`
    );
    if (requestId !== historyRequestId) return;
    history = normalizeHistory(result.data || result.fallback?.data || []);
    if ((comparePrevious || historyDate) && dateRange) {
      const comparisonRange = previousDateRange(dateRange);
      try {
        const comparison = await fetchJson(
          `/api/history?mac=${mac}&limit=${limit}&startDate=${encodeURIComponent(comparisonRange.start)}&endDate=${encodeURIComponent(comparisonRange.end)}&maxPoints=${maxPoints}&source=local`
        );
        comparisonHistory = normalizeHistory(comparison.data || []);
      } catch {}
    }
    if (requestId !== historyRequestId) return;
    try {
      // Analytics uses an exclusive end; chart ranges include their last millisecond.
      const analyticsDates = historyDate && dateRange
        ? `&startDate=${encodeURIComponent(dateRange.start)}&endDate=${encodeURIComponent(new Date(Date.parse(dateRange.end) + 1).toISOString())}`
        : "";
      analytics = await fetchJson(
        `/api/analytics?mac=${mac}&days=${historyRangeDays || 1}${analyticsDates}`
      );
    } catch {}
  } catch {
    historyError = "Stored history could not be loaded. Showing the latest available reading.";
    history = liveOnlyHistory();
  }
  if (requestId !== historyRequestId) return;
  Object.assign(state, { history, comparisonHistory, analytics, historyError, historyLoading: false });
  setRangeButtons();
  drawChart();
  renderInsights();
}

function renderStationOptions() {
  const currentValue = els.stationSelect.value;
  const known = state.devices.length
    ? state.devices
    : state.selectedMac
      ? [{ macAddress: state.selectedMac, info: { name: state.selectedMac } }]
      : [];

  els.stationSelect.innerHTML = "";
  if (!known.length) {
    const option = document.createElement("option");
    option.textContent = "No station yet";
    option.value = "";
    els.stationSelect.append(option);
    els.stationSelect.disabled = true;
    return;
  }

  els.stationSelect.disabled = false;
  for (const device of known) {
    const option = document.createElement("option");
    option.value = device.macAddress;
    option.textContent = stationName(device);
    els.stationSelect.append(option);
  }

  if (known.some((device) => device.macAddress === state.selectedMac)) {
    els.stationSelect.value = state.selectedMac;
  } else if (known.some((device) => device.macAddress === currentValue)) {
    state.selectedMac = currentValue;
    els.stationSelect.value = currentValue;
  } else {
    state.selectedMac = known[0].macAddress;
    els.stationSelect.value = state.selectedMac;
  }
}

function render() {
  const device = selectedDevice();
  const data = selectedData();

  if (!data) {
    renderEmpty();
    return;
  }

  els.updatedAt.textContent = data.dateutc ? formatTime(data.dateutc) : "--";
  if (data.dateutc) {
    els.updatedAt.dateTime = new Date(Number(data.dateutc)).toISOString();
    els.updatedAt.setAttribute("aria-label", `Exact update time ${formatTime(data.dateutc)}`);
  }
  els.temperatureValue.textContent = formatTemp(data.tempf);
  els.feelsLikeValue.textContent = `Feels like ${formatTemp(data.feelsLike)}`;
  els.humidityValue.textContent = formatPercent(data.humidity);
  els.windValue.textContent = formatWind(data.windspeedmph);
  els.gustValue.textContent = `Gust ${formatWind(data.windgustmph)}`;
  els.pressureValue.textContent = formatPressure(data.baromrelin);
  els.rainValue.textContent = formatRain(data.dailyrainin);
  els.rainDetailValue.textContent = `Hour ${formatRain(data.hourlyrainin)}`;
  els.indoorValue.textContent = formatTemp(data.tempinf);
  els.indoorHumidityValue.textContent = `Humidity ${formatPercent(data.humidityin)}`;
  els.solarValue.textContent = formatSolar(data.solarradiation);
  els.uvValue.textContent = `UV ${formatValue(data.uv)}`;
  els.dewPointValue.textContent = formatTemp(data.dewPoint);
  els.batteryValue.textContent = formatBattery(data.battout);
  renderAccessorySensors(data);
  renderCompass(data.winddir);
  renderHealth();
}

function renderEmpty() {
  els.temperatureValue.textContent = "--";
  els.feelsLikeValue.textContent = "Feels like --";
  els.humidityValue.textContent = "--";
  els.windValue.textContent = "--";
  els.gustValue.textContent = "Gust --";
  els.pressureValue.textContent = "--";
  els.rainValue.textContent = "--";
  els.rainDetailValue.textContent = "Today";
  els.indoorValue.textContent = "--";
  els.indoorHumidityValue.textContent = "Humidity --";
  els.solarValue.textContent = "--";
  els.uvValue.textContent = "UV --";
  els.dewPointValue.textContent = "--";
  els.batteryValue.textContent = "--";
  renderAccessorySensors();
  renderCompass();
  els.updatedAt.textContent = "--";
  renderHealth();
}

function renderCompass(reading) {
  const degrees = typeof reading === "string" && reading.trim() ? Number(reading) : reading;
  const available = Number.isFinite(degrees) && degrees >= 0 && degrees <= 360;
  if (!available) {
    els.windDirectionValue.textContent = "--";
    els.compass.setAttribute("aria-label", "Wind direction unavailable");
    els.compassNeedle.hidden = true;
    return;
  }

  const direction = compassText(degrees);
  els.windDirectionValue.textContent = direction;
  els.compass.setAttribute("aria-label", `Wind direction ${direction}, ${Math.round(degrees)} degrees`);
  els.compassNeedle.style.transform = `rotate(${degrees}deg)`;
  els.compassNeedle.hidden = false;
}

function renderAccessorySensors(data = {}) {
  const { pm25, pm25_24h, aqi_pm25, lightning_day, lightning_time, lightning_distance } = data;
  const hasPm25 = hasNumericValue(pm25);
  const hasAverage = hasNumericValue(pm25_24h);
  const rawAqi = typeof aqi_pm25 === "string" && aqi_pm25.trim() ? Number(aqi_pm25) : aqi_pm25;
  const aqi = Number.isFinite(rawAqi) && rawAqi >= 0 ? Math.round(rawAqi) : null;
  const category = aqi === null ? null : aqiCategories.find(({ maximum }) => aqi <= maximum);
  els.outdoorAirQualityCard.hidden = !(hasPm25 || hasAverage || category);
  els.outdoorPm25Value.textContent = hasPm25 ? formatUnitValue(pm25, "µg/m³") : "--";
  els.outdoorAqiValue.hidden = !category;
  els.outdoorAqiValue.textContent = category ? `PM2.5 AQI ${aqi} · ${category.label}` : "";
  els.outdoorAqiValue.dataset.aqiCategory = category?.key || "";
  els.outdoorPm25Average.hidden = !hasAverage;
  els.outdoorPm25Average.textContent = hasAverage ? `24h avg ${formatUnitValue(pm25_24h, "µg/m³")}` : "";

  const hasCount = hasNumericValue(lightning_day);
  const lastStrike = Number(lightning_time) > 0 ? formatTime(lightning_time) : "--";
  const hasStrike = lastStrike !== "--";
  els.lightningCard.hidden = !(hasCount || hasStrike);
  els.lightningCount.textContent = hasCount ? `${formatValue(lightning_day)} today` : "--";
  const distance = hasNumericValue(lightning_distance) && Number(lightning_distance) >= 0
    ? ` · ${formatUnitValue(lightning_distance, "mi")}`
    : "";
  els.lightningLastStrike.hidden = !hasStrike;
  els.lightningLastStrike.textContent = hasStrike ? `Last strike ${lastStrike}${distance}` : "";
}

function drawChart() {
  hideChartTooltip();
  const canvas = els.historyChart;
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(320, Math.floor(rect.width));
  const height = Math.max(240, Math.floor(rect.height || canvas.height));
  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  chartModel = null;

  const metric = metricConfig[state.chartMetric] || metricConfig.tempf;
  const rangeTitle = state.historyDate
    ? formatSelectedDate(state.historyDate)
    : state.historyRangeDays
      ? rangeLabel(state.historyRangeDays)
      : "Latest readings";
  els.chartTitle.textContent = `${rangeTitle}${trendMethodLabel()}`;
  canvas.setAttribute("aria-label", `${metric.label} history chart: ${els.chartTitle.textContent}`);
  els.chartLegend.innerHTML = "";
  els.chartMessage.textContent = "";
  els.chartSummary.textContent = "";
  els.chartDataTable.innerHTML = "";

  const rawPoints = historyPoints(state.history, state.chartMetric);
  const points = trendPoints(rawPoints);
  const comparisonPoints = trendPointsFor(
    historyPoints(state.comparisonHistory, state.chartMetric)
  );

  const pad = { left: ["pm25", "lightning_day"].includes(state.chartMetric) ? 68 : 48, right: 18, top: 20, bottom: 34 };
  const chartWidth = width - pad.left - pad.right;
  const chartHeight = height - pad.top - pad.bottom;

  if (state.historyLoading) {
    drawChartFrame(ctx, width, height, pad);
    els.chartMessage.textContent = "Loading chart data…";
    drawEmptyChartLabel(ctx, pad.left, height / 2, "Loading chart data…");
    return;
  }

  if (points.length < 2) {
    drawChartFrame(ctx, width, height, pad);
    const message = state.historyError || (state.historyDate || state.historyRangeDays
      ? "No readings are stored for this period."
      : "Waiting for enough readings to draw a trend.");
    els.chartMessage.textContent = message;
    drawEmptyChartLabel(ctx, pad.left, height / 2, message);
    renderChartData(points, comparisonPoints, metric);
    return;
  }

  const values = [...points, ...comparisonPoints].map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const currentMin = Math.min(...points.map((point) => point.value));
  const currentMax = Math.max(...points.map((point) => point.value));
  const span = max - min || 1;
  const yMin = min - span * 0.12;
  const yMax = max + span * 0.12;
  const xMin = points[0].at;
  const xMax = points[points.length - 1].at;

  if (state.chartMetric === "pm25") drawPm25Bands(ctx, canvas, pad, chartWidth, chartHeight, yMin, yMax);
  drawChartFrame(ctx, width, height, pad);
  drawYAxis(ctx, pad, chartWidth, chartHeight, yMin, yMax, metric.unit);

  const currentProjection = projectSeries(points, pad, chartWidth, chartHeight, yMin, yMax);
  const previousProjection = comparisonPoints.length > 1
    ? projectSeries(comparisonPoints, pad, chartWidth, chartHeight, yMin, yMax)
    : [];
  drawProjectedSeries(ctx, currentProjection, metric.color, false);
  drawProjectedSeries(ctx, previousProjection, "#707c7f", true);

  const last = currentProjection[currentProjection.length - 1];
  ctx.fillStyle = metric.color;
  ctx.beginPath();
  ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#667579";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(formatTime(points[0].at), pad.left, height - 10);
  const endLabel = formatTime(points[points.length - 1].at);
  ctx.fillText(endLabel, width - pad.right - ctx.measureText(endLabel).width, height - 10);

  chartModel = {
    metric,
    bounds: { left: pad.left, right: width - pad.right, top: pad.top, bottom: height - pad.bottom },
    points: [
      ...currentProjection.map((point) => ({ ...point, series: "Current period" })),
      ...previousProjection.map((point) => ({ ...point, series: "Previous period" }))
    ]
  };
  renderChartLegend(metric, previousProjection.length > 1);
  els.chartMessage.textContent = state.historyError;
  const latest = points[points.length - 1];
  els.chartSummary.textContent = `${metric.label}: ${points.length} plotted values from ${formatTime(xMin)} to ${formatTime(xMax)}. Minimum ${formatMetricValue(metric, currentMin)}, maximum ${formatMetricValue(metric, currentMax)}, latest ${formatMetricValue(metric, latest.value)}.`;
  renderChartData(points, comparisonPoints, metric);
}

function drawPm25Bands(ctx, canvas, pad, width, height, min, max) {
  const styles = getComputedStyle(canvas);
  const scale = height / (max - min);
  for (const [index, category] of aqiCategories.entries()) {
    const low = Math.max(min, category.pm25Start);
    const high = Math.min(max, aqiCategories[index + 1]?.pm25Start ?? Infinity);
    if (high <= low) continue;
    ctx.fillStyle = styles.getPropertyValue(`--aqi-${category.key}-background`);
    ctx.fillRect(pad.left, pad.top + (max - high) * scale, width, (high - low) * scale);
  }
}

function drawEmptyChartLabel(ctx, x, y, message) {
  ctx.fillStyle = "#59696d";
  ctx.font = "14px system-ui, sans-serif";
  ctx.fillText(message, x, y);
}

function drawChartFrame(ctx, width, height, pad) {
  const chartWidth = width - pad.left - pad.right;
  const chartHeight = height - pad.top - pad.bottom;
  ctx.strokeStyle = "#d8ded9";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad.left, pad.top, chartWidth, chartHeight);
  ctx.strokeStyle = "#edf1ee";
  for (let index = 1; index < 4; index += 1) {
    const y = pad.top + (chartHeight / 4) * index;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }
}

function drawYAxis(ctx, pad, chartWidth, chartHeight, min, max, unit) {
  ctx.fillStyle = "#667579";
  ctx.font = "12px system-ui, sans-serif";
  for (let index = 0; index <= 4; index += 1) {
    const value = max - ((max - min) / 4) * index;
    const y = pad.top + (chartHeight / 4) * index + 4;
    const label = formatUnitValue(value, unit);
    ctx.fillText(label, 6, y);
  }
}

function selectedDevice() {
  return state.devices.find((device) => device.macAddress === state.selectedMac) || null;
}

function selectedData() {
  return state.latestByMac.get(state.selectedMac) || selectedDevice()?.lastData || null;
}

function mergeHistoryPoint(point) {
  state.history = normalizeHistory([...state.history, point]).slice(-288);
}

function liveOnlyHistory() {
  const latest = selectedData();
  return latest ? [latest] : [];
}

function normalizeHistory(history) {
  const deduped = new Map();
  for (const item of history || []) {
    const key = item.dateutc || item.date || JSON.stringify(item);
    deduped.set(key, item);
  }
  return Array.from(deduped.values()).sort((a, b) => {
    const left = a.dateutc || Date.parse(a.date || "");
    const right = b.dateutc || Date.parse(b.date || "");
    return left - right;
  });
}

function historyPoints(history, metric) {
  return normalizeHistory(history)
    .filter((item) => hasNumericValue(item[metric]))
    .map((item) => ({
      at: Number(item.dateutc || Date.parse(item.date || "")),
      value: Number(item[metric])
    }))
    .filter((point) => Number.isFinite(point.at));
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail || data.error || `Request failed: ${response.status}`);
  }
  return data;
}

function setMetricButtons() {
  document.querySelectorAll("[data-metric]").forEach((button) => {
    const selected = button.dataset.metric === state.chartMetric;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
}

function setRangeButtons() {
  const firstReadingAt = Date.parse(state.analytics?.coverage?.firstReadingAt || "");
  const availableDays = Number.isFinite(firstReadingAt)
    ? Math.max(1, Math.ceil((Date.now() - firstReadingAt) / 86400000))
    : 0;
  document.querySelectorAll("[data-range-days]").forEach((button) => {
    const days = Number(button.dataset.rangeDays) || 0;
    button.classList.toggle(
      "active",
      !state.historyDate && days === state.historyRangeDays
    );
    button.setAttribute("aria-pressed", String(!state.historyDate && days === state.historyRangeDays));
    const partial = days > 0 && availableDays > 0 && availableDays < days;
    button.classList.toggle("partial", partial);
    if (partial) button.title = `${availableDays} days of stored data are currently available`;
    else button.removeAttribute("title");
  });
  renderHistoryCoverage(firstReadingAt, availableDays);
}

function renderHistoryCoverage(firstReadingAt, availableDays) {
  if (!Number.isFinite(firstReadingAt)) {
    els.historyCoverage.textContent = "Stored history will appear after the first saved reading.";
    return;
  }
  const since = formatTimestampDate(firstReadingAt);
  if (state.historyRangeDays > 0 && availableDays < state.historyRangeDays) {
    els.historyCoverage.textContent = `Partial range: ${availableDays} of ${state.historyRangeDays} days available since ${since}.`;
    return;
  }
  els.historyCoverage.textContent = `Data available since ${since}. 24H is a rolling 24-hour period.`;
}

function setInsightTab(value) {
  const allowed = ["summary", "comparison", "rainfall"];
  state.insightTab = allowed.includes(value) ? value : "summary";
  localStorage.setItem("insightTab", state.insightTab);
  document.querySelectorAll("[data-insight]").forEach((button) => {
    const selected = button.dataset.insight === state.insightTab;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll("[data-insight-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.insightPanel !== state.insightTab;
  });
}

function bindTabKeyboard(buttons, activate) {
  buttons.forEach((button, index) => {
    button.addEventListener("keydown", (event) => {
      let next = null;
      if (["ArrowRight", "ArrowDown"].includes(event.key)) next = (index + 1) % buttons.length;
      if (["ArrowLeft", "ArrowUp"].includes(event.key)) next = (index - 1 + buttons.length) % buttons.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = buttons.length - 1;
      if (next === null) return;
      event.preventDefault();
      activate(buttons[next]);
      buttons[next].focus();
    });
  });
}

function configureResponsiveDisclosures() {
  const mobile = window.matchMedia("(max-width: 760px)");
  const shortDesktop = window.matchMedia("(min-width: 761px) and (max-height: 900px)");
  const apply = () => {
    const compactConditions = mobile.matches || shortDesktop.matches;
    if (!compactConditions) {
      els.moreConditions.open = true;
    } else if (mobile.matches) {
      els.moreConditions.open = localStorage.getItem("moreConditionsOpen") === "true";
    } else {
      els.moreConditions.open = localStorage.getItem("shortDesktopConditionsOpen") === "true";
    }
    els.historyOptions.open = mobile.matches
      ? localStorage.getItem("historyOptionsOpen") === "true"
      : true;
  };
  els.moreConditions.addEventListener("toggle", () => {
    if (mobile.matches) {
      localStorage.setItem("moreConditionsOpen", String(els.moreConditions.open));
    } else if (shortDesktop.matches) {
      localStorage.setItem("shortDesktopConditionsOpen", String(els.moreConditions.open));
    }
  });
  els.historyOptions.addEventListener("toggle", () => {
    if (mobile.matches) localStorage.setItem("historyOptionsOpen", String(els.historyOptions.open));
  });
  mobile.addEventListener("change", apply);
  shortDesktop.addEventListener("change", apply);
  apply();
}

function trendPoints(points) {
  return trendPointsFor(points);
}

function trendPointsFor(points) {
  if (state.historyRangeDays < 30 || points.length < 2) return points;
  if (state.chartMetric === "dailyrainin") return dailyCounterPeaks(points);
  if (state.chartMetric === "lightning_day") return dailyCounterPeaks(points, state.config?.stationTimezone);

  const smoothingHours = state.historyRangeDays >= 180
    ? 48
    : state.historyRangeDays >= 90
      ? 24
      : 6;
  return rollingAverage(points, smoothingHours * 60 * 60 * 1000);
}

function projectSeries(points, pad, chartWidth, chartHeight, yMin, yMax) {
  if (!points.length) return [];
  const firstAt = points[0].at;
  const timeSpan = points[points.length - 1].at - firstAt || 1;
  return points.map((point) => ({
    ...point,
    x: pad.left + ((point.at - firstAt) / timeSpan) * chartWidth,
    y: pad.top + (1 - (point.value - yMin) / (yMax - yMin)) * chartHeight
  }));
}

function drawProjectedSeries(ctx, points, color, dashed) {
  if (points.length < 2) return;
  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = dashed ? 2 : 3;
  ctx.setLineDash(dashed ? [7, 6] : []);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.setLineDash([]);
}

function renderChartLegend(metric, hasPrevious) {
  const current = `<span class="legend-item"><span class="legend-swatch" style="background:${metric.color}"></span>Current period</span>`;
  const previous = hasPrevious ? `<span class="legend-item"><span class="legend-swatch previous"></span>Previous period</span>` : "";
  els.chartLegend.innerHTML = current + previous;
  if (state.chartMetric === "pm25") {
    const reference = document.createElement("span");
    reference.className = "pm25-chart-reference";
    reference.textContent = "Shading uses EPA 24-hour PM2.5 concentration ranges for reference. The plotted readings are in µg/m³.";
    els.chartLegend.append(reference);
    els.chartLegend.insertAdjacentHTML("beforeend", aqiCategories.map(({ key, label }) =>
      `<span class="legend-item"><span class="legend-swatch" data-aqi-category="${key}"></span>${label}</span>`
    ).join(""));
  }
}

function renderChartData(points, comparisonPoints, metric) {
  const fragment = document.createDocumentFragment();
  for (const [label, series] of [["Current", points], ["Previous", comparisonPoints]]) {
    for (const point of series) {
      const row = document.createElement("tr");
      for (const text of [label, formatTime(point.at), formatMetricValue(metric, point.value)]) {
        const cell = document.createElement("td");
        cell.textContent = text;
        row.append(cell);
      }
      fragment.append(row);
    }
  }
  if (!fragment.childNodes.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.textContent = "No chart data for this period.";
    row.append(cell);
    fragment.append(row);
  }
  els.chartDataTable.replaceChildren(fragment);
}

function showChartTooltip(event) {
  if (!chartModel?.points.length) return;
  const rect = els.historyChart.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const { bounds } = chartModel;
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) {
    hideChartTooltip();
    return;
  }
  const closest = chartModel.points.reduce((best, point) => {
    const distance = Math.hypot(point.x - x, (point.y - y) * 0.7);
    return !best || distance < best.distance ? { point, distance } : best;
  }, null)?.point;
  if (!closest) return;
  els.chartTooltip.textContent = `${closest.series} · ${formatTime(closest.at)} · ${formatMetricValue(chartModel.metric, closest.value)}`;
  els.chartTooltip.style.left = `${Math.min(rect.width - 80, Math.max(80, closest.x))}px`;
  els.chartTooltip.style.top = `${Math.max(36, closest.y)}px`;
  els.chartTooltip.hidden = false;
}

function hideChartTooltip() {
  els.chartTooltip.hidden = true;
}

function renderHealth() {
  const health = state.stationHealthByMac.get(state.selectedMac);
  const device = selectedDevice();
  const data = selectedData();
  els.healthBanner.className = `station-status ${health?.status || "unknown"}`;
  els.healthTitle.textContent = device ? stationSubtitle(device) : "Weather station";
  if (!health) {
    els.healthDetail.textContent = data?.dateutc ? formatRelativeAge(data.dateutc) : "Waiting for the first reading.";
    return;
  }
  els.statusPill.className = `status-pill ${health.status}`;
  els.statusPill.textContent = health.status === "online" ? "Online" : health.status === "warning" ? "Attention" : "Offline";
  const details = [];
  if (data?.dateutc) details.push(formatRelativeAge(data.dateutc));
  else if (Number.isFinite(health.ageMinutes)) details.push(formatAgeMinutes(health.ageMinutes));
  details.push(health.batteryLow ? "Battery low" : "Battery OK");
  els.healthDetail.textContent = details.join(" · ");
}

function renderInsights() {
  const view = window.WeatherInsights.render({
    analytics: state.analytics,
    comparisonHistory: state.comparisonHistory,
    history: state.history,
    historyDate: state.historyDate,
    historyRangeDays: state.historyRangeDays,
    normalizeHistory
  }, { formatDateOnly, formatSelectedDate, formatTime, formatUnitValue, rangeLabel });
  els.summaryGrid.innerHTML = view.summaryHtml;
  els.comparisonGrid.innerHTML = view.comparisonHtml;
  els.comparisonTitle.textContent = view.comparisonTitle;
  els.rainfallGrid.innerHTML = view.rainfallHtml;
}

function rollingAverage(points, windowMs) {
  const smoothed = [];
  let startIndex = 0;
  let sum = 0;

  for (let index = 0; index < points.length; index += 1) {
    sum += points[index].value;
    while (points[index].at - points[startIndex].at > windowMs) {
      sum -= points[startIndex].value;
      startIndex += 1;
    }
    smoothed.push({
      at: points[index].at,
      value: sum / (index - startIndex + 1)
    });
  }
  return smoothed;
}

function dailyCounterPeaks(points, timezone) {
  const dateLabel = new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
  const days = new Map();
  for (const point of points) {
    const key = dateLabel.format(point.at);
    const current = days.get(key);
    if (!current || point.value >= current.value) days.set(key, point);
  }
  return Array.from(days.values()).sort((left, right) => left.at - right.at);
}

function trendMethodLabel() {
  if (state.historyRangeDays < 30) return "";
  if (state.chartMetric === "dailyrainin") return " · Daily totals";
  if (state.chartMetric === "lightning_day") return " · Daily peaks";
  if (state.historyRangeDays >= 180) return " · 48h average";
  if (state.historyRangeDays >= 90) return " · 24h average";
  return " · 6h average";
}

function setStatus(status, label) {
  els.statusPill.className = `status-pill ${status}`;
  els.statusPill.textContent = label;
}

function statusLabel(status) {
  const labels = {
    live: "Live",
    subscribed: "Subscribed",
    connected: "Connected",
    ok: "Online",
    syncing: "Syncing",
    idle: "Idle",
    "missing-config": "Setup",
    "dependency-missing": "Install",
    disconnected: "Offline",
    error: "Error"
  };
  return labels[status] || status;
}

function stationName(device) {
  return device.info?.name || "Weather station";
}

function stationSubtitle(device) {
  const pieces = [stationName(device)];
  if (device.info?.location) pieces.push(device.info.location);
  return pieces.filter(Boolean).join(" | ");
}

function formatTemp(value) {
  return hasNumericValue(value) ? `${round(value)}°F` : "--";
}

function formatPercent(value) {
  return hasNumericValue(value) ? `${round(value)}%` : "--";
}

function formatWind(value) {
  return hasNumericValue(value) ? `${round(value)} mph` : "--";
}

function formatPressure(value) {
  return hasNumericValue(value) ? `${Number(value).toFixed(2)} inHg` : "--";
}

function formatRain(value) {
  return hasNumericValue(value) ? `${Number(value).toFixed(2)} in` : "--";
}

function formatSolar(value) {
  return hasNumericValue(value) ? `${round(value)} W/m²` : "--";
}

function formatBattery(value) {
  if (value === undefined || value === null || value === "") return "--";
  return Number(value) === 1 ? "OK" : "Low";
}

function formatValue(value) {
  if (value === undefined || value === null || value === "") return "--";
  return Number.isFinite(Number(value)) ? compactNumber(value) : String(value);
}

function compassText(degrees) {
  const directions = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW"
  ];
  return directions[Math.round(degrees / 22.5) % 16];
}

function formatTime(value) {
  return historyTime.formatTimestamp(value, state.config?.stationTimezone);
}

function formatRelativeAge(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp)) return "Update time unavailable";
  return formatAgeMinutes(Math.max(0, (Date.now() - timestamp) / 60000));
}

function formatAgeMinutes(value) {
  const minutes = Math.max(0, Number(value));
  if (!Number.isFinite(minutes)) return "Update time unavailable";
  if (minutes < 1.5) return "Updated just now";
  if (minutes < 60) return `Updated ${Math.round(minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  return `Updated ${hours} hr${hours === 1 ? "" : "s"} ago`;
}

function formatUnitValue(value, unit, digits = null) {
  if (!hasNumericValue(value)) return "--";
  const numeric = Number(value);
  const rendered = digits === null ? compactNumber(numeric) : numeric.toFixed(digits);
  return ["%", "°F"].includes(unit) ? `${rendered}${unit}` : `${rendered} ${unit}`;
}

function formatMetricValue(metric, value) {
  const digits = metric.unit === "in" ? 2 : null;
  return formatUnitValue(value, metric.unit, digits);
}

function historyDateRange(value) {
  const timezone = state.config?.stationTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return historyTime.historyDateRange(value, timezone);
}

function rollingDateRange(days) {
  return historyTime.rollingDateRange(days);
}

function rangeLabel(days) {
  return historyTime.rangeLabel(days);
}

function previousDateRange(range) {
  return historyTime.previousDateRange(range);
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.register("/service-worker.js", { updateViaCache: "none" }).then((registration) => {
      registration.update().catch(() => {});
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (hadController) els.updateBanner.hidden = false;
      }, { once: true });
    }).catch(() => {});
  }
}

function toDateInputValue(date, timezone) {
  return historyTime.toDateInputValue(date, timezone);
}

function formatTimestampDate(value) {
  return historyTime.formatTimestampDate(value, state.config?.stationTimezone);
}

function formatSelectedDate(value) {
  return historyTime.formatSelectedDate(value);
}

function formatDateOnly(value) {
  return historyTime.formatDateOnly(value);
}

function round(value) {
  const number = Number(value);
  return Math.abs(number) >= 100 ? Math.round(number) : Number(number.toFixed(1));
}

function compactNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  if (Math.abs(number) >= 100) return String(Math.round(number));
  return String(Number(number.toFixed(1)));
}

function hasNumericValue(value) {
  return value !== null
    && value !== undefined
    && value !== ""
    && Number.isFinite(Number(value));
}
