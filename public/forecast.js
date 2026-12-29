(function exposeForecast(global) {
  "use strict";

  const WEATHER_CODES = new Map([
    [0, ["Clear", "☀️"]],
    [1, ["Mainly clear", "🌤️"]],
    [2, ["Partly cloudy", "⛅"]],
    [3, ["Overcast", "☁️"]],
    [45, ["Fog", "🌫️"]], [48, ["Freezing fog", "🌫️"]],
    [51, ["Light drizzle", "🌦️"]], [53, ["Drizzle", "🌦️"]], [55, ["Heavy drizzle", "🌧️"]],
    [56, ["Freezing drizzle", "🌧️"]], [57, ["Heavy freezing drizzle", "🌧️"]],
    [61, ["Light rain", "🌦️"]], [63, ["Rain", "🌧️"]], [65, ["Heavy rain", "🌧️"]],
    [66, ["Freezing rain", "🌧️"]], [67, ["Heavy freezing rain", "🌧️"]],
    [71, ["Light snow", "🌨️"]], [73, ["Snow", "🌨️"]], [75, ["Heavy snow", "❄️"]], [77, ["Snow grains", "❄️"]],
    [80, ["Light showers", "🌦️"]], [81, ["Showers", "🌧️"]], [82, ["Heavy showers", "🌧️"]],
    [85, ["Snow showers", "🌨️"]], [86, ["Heavy snow showers", "🌨️"]],
    [95, ["Thunderstorms", "⛈️"]], [96, ["Thunderstorms with hail", "⛈️"]], [99, ["Severe thunderstorms", "⛈️"]]
  ]);

  function cardView(day, index) {
    const weather = present(day.weatherCode) ? WEATHER_CODES.get(Number(day.weatherCode)) : null;
    const [condition, icon] = weather || ["Forecast unavailable", "—"];
    const high = temperature(day.highF);
    const low = temperature(day.lowF);
    const rain = percentage(day.precipitationProbability);
    const gust = wind(day.maximumGustMph);
    const dayLabel = index === 0 ? "Today" : weekday(day.date);
    return {
      dayLabel,
      dateLabel: monthDay(day.date),
      condition,
      icon,
      high,
      low,
      rain,
      gust,
      accessibleLabel: `${dayLabel}: ${condition}. High ${high}, low ${low}. ${rain}. ${gust}.`
    };
  }

  function weekday(value) {
    return formatDate(value, { weekday: "short" });
  }

  function monthDay(value) {
    return formatDate(value, { month: "short", day: "numeric" });
  }

  function formatDate(value, options) {
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat([], { ...options, timeZone: "UTC" }).format(date);
  }

  function temperature(value) {
    return present(value) && Number.isFinite(Number(value)) ? `${Math.round(Number(value))}°` : "--";
  }

  function percentage(value) {
    return present(value) && Number.isFinite(Number(value)) ? `${Math.round(Number(value))}% rain` : "Rain --";
  }

  function wind(value) {
    return present(value) && Number.isFinite(Number(value)) ? `Gust ${Math.round(Number(value))} mph` : "Gust --";
  }

  function present(value) {
    return value !== undefined && value !== null && value !== "";
  }

  function createTemperatureBand(figure) {
    const canvas = figure.querySelector("canvas");
    const slider = figure.querySelector("input");
    const output = figure.querySelector("output");
    let hours = [];
    let hourLabel;

    function draw() {
      if (!figure.hidden) drawTemperatureBand(canvas, hours, Number(slider.value));
    }

    function selectHour() {
      const hour = hours[Number(slider.value)];
      const range = hasRange(hour)
        ? `${temperature(hour.lowerF)}F to ${temperature(hour.upperF)}F`
        : "Range unavailable";
      output.textContent = `${hourLabel.format(hour.time * 1000)} · ${range}`;
      slider.setAttribute("aria-valuetext", output.textContent);
      draw();
    }

    slider.addEventListener("input", selectHour);
    new global.ResizeObserver(draw).observe(canvas);

    return {
      render(forecast, ensemble) {
        figure.hidden = true;
        if (!forecast?.available || !ensemble?.available) return;
        if (forecast.locationRevision !== ensemble.locationRevision) return;
        const timeZone = forecast.timezone || ensemble.timezone;
        const dayKey = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
        const forecastDays = new Set(forecast.days.map(({ date }) => date));
        hours = ensemble.hours.filter(({ time }) => forecastDays.has(dayKey.format(time * 1000)));
        if (!hours.some(hasRange)) return;

        const dateLabel = new Intl.DateTimeFormat([], { weekday: "short", month: "short", day: "numeric", timeZone });
        hourLabel = new Intl.DateTimeFormat([], { weekday: "short", hour: "numeric", timeZoneName: "short", timeZone });
        figure.querySelector("[data-band-model]").textContent = ensemble.model;
        figure.querySelector("[data-band-start]").textContent = dateLabel.format(hours[0].time * 1000);
        figure.querySelector("[data-band-end]").textContent = dateLabel.format(hours.at(-1).time * 1000);
        slider.max = hours.length - 1;
        const next = hours.findIndex((hour) => hour.time * 1000 >= Date.now() && hasRange(hour));
        slider.value = next >= 0 ? next : hours.findIndex(hasRange);
        figure.hidden = false;
        selectHour();
      }
    };
  }

  function hasRange(hour) {
    return Number.isFinite(hour.lowerF) && Number.isFinite(hour.upperF);
  }

  function drawTemperatureBand(canvas, hours, selectedIndex) {
    const { width, height } = canvas.getBoundingClientRect();
    if (width <= 48 || height <= 20) return;
    const dpr = global.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const valid = hours.filter(hasRange);
    const lower = Math.min(...valid.map(({ lowerF }) => lowerF));
    const upper = Math.max(...valid.map(({ upperF }) => upperF));
    const step = Math.max(1, Math.ceil((upper - lower) / 2));
    const bottom = Math.floor(lower);
    const top = Math.max(bottom + step * 2, Math.ceil(upper));
    const start = hours[0].time;
    const duration = Math.max(3600, hours.at(-1).time - start);
    const x = (time) => 42 + (width - 48) * (time - start) / duration;
    const y = (value) => 10 + (height - 20) * (top - value) / (top - bottom);
    const styles = global.getComputedStyle(canvas);
    ctx.font = "12px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillStyle = styles.getPropertyValue("--muted");
    ctx.strokeStyle = styles.getPropertyValue("--line");
    for (const value of [top, Math.round((top + bottom) / 2), bottom]) {
      ctx.fillText(`${value}°F`, 0, y(value));
      ctx.beginPath();
      ctx.moveTo(42, y(value));
      ctx.lineTo(width - 6, y(value));
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(15, 127, 129, 0.22)";
    ctx.strokeStyle = styles.getPropertyValue("--teal");
    let segment = [];
    for (const hour of hours) {
      if (!hasRange(hour) || (segment.length && hour.time - segment.at(-1).time > 3600)) {
        paintSegment();
        segment = [];
      }
      if (hasRange(hour)) segment.push(hour);
    }
    paintSegment();

    ctx.strokeStyle = styles.getPropertyValue("--muted");
    ctx.setLineDash([3, 3]);
    const marker = x(hours[selectedIndex].time);
    ctx.beginPath();
    ctx.moveTo(marker, 10);
    ctx.lineTo(marker, height - 10);
    ctx.stroke();

    function paintSegment() {
      if (!segment.length) return;
      const first = segment[0];
      ctx.beginPath();
      ctx.moveTo(x(first.time), y(first.upperF));
      for (const hour of segment) ctx.lineTo(x(hour.time), y(hour.upperF));
      for (const hour of segment.toReversed()) ctx.lineTo(x(hour.time), y(hour.lowerF));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  global.WeatherForecast = Object.freeze({ cardView, createTemperatureBand });
})(window);
