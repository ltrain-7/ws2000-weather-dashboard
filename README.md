# Portable WS-2000 Weather Dashboard

A private, self-hosted dashboard for Ambient Weather WS-2000 stations. It keeps API keys on the server, receives live observations, stores history in SQLite, and provides a local forecast plus daily and 7/30/90/180-day trend charts.

It also provides station-health warnings, previous-period comparisons, calendar rainfall totals, verified automatic backups, an installable mobile experience, and optional built-in authentication for its private administration page. The responsive dashboard prioritizes current conditions, progressively reveals secondary readings and history options, provides keyboard-accessible insight tabs, includes chart tooltips plus an accessible data table, and records when period high and low temperatures occurred.

The package runs on Raspberry Pi, small Linux systems, mini PCs, Windows PCs with Docker Desktop, and NAS devices using Docker Compose. It contains no API keys, station identifiers, or weather history.

Licensed under the [MIT License](LICENSE). Security reports should follow [SECURITY.md](SECURITY.md), and proposed changes should follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Supported hardware

- Raspberry Pi Zero 2 W running a 64-bit OS: use `pi-zero-2`
- Raspberry Pi 3/4 with at least 1 GB RAM: use `pi-standard`
- Raspberry Pi 4/5 with at least 2 GB RAM, mini PC, or NAS: use `pi-performance`
- x86-64 or ARM64 Linux with Docker Compose

The original Raspberry Pi Zero/Zero W uses ARMv6 and is not recommended. Raspberry Pi OS Lite 64-bit is the best low-resource choice.

### Optional WS-2000 sensors

Pair the Ambient Weather lightning detector and outdoor PM2.5 monitor with your console. Once their readings appear on AmbientWeather.net, open **More conditions** for the latest outdoor PM2.5, 24-hour average, PM2.5 AQI, today's lightning strike count, and last strike time and distance, as reported by your station. Use the **Air quality** and **Lightning** history tabs to view saved readings. On 30-day and longer ranges, the lightning chart shows the highest recorded count for each station day.

The Air quality history chart shades PM2.5 concentrations using the [EPA’s 24-hour PM2.5 breakpoints](https://aqs.epa.gov/aqsweb/documents/codetables/aqi_breakpoints.html). The chart shows station concentration in µg/m³, and the AQI is displayed separately in More conditions.

## Windows

Use Docker Desktop with its WSL 2 backend and Linux containers. See the [Windows guide](docs/WINDOWS.md) for PowerShell setup, guarded updates, backups, and Task Scheduler instructions.

## Quick start

1. Install Docker Engine and the Docker Compose plugin.
2. Extract this package and enter its directory.
3. Select a hardware profile:

   ```sh
   ./scripts/setup.sh pi-standard
   ```

4. Edit `.env` and replace the two placeholder values:

   ```text
   AMBIENT_APPLICATION_KEY=...
   AMBIENT_API_KEY=...
   ```

   Create the keys at <https://ambientweather.net/account>.

5. Start the dashboard using the published multi-architecture image:

   ```sh
   docker compose up -d
   ```

6. Open `http://127.0.0.1:3000` on the Docker host. For access from another device, configure HTTPS and administrator authentication first, then explicitly set `DASHBOARD_PORT=0.0.0.0:3000` (or a specific LAN address and port) in `.env`.

The local forecast is enabled automatically and normally uses the station location supplied privately by Ambient Weather. The server sends those coordinates to Open-Meteo to request the forecast, but never exposes them to the browser. If your station metadata has no location, set `FORECAST_LATITUDE` and `FORECAST_LONGITUDE` in `.env`.

The dashboard also shows active [National Weather Service alerts](https://www.weather.gov/) for the forecast location in areas the NWS covers. The server sends the same coordinates to the NWS and checks for new alerts every five minutes while the dashboard is visible. Set `NWS_ALERTS_ENABLED=false` to turn off alerts.

Below the daily forecast cards, the shaded temperature band shows the 10th to 90th percentiles of hourly NOAA GFS ensemble temperatures from Open-Meteo. Use the hour slider to read the bounds in the forecast’s local timezone. Hours with fewer than 16 available members show a gap. The daily forecast still works when ensemble data is unavailable.

### Customizing the dashboard

Choose **Customize dashboard** to reorder, hide, or restore the current-conditions, secondary-conditions, forecast, history, and insights modules. Modules can be dragged with a pointer or moved with the accessible arrow buttons. The layout is stored in that browser, new modules are added automatically when the application registers them, and **Reset layout** restores the shipped order without affecting weather data or server settings.

Open `/admin.html` to view application, deployment, connection, station, storage, backup, and backfill status. A deployment performed by the guarded updater records the exact image digest, revision, and successful update time. The page never returns Ambient API key values.

For HTTPS on Synology DSM or Raspberry Pi/Linux, see [HTTPS and TLS setup](docs/HTTPS.md).
To protect the administration page and every maintenance API with a secure login, see [Administrator authentication](docs/AUTHENTICATION.md).

Check service health with:

```sh
docker compose ps
curl http://127.0.0.1:3000/api/health
```

## Synology DSM 7.2–7.4 installation

These steps are validated for DSM 7.2–7.4 with **Container Manager** installed from Package Center.

> **DSM 8 compatibility:** DSM 8 was not available in Synology's official downloads when this guide was last reviewed, so it has not been validated. The dashboard should remain compatible if DSM 8 retains Container Manager, Compose projects, bind-mounted folders, and scheduled tasks. Check the [DSM release notes](https://www.synology.com/en-us/releaseNote/DSM) and this repository's issues before upgrading, then confirm the Docker path and UI labels because Synology may change them.

1. In **File Station**, create `/volume1/docker/ws2000-dashboard`.
2. Download this repository's source archive from GitHub and extract its contents into that folder. `docker-compose.yml`, `.env.example`, `scripts/`, `public/`, and `src/` should be directly inside `ws2000-dashboard`, not inside an extra nested folder.
3. Copy `.env.example` to `.env`. In File Station, make sure `.env` is not shared publicly. Edit it and set at least:

   ```text
   AMBIENT_APPLICATION_KEY=your-application-key
   AMBIENT_API_KEY=your-api-key
   TZ=America/New_York
   ```

   Create the Ambient keys at <https://ambientweather.net/account>. Do not put real keys in GitHub or screenshots.

4. Create the persistent folders `data`, `backups`, `certs`, and `secrets` inside `/volume1/docker/ws2000-dashboard`. If created over SSH as root, run `chown -R 1000:1000 data backups secrets` from the project folder so the container can write data and read an optional administrator hash file. Keep `secrets` private with `chmod 700 secrets`.
5. In **Container Manager → Project → Create**, choose:

   - Project name: `ws2000-dashboard`
   - Path: `/volume1/docker/ws2000-dashboard`
   - Source: use the existing `docker-compose.yml`

6. Build/start the project. The public multi-architecture image works on supported Intel/AMD and ARM Synology models. No GitHub login is required.
7. Open `http://SYNOLOGY-IP:3000` on the local network. Container Manager should report the container as healthy after roughly 20–60 seconds.

### DSM SSH alternative

If SSH is enabled, run these commands as an administrator with root privileges. DSM may not include `/usr/local/bin` in non-interactive command paths, so the absolute Docker path is intentional:

```sh
cd /volume1/docker/ws2000-dashboard
cp .env.example .env
mkdir -p data backups certs secrets
chown -R 1000:1000 data backups secrets
chmod 700 secrets
chmod 600 .env
# Edit .env and add the two Ambient keys before continuing.
/usr/local/bin/docker compose up -d
/usr/local/bin/docker compose ps
wget -qO- http://127.0.0.1:3000/api/health
```

If SQLite reports a permissions error:

```sh
chown -R 1000:1000 /volume1/docker/ws2000-dashboard/data
chmod 750 /volume1/docker/ws2000-dashboard/data
/usr/local/bin/docker compose restart
```

### Private, trusted HTTPS on DSM

A DSM installation can use a browser-trusted certificate while remaining completely private. The recommended design is:

- private LAN DNS maps names such as `nas.example.com` and `weather.example.com` to the NAS address;
- Let's Encrypt validates domain ownership with DNS-01 TXT records, so no public A/AAAA record or router port forwarding is required;
- one SAN certificate covers both the DSM and weather hostnames;
- DSM terminates HTTPS and proxies the weather hostname to `http://127.0.0.1:3000`;
- the dashboard binds only to loopback, trusts only DSM's HTTPS proxy indication, and protects administration with its built-in login; and
- a root-only DNS API token plus the DSM deployment hook renews and imports the certificate automatically.

The DNS TXT challenge and certificate hostnames are public, but the NAS and application do not become publicly reachable. See [Private DSM HTTPS with DNS-01](docs/HTTPS.md#private-dsm-https-with-dns-01) for the complete GoDaddy-compatible procedure, SAN setup, renewal, certificate assignment, verification, and troubleshooting.

For the initial HTTP-only setup, allow TCP port `3000` in **Control Panel → Security → Firewall** only for trusted local-network ranges. After configuring DSM HTTPS and authentication, bind the port to `127.0.0.1:3000` and remove the LAN firewall allowance. Never expose the dashboard directly to the internet.

To backfill the preceding 90 days after the station connects:

```sh
/usr/local/bin/docker exec ws2000-dashboard npm run backfill -- 90
```

## Hardware profiles

| Profile | Typical device | Memory cap | History | Chart points | REST fallback |
| --- | --- | ---: | ---: | ---: | ---: |
| `pi-zero-2` | Pi Zero 2 W, 512 MB | 160 MB | 90 days | 240 | 5 minutes |
| `pi-standard` | Pi 3/4, 1 GB+ | 256 MB | 365 days | 480 | 2 minutes |
| `pi-performance` | Pi 4/5, mini PC, NAS | 384 MB | 730 days | 720 | 1 minute |

The realtime feed remains enabled for every profile. The polling interval controls only the REST fallback. Lower chart-point and retention values reduce SQLite query work and disk use.

To switch profiles, stop the service, preserve your two API key lines, replace `.env` from the desired file in `profiles/`, restore the keys, and run `docker compose up -d`.

## Historical backfill

After the dashboard has connected to a station, optionally backfill older readings:

```sh
docker exec ws2000-dashboard npm run backfill -- 90
```

Replace `90` with 1–365 days. This command starts the server's maintenance backfill job and exits; follow progress in Administration. When administrator authentication is enabled, sign in and start Backfill from that page instead. The job resumes from the oldest stored reading and safely upserts duplicates. Ambient returns at most 288 readings per request, so a 90-day import can take several minutes.

History charts read stored observations and never trigger remote imports. On a new installation, use Administration's Backfill action to populate older history. All Ambient REST operations share one paced lane, a bounded pending queue, and provider-throttling backoff; identical in-flight requests are shared.

## Data persistence

SQLite is always stored at `/app/data/weather.db` inside the container and bind-mounted to `./data` on the host. Do not change `SQLITE_DB_PATH` to a relative path; relative paths can place the database outside the persistent mount.

If the container reports a read-only database on Linux:

```sh
sudo chown -R 1000:1000 data
chmod 750 data
docker compose restart
```

### Backup

The application creates a consistent, integrity-checked SQLite snapshot under `backups/` every 24 hours by default. Use **Admin → Create backup** for an immediate snapshot and **Admin → Check database** to verify the active database. Application backups named `weather-*.db` are pruned according to `BACKUP_RETENTION_DAYS` and `BACKUP_MAX_FILES`.

The guarded image updater separately creates a compressed `weather-data-*.tgz` backup before changing containers. Keeping both mechanisms provides a recent database snapshot plus a pre-update rollback point. Administration identifies both backup types and shows the newest successful backup.

For a consistent offline backup:

```sh
docker compose stop
tar -czf ws2000-weather-data-backup.tgz data
docker compose start
```

### Restore

To restore an application-created snapshot, stop the container before replacing the database:

```sh
docker compose stop
cp data/weather.db data/weather.db.before-restore
cp backups/weather-YYYYMMDDTHHMMSSZ.db data/weather.db
sudo chown 1000:1000 data/weather.db
docker compose start
```

Retain `weather.db.before-restore` until the dashboard and `/api/health` have been verified. Do not restore only the SQLite `-wal` or `-shm` files.

To restore a compressed updater or manual archive:

```sh
docker compose down
mv data data.before-restore
tar -xzf ws2000-weather-data-backup.tgz
sudo chown -R 1000:1000 data
docker compose up -d
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `AMBIENT_APPLICATION_KEY` | Required Ambient application key |
| `AMBIENT_API_KEY` | Required Ambient user API key |
| `AMBIENT_API_KEYS` | Optional comma-separated user keys |
| `AMBIENT_DEVICE_MAC` | Optional station MAC to select by default |
| `TZ` | Container timezone, such as `America/New_York` |
| `STATION_TIMEZONE` | IANA timezone used for station calendar days, rainfall, and date-picker ranges; defaults to `TZ` |
| `DASHBOARD_PORT` | Docker published address and port; defaults to `127.0.0.1:3000` for host-only access |
| `WS2000_IMAGE` | Published container image; defaults to the `stable` GHCR release |
| `AMBIENT_POLL_INTERVAL_MS` | REST fallback interval; minimum 30 seconds |
| `AMBIENT_HISTORY_LIMIT` | Recent readings requested; maximum 288 |
| `HISTORY_MAX_POINTS` | Maximum points returned for a long-range chart |
| `LIVE_HISTORY_LIMIT` | In-memory fallback readings; maximum 288 |
| `HISTORY_RETENTION_DAYS` | SQLite retention; `0` keeps everything |
| `PUBLIC_REFRESH_COOLDOWN_MS` | Shared cooldown for public manual refreshes; minimum 5 seconds |
| `PUBLIC_QUERY_RATE_LIMIT` | Per-client history, analytics, and forecast request limit; defaults to 120 per window |
| `PUBLIC_QUERY_RATE_WINDOW_MS` | Public-query rate-limit window; defaults to 60 seconds |
| `MAX_EVENT_CLIENTS` | Maximum simultaneous server-sent event connections |
| `MAX_EVENT_CLIENTS_PER_ADDRESS` | Maximum simultaneous event connections per client address |
| `CONTAINER_MEMORY_LIMIT` | Docker memory limit, such as `256m` |
| `CONTAINER_CPU_LIMIT` | Docker CPU limit; defaults to `1.0` |
| `LOG_MAX_SIZE` | Maximum size of each Docker log file |
| `LOG_MAX_FILES` | Number of rotated Docker log files |
| `STATION_STALE_MINUTES` | Minutes without a reading before station health changes to warning |
| `BACKUP_INTERVAL_HOURS` | Hours between verified SQLite backups; `0` disables scheduling |
| `BACKUP_RETENTION_DAYS` | Maximum age of application-created backups; `0` disables age pruning |
| `BACKUP_MAX_FILES` | Maximum application-created backups retained; `0` disables count pruning |
| `FORECAST_ENABLED` | Enables the local forecast; defaults to `true` |
| `FORECAST_DAYS` | Number of daily forecast cards; accepts 3 through 7 and defaults to 5 |
| `FORECAST_REFRESH_MINUTES` | Server forecast cache duration; accepts 15 through 360 and defaults to 60 |
| `FORECAST_LATITUDE`, `FORECAST_LONGITUDE` | Optional server-only location override when station metadata has no coordinates |
| `FORECAST_LOCATION_NAME` | Optional friendly forecast location name |
| `NWS_ALERTS_ENABLED` | Shows active NOAA National Weather Service alerts for the forecast location. Defaults to `true`. |
| `ADMIN_AUTH_ENABLED` | Protects the administration page and APIs; defaults to `false` |
| `ADMIN_USERNAME` | Administrator username; defaults to `admin` |
| `ADMIN_PASSWORD_HASH` | Quoted scrypt hash produced by `npm run auth:hash` |
| `ADMIN_PASSWORD_HASH_FILE` | Optional read-only hash file, such as `/app/secrets/admin-password.hash` |
| `ADMIN_SESSION_TTL_MINUTES` | Administrator session lifetime; defaults to 480 minutes |
| `ADMIN_TRUST_PROXY` | Trusts a local reverse proxy's forwarded client and HTTPS headers; startup requires a loopback-only bind |
| `PUBLIC_ORIGIN` | Canonical browser origin, such as `https://weather.example.com`, used for strict Origin checks and HTTPS redirects |
| `HTTPS_REDIRECT_ENABLED` | Redirects proxy requests marked as HTTP to `PUBLIC_ORIGIN`; defaults to true when `PUBLIC_ORIGIN` is set |
| `TLS_ENABLED` | Enables native Node HTTPS; defaults to `false` |
| `TLS_CERT_PATH` | Certificate chain inside the container; defaults to `/app/certs/fullchain.pem` |
| `TLS_KEY_PATH` | Private key inside the container; defaults to `/app/certs/privkey.pem` |

`SQLITE_DB_PATH` is set safely by `docker-compose.yml` and normally should not be added to `.env`.

## Updating

Open Administration → **Check for updates** to compare the installed application version with the latest stable GitHub release. The existing Version card shows the installed revision. Checks run only when requested, use a five-second timeout, and cache successful results for one hour (failed checks for one minute). The server contacts GitHub without sending station readings, location, or credentials. An unavailable check never reports that the installation is current. Version comparison does not verify image digests or unreleased changes with the same version.

Run the guarded updater manually (Windows PowerShell: `.\scripts\update.ps1`; see the [Windows guide](docs/WINDOWS.md)):

```sh
./scripts/update.sh
```

The updater pulls the `stable` image, stops the app briefly for a consistent SQLite backup, starts the new version, checks `/api/health`, and rolls back to the prior image if the health check fails. Backups are stored under `backups/`. After a successful health check it records the deployed image, immutable digest, source revision, and update time in `data/deployment.json`; Administration displays that record. A failed update does not replace the last-known-good deployment record.

For the POSIX updater (`scripts/update.sh`), keep the project directory owned by the host administrator and unwritable by the container user; only `data/` and `backups/` need application write access. The updater stages archives and deployment metadata in a private directory beside these folders and publishes them by moving the file entries, without opening links in application-writable storage. Data and backup directories must not be symbolic links.

Updater backups are limited to 12 files and 90 days by default. Override either limit for a manual or scheduled run with `BACKUP_MAX_FILES` or `BACKUP_RETENTION_DAYS`; set a value to `0` to disable that limit.

### Ambient Weather API documentation monitoring

The weekly `Monitor Ambient Weather API docs` GitHub Actions workflow checks the latest commit in Ambient Weather's official [`ambient-weather/api-docs`](https://github.com/ambient-weather/api-docs) repository against `.github/ambient-api-docs.sha`. If the upstream documentation changes, it opens one GitHub issue with links to the old and new revisions. After reviewing compatibility, update the baseline SHA and close the issue.

### Weekly automatic updates on Synology

In DSM, open **Control Panel → Task Scheduler → Create → Scheduled Task → User-defined script**. Run it as `root`, schedule it weekly, and use:

```sh
cd /volume1/docker/ws2000-dashboard && ./scripts/update.sh >> /volume1/docker/ws2000-dashboard/update.log 2>&1
```

### Weekly automatic updates on Raspberry Pi/Linux

Run `crontab -e` and add:

```cron
15 4 * * 1 cd /opt/ws2000-dashboard && ./scripts/update.sh >> update.log 2>&1
```

Adjust `/opt/ws2000-dashboard` to the project directory. This checks each Monday at 4:15 AM. No update occurs when the installed image is already current.

### Local development build

Developers can build from source instead of pulling GHCR:

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

The database survives updates and rebuilds because it lives in the host `data` directory.

## Security

- Keep `.env` private (`chmod 600 .env` on Linux); never email or commit it. Re-run `scripts/setup.sh` to tighten permissions on an existing `.env`.
- The browser never receives the Ambient keys.
- Built-in authentication can protect the administration page and maintenance APIs; it is disabled by default for upgrade compatibility. See [Administrator authentication](docs/AUTHENTICATION.md).
- New installs publish port 3000 on loopback only. Existing `.env` files with `DASHBOARD_PORT=3000` still publish on all interfaces; change the value to `127.0.0.1:3000` unless wider access is intentional. Do not expose port 3000 directly to the public internet.
- HTTPS protects credentials and session cookies in transit. Authentication does not make the public weather dashboard private; use a VPN or proxy-wide authentication if the whole site must be restricted.
- Docker logs are rotated to protect small SD cards from unbounded log growth.
- CI smoke-tests the published `amd64`, `arm64`, and `arm/v7` images under emulation. This improves Raspberry Pi confidence but does not replace validation on every physical Pi model and OS image.

## Mobile installation and offline behavior

The dashboard is a Progressive Web App. When served over trusted HTTPS, use the browser's **Install app** or **Add to Home Screen** command. It caches the interface and the last successful configuration, status, and station reading. Historical queries and maintenance actions still require a connection to the server.

Browsers require HTTPS for service workers except on `localhost`. A dashboard opened through a plain LAN IP such as `http://192.168.1.10:3000` continues to work normally but is not installable and cannot cache readings offline. Configure HTTPS using [HTTPS and TLS setup](docs/HTTPS.md).

## Analytics and station health

- The health banner warns when the latest packet is older than `STATION_STALE_MINUTES`, becomes offline after four times that interval, or reports a low outdoor battery.
- Enable **Compare previous period** to overlay the preceding day or rolling range as a dashed line and show summary differences.
- Temperature period details include the timestamp at which the high and low were observed.
- Rainfall totals use the maximum station daily counter for each local calendar day, preventing frequent observations from being double-counted. Rolling windows subtract the last available counter before the start when it belongs to the same local calendar day. If that baseline is missing, totals reflect the available daily counters. The dashboard shows today, the last seven days, the current month, the current year, and the wettest day in the analysis period.
- The administration page can start a 1–365 day Ambient history backfill. Progress remains visible while the server process is running.
- Raw station packet fields are kept off the main dashboard and remain available under **Administration → Advanced station fields**.

## Security headers and dependency policy

Public refresh requests are same-origin only, coalesced, and subject to a shared cooldown. Public history reads only stored observations; remote imports run through Administration. History, analytics, and forecast requests have per-client rate limits. Live-update connections that cannot drain their output are disconnected and can reconnect for a fresh state snapshot. Set `PUBLIC_ORIGIN` behind a reverse proxy so browser Origin checks never depend on forwarding headers supplied by a client. A trusted reverse proxy must replace forwarding headers used for client addresses and HTTPS detection; the application uses the rightmost forwarded value supplied by that single proxy.

The server sends a restrictive Content Security Policy, anti-framing and content-type protections, a limited browser permissions policy, cross-origin isolation headers, and HSTS when TLS or a trusted HTTPS reverse proxy is enabled. When `ADMIN_TRUST_PROXY=true`, startup fails unless `HOST` is loopback or a container deployment publishes `DASHBOARD_PORT` on loopback (for example `127.0.0.1:3000`). This prevents untrusted LAN clients from forging proxy headers that affect login rate limiting and HTTPS enforcement.

Production dependency auditing runs at moderate severity in GitHub Actions and fails the workflow when findings meet that threshold. Socket.IO 2 compatibility is retained for Ambient Weather realtime service support, while its abandoned vulnerable URL parser is replaced by the repository's bounded WHATWG-based compatibility package under `vendor/parseuri`. The self-referential `parseuri: "$parseuri"` override in `package.json` intentionally forces transitive consumers to use that local replacement.

## Troubleshooting

### “Keys needed” appears

Confirm both key values in `.env`, then recreate the container:

```sh
docker compose up -d --force-recreate
```

### Dashboard works but history does not survive rebuilds

Check that the mount and database path are correct:

```sh
docker inspect ws2000-dashboard --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'
docker exec ws2000-dashboard sh -c 'printf "%s\n" "$SQLITE_DB_PATH"'
```

The destination must be `/app/data`, and the path must be `/app/data/weather.db`.

### View logs

```sh
docker compose logs --tail=100 ws2000-dashboard
```

## API endpoints

- `GET /api/health`
- `GET /api/config`
- `GET /api/latest`
- `GET /api/forecast`
- `GET /api/history`
- `GET /api/analytics`
- `GET /api/storage` (administrator session required when authentication is enabled)
- `GET /api/events`

Forecast data is provided by [Open-Meteo](https://open-meteo.com/). Review its attribution and usage terms before using the dashboard commercially or at high request volume. The built-in server cache minimizes external requests and can serve the last successful forecast during a temporary provider outage.

The analytics endpoint accepts optional `startDate` (inclusive) and `endDate` (exclusive) timestamps. Selected-day insights use these bounds to aggregate all stored observations, independently of chart sampling.
