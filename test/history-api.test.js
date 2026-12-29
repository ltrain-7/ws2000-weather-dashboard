const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

test("public history stays local while maintenance backfill imports across an empty day", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "weather-history-api-"));
  const now = Date.now();
  const day = 86400000;
  const recent = now - day / 2;
  const older = now - 2 * day;
  let deviceCalls = 0;
  const historyCursors = [];
  const provider = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    const { pathname, searchParams } = new URL(req.url, "http://fixture");
    if (pathname === "/v1/devices") {
      deviceCalls += 1;
      res.end(JSON.stringify([{ macAddress: "fixture", info: { name: "Fixture" }, lastData: { dateutc: now, tempf: 70 } }]));
    } else if (pathname === "/v1/devices/fixture") {
      const cursor = Date.parse(searchParams.get("endDate"));
      historyCursors.push(cursor);
      const readings = [{ dateutc: recent, tempf: 65 }, { dateutc: older, tempf: 60 }];
      res.end(JSON.stringify(readings.filter(({ dateutc }) => dateutc <= cursor && dateutc > cursor - day)));
    } else {
      // With dependencies installed the realtime client also attempts a local
      // WebSocket handshake. It is unrelated to REST history quota accounting.
      res.statusCode = 404;
      res.end("{}");
    }
  });
  context.after(() => { provider.closeAllConnections(); provider.close(); });
  await listen(provider);
  const upstream = `http://127.0.0.1:${provider.address().port}`;
  const reservation = http.createServer();
  await listen(reservation);
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const child = spawn(process.execPath, ["--no-warnings", "src/server.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port),
      SQLITE_DB_PATH: path.join(directory, "weather.db"), BACKUP_DIR: path.join(directory, "backups"),
      BACKUP_INTERVAL_HOURS: "0", ADMIN_AUTH_ENABLED: "false", ADMIN_TRUST_PROXY: "false",
      HTTPS_REDIRECT_ENABLED: "false", TLS_ENABLED: "false", FORECAST_ENABLED: "false",
      PUBLIC_QUERY_RATE_LIMIT: "120", AMBIENT_APPLICATION_KEY: "fake-application-key",
      AMBIENT_API_KEY: "fake-key", AMBIENT_API_KEYS: "fake-key", AMBIENT_DEVICE_MAC: "fixture",
      AMBIENT_REST_ORIGIN: upstream, AMBIENT_REALTIME_ORIGIN: upstream },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs = "";
  child.stdout.on("data", (chunk) => { logs += chunk; });
  child.stderr.on("data", (chunk) => { logs += chunk; });
  context.after(async () => {
    if (child.exitCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      await exited;
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  await until(async () => {
    if (child.exitCode !== null) throw new Error(logs);
    try { return (await request(port, "/api/latest")).body.devices.length === 1; } catch { return false; }
  });
  assert.equal(deviceCalls, 1);
  const blocked = await Promise.all(Array.from({ length: 20 }, () => request(port, "/api/history?source=ambient&limit=1")));
  assert.ok(blocked.every((result) => result.status === 400));
  const local = await request(port, "/api/history?limit=96");
  assert.equal(local.status, 200);
  assert.equal(local.body.source, "sqlite");
  assert.equal(local.body.count, 1);
  const empty = await request(port, "/api/history?endDate=2000-01-01");
  assert.equal(empty.body.count, 0);
  assert.equal(deviceCalls, 1);
  assert.equal(historyCursors.length, 0);

  const accepted = await request(port, "/api/admin/backfill?days=2", "POST");
  assert.equal(accepted.status, 202);
  let backfill;
  await until(async () => {
    const result = await request(port, "/api/admin");
    backfill = result.body.backfill;
    return !backfill.running;
  });
  assert.equal(backfill.lastError, null);
  assert.equal(backfill.oldestReadingAt, new Date(older).toISOString());
  assert.ok(backfill.completedAt);
  const imported = await request(port, "/api/history?limit=96&source=local");
  assert.equal(imported.body.count, 3);
  assert.deepEqual(historyCursors, [now - 1, recent - 1, recent - 1 - day]);
  const start = new Date(older - 1).toISOString();
  const end = new Date(now - day).toISOString();
  const analytics = await request(port, `/api/analytics?mac=fixture&startDate=${start}&endDate=${end}`);
  assert.equal(analytics.status, 200);
  assert.equal(analytics.body.current.maximumTempf, 60);
  assert.equal(analytics.body.current.readingCount, 1);
  assert.equal(analytics.body.current.startDate, start);
  assert.equal(analytics.body.current.endDate, end);
  assert.equal((await request(port, `/api/analytics?startDate=${end}&endDate=${start}`)).status, 400);
});

function listen(server) {
  return new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
}

function request(port, url, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path: url, method }, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(body) }); } catch (error) { reject(error); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function until(predicate) {
  for (let index = 0; index < 200; index += 1) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for the fixture server.");
}
