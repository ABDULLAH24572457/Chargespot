# ChargeSpot

**CS 1350 Software Engineering | Team 4**

ChargeSpot is a web prototype for managing EV charging stations. Drivers can find a compatible charger, reserve it, check in, and pay for a simulated charging session. Administrators can manage stations, monitor sessions, and review reports.

Charging hardware, email delivery, and payments are simulated for the course demonstration.

## Start the application

Requires **Node.js 24 or newer**. There are no external runtime dependencies.

```sh
npm start
```

Open **http://127.0.0.1:3000**. On Windows you can also double-click `start.cmd`.

| Demo role | Email | Password |
| --- | --- | --- |
| Driver | driver@chargespot.demo | Driver123! |
| Administrator | admin@chargespot.demo | Admin123! |

The demo buttons prefill these accounts. Example data includes six Riyadh stations, eighteen chargers, a saved vehicle, a test payment method, and a labelled historical session. These stations are demonstration data, not a verified directory.

## Demonstrate the charging journey

1. Sign in as the driver and open a station.
2. Choose a compatible **CCS2 / DC** charger, select **Charge now**, and confirm.
3. Copy the six-digit code, choose **Check in**, enter the code, and confirm the vehicle is plugged in.
4. Observe the energy and running cost, then stop charging or wait for automatic completion.
5. Open **History & receipts**, complete a simulated payment, and download the receipt.
6. Sign in as the administrator to inspect sessions, reports, and the activity log.

The administrator's **IoT simulator** can advance time, disable lock acknowledgements, or report faults. Advancing time affects all reservations and sessions.

## Features

- Driver registration and simulated email verification, sign-in, password reset, profile and vehicle management.
- Station discovery with location, connector, price, distance, and availability filters.
- Reservations, check-in codes, modification, cancellation, reminders, and automatic no-show release.
- Simulated charger status, heartbeats, lock acknowledgements, energy readings, and charging sessions.
- Fixed booking tariffs, simulated payments, outstanding balances, payment disputes, history, and receipts.
- Administrator station/charger/account management, dashboard, daily/weekly/monthly reports and CSV export.
- Maintenance scheduling, activity log, and database backup/restore.
- Responsive driver interface and administrator dashboard sharing one backend and relational database.

## Booking policy

The report describes several policy values as proposed defaults. This prototype uses:

| Policy | Default |
| --- | --- |
| Duration | 30 minutes to 4 hours |
| Booking horizon | Up to 7 days ahead |
| Active reservation limit | 2 per driver |
| Modification cutoff | More than 1 hour before start |
| Standard check-in grace | 15 minutes |
| Charge-now grace | 5 minutes |
| Repeated no-shows | 3 cause a 24-hour booking suspension |
| Cancellation and no-show fees | Zero; the report does not specify an amount |

Unpaid charging balances block new bookings. Both connector and AC/DC power type must match the vehicle. Reservation prices are fixed at booking. Station hours and displayed times use Riyadh time; date/time inputs use the device's time zone.

## Development tests

```sh
npm ci
npm test
```

Happy DOM is a development dependency only. The domain suite can run without installing dependencies:

```sh
node --test tests/domain.test.js
```

The tests cover authentication, ownership and role boundaries, overlapping bookings, rollback on missing lock acknowledgement, charging, payment retries, no-show handling, reports, and backup recovery. The frontend suite simulates application interaction in a DOM environment; it does not verify browser layout.

## Code structure

| Path | Responsibility |
| --- | --- |
| `public/` | Driver and administrator interfaces |
| `server/app.js` | HTTP API, authentication, access control, and downloads |
| `server/service.js` | Booking, charging, account, reporting, and recovery rules |
| `server/schema.sql` | Relational schema, indexes, and overlap triggers |
| `server/database.js` | Database initialization and demonstration data |
| `server/security.js` | Password hashing and JWT signing/verification |
| `server/adapters.js` | IoT simulation, payment simulation, and distance calculation |
| `server/cloud.js` | Netlify request adapter and atomic snapshot persistence |
| `netlify/functions/` | Hosted API and scheduled maintenance entry points |
| `tests/` | Domain, HTTP API, and frontend tests |

Reservations use `BEGIN IMMEDIATE` transactions and database overlap triggers. Physical charger status is separate from future reservations. Monetary amounts are stored in integer halalas. Passwords use salted scrypt hashes. JWTs are carried in HttpOnly/SameSite cookies, and protected requests recheck account status and token version.

## Local data

The application creates its SQLite database, signing secret, and backups in `data/`. This directory, installed dependencies, and environment files are excluded from Git. Deactivated stations and chargers retain their history. Restore validates the backup, creates a safety copy, restores records in a transaction, and revokes sign-in sessions. Automatic backups run daily while the server is running.

Set `PORT`, `HOST`, or `DATA_DIR` as environment variables when needed. Defaults are port 3000, host `127.0.0.1`, and the project's `data/` directory.

## Scope and limitations

### Netlify deployment

The repository includes `netlify.toml` to publish `public/` and bundle the API and maintenance functions. Deploy the complete Git repository, not a drag-and-drop copy of `public/`. No separate database account or API key is required: the functions use Netlify's built-in Blobs access.

If configuring the site manually, use these settings and redeploy:

| Netlify setting | Value |
| --- | --- |
| Base directory | Repository root (leave blank) |
| Build command | Use the command in `netlify.toml` |
| Publish directory | `public` |
| Functions directory | `netlify/functions` |
| Node.js version | `24` |

The build command installs the deployment-only `@netlify/blobs@11.1.12` SDK without changing the local dependency lockfile. Its download and the actual Netlify function bundle require network access at build time. Local `npm ci` and `npm test` do not need that SDK: cloud-adapter tests inject a store with the documented atomic read/write contract.

After deploying, `/api/health` must return JSON with `hosting: "netlify-functions"`. Netlify's Functions page should list `api` and the scheduled `maintenance` function. If the API URL returns HTML, verify that the complete repository and `netlify.toml` were deployed and that the functions were bundled.

The API restores the latest SQLite snapshot into a unique temporary directory for each invocation. It applies the existing business rules, closes/checkpoints the database, and saves the snapshot to a site-wide Netlify Blobs store. Writes use strong reads and conditional ETag updates. A competing update retries against fresh data and repeats validation, so two invocations cannot both commit overlapping reservations. The response is returned only after durable storage acknowledges the winning snapshot. The signing secret and rate-limit state are stored with that snapshot, while backup files are separate immutable blobs. No database bytes or signing secrets are published as static assets.

Scheduled maintenance runs once per minute on the production deploy, updating metering, reminders, no-shows, and daily backups. Regular API requests also catch up metering and expired reservations. The existing local `npm start` mode continues to use the .`data/` directory.

This is a shared course demonstration with the documented demo driver and administrator accounts. All visitors share its data. Use test information only. Replace the demonstration access model before using it with real customers. Snapshot storage is intended for a small demonstration; a large, busy network should use a dedicated shared SQL database rather than uploading a complete snapshot for each request.

The cloud adapter's tests verify cold-start persistence, role restrictions, concurrent reservations, payment idempotency, metering between invocations, no-show scheduling, backup recovery, and storage failures. These tests use an in-memory implementation of the storage contract; they do not prove a live Netlify deployment. The deployment must still be checked after a successful build.

This is a local course prototype. Charging hardware, the MQTT-style topic broker, email delivery, and payments are simulated. No real money moves. The driver interface is a mobile-friendly web app with an install manifest, not a compiled Android/iOS application.


OpenStreetMap maps require internet access. Address lookup first matches stored landmarks and can fall back to an external geocoder. Manual coordinates are supported. Distances are straight-line estimates and drive times are approximate.

Measured 99% uptime, high-load performance, real MQTT transport, and external email/SMS delivery have not been established. Local production mode disables simulated token delivery and clock controls and requires initial administrator environment variables; the Netlify adapter deliberately runs the course demonstration mode described above.
