const assert = require("node:assert/strict");
const test = require("node:test");
const { createNwsAlertsService } = require("../src/forecast");

test("NWS alerts use the forecast point and return current actual alerts", async () => {
  let at = Date.parse("2026-09-03T12:00:00Z");
  let calls = 0;
  const properties = {
    event: "Flood Warning",
    status: "Actual",
    messageType: "Alert",
    headline: "Flood Warning issued for Test County",
    description: "Flooding is expected.",
    instruction: "Move to higher ground.",
    ends: "2026-09-03T12:02:00Z",
    expires: "2026-09-03T13:00:00Z"
  };
  const service = createNwsAlertsService({
    latitude: 40.123456,
    longitude: -75.012345,
    locationName: "Test County",
    now: () => at,
    fetchImpl: async (url, options) => {
      calls += 1;
      assert.equal(url.origin, "https://api.weather.gov");
      assert.equal(url.pathname, "/alerts/active");
      assert.equal(url.searchParams.get("point"), "40.1235,-75.0123");
      assert.equal(options.headers.accept, "application/geo+json");
      assert.match(options.headers["user-agent"], /ws2000-weather-dashboard/);
      if (calls > 1) return new Response(null, { status: 503 });
      return Response.json({ features: [
        { properties },
        { properties: { ...properties, status: "Test" } },
        { properties: { ...properties, messageType: "Cancel" } },
        { properties: { ...properties, ends: null, expires: "2026-09-03T11:00:00Z" } },
        null
      ] });
    }
  });

  const [result, concurrent] = await Promise.all([service.getAlerts(), service.getAlerts()]);
  assert.deepEqual(result, concurrent);
  assert.equal(calls, 1);
  assert.equal(result.locationName, "Test County");
  assert.equal("latitude" in result, false);
  assert.deepEqual(result.alerts, [{
    event: properties.event,
    headline: properties.headline,
    description: properties.description,
    instruction: properties.instruction,
    expires: "2026-09-03T12:02:00.000Z"
  }]);

  at += 2 * 60 * 1000;
  assert.deepEqual((await service.getAlerts()).alerts, []);
  assert.equal(calls, 1);
  at += 3 * 60 * 1000;
  assert.deepEqual(await service.getAlerts(), { enabled: true, available: false, reason: "provider-unavailable" });
  assert.equal(calls, 2);
});

test("NWS alerts wait for a location and respect the opt-out", async () => {
  const service = createNwsAlertsService({
    fetchImpl: async (url) => {
      assert.equal(url.searchParams.get("point"), "42.0000,-71.0000");
      return Response.json({ features: [] });
    }
  });
  assert.deepEqual(await service.getAlerts(), { enabled: true, available: false, reason: "location-unavailable" });
  service.useDevice({ info: { name: "Station", latitude: 42, longitude: -71 } });
  const empty = await service.getAlerts();
  assert.equal(empty.available, true);
  assert.equal(empty.locationName, "Station");
  assert.deepEqual(empty.alerts, []);
  const disabled = createNwsAlertsService({ enabled: false, latitude: 42, longitude: -71 });
  assert.deepEqual(await disabled.getAlerts(), { enabled: false, available: false });
});
