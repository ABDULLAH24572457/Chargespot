PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
 phone TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('driver','admin')),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','suspended')),
 reason TEXT NOT NULL DEFAULT '', failures INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
 no_shows INTEGER NOT NULL DEFAULT 0, suspended_until INTEGER NOT NULL DEFAULT 0,
 token_version INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), purpose TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vehicles (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, plate TEXT NOT NULL,
 connector TEXT NOT NULL CHECK(connector IN ('CCS2','Type 2','CHAdeMO','NACS')),
 power_type TEXT NOT NULL CHECK(power_type IN ('AC','DC')),
 battery REAL NOT NULL CHECK(battery>0 AND battery<=300)
);
CREATE TABLE IF NOT EXISTS methods (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), label TEXT NOT NULL,
 last4 TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('success','declined','timeout'))
);
CREATE TABLE IF NOT EXISTS stations (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
 hours TEXT NOT NULL DEFAULT '00:00-24:00', amenities TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chargers (
 id INTEGER PRIMARY KEY, station_id INTEGER NOT NULL REFERENCES stations(id), label TEXT NOT NULL,
 connector TEXT NOT NULL CHECK(connector IN ('CCS2','Type 2','CHAdeMO','NACS')),
 power_type TEXT NOT NULL CHECK(power_type IN ('AC','DC')), power REAL NOT NULL CHECK(power>0 AND power<=500),
 price INTEGER NOT NULL CHECK(price>=0 AND price<=10000), sensor_id TEXT NOT NULL UNIQUE,
 physical_status TEXT NOT NULL DEFAULT 'out_of_service' CHECK(physical_status IN ('available','occupied','out_of_service')),
 manual_fault INTEGER NOT NULL DEFAULT 0, online INTEGER NOT NULL DEFAULT 1, lock_ack INTEGER NOT NULL DEFAULT 1,
 last_heartbeat INTEGER NOT NULL DEFAULT 0, meter REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
 UNIQUE(station_id,label)
);
CREATE TABLE IF NOT EXISTS reservations (
 id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), charger_id INTEGER NOT NULL REFERENCES chargers(id),
 vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), start_at INTEGER NOT NULL, end_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','checked_in','completed','cancelled','no_show')),
 code TEXT NOT NULL, tariff INTEGER NOT NULL, grace INTEGER NOT NULL DEFAULT 15,
 reminder_sent INTEGER NOT NULL DEFAULT 0, review INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL, CHECK(end_at>start_at)
);
CREATE INDEX IF NOT EXISTS booking_window ON reservations(charger_id,status,start_at,end_at);
CREATE INDEX IF NOT EXISTS driver_bookings ON reservations(user_id,status);
CREATE TABLE IF NOT EXISTS maintenance (
 id INTEGER PRIMARY KEY, charger_id INTEGER NOT NULL REFERENCES chargers(id), start_at INTEGER NOT NULL,
 end_at INTEGER NOT NULL, reason TEXT NOT NULL, CHECK(end_at>start_at)
);
CREATE TABLE IF NOT EXISTS sessions (
 id TEXT PRIMARY KEY, reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id), user_id INTEGER NOT NULL REFERENCES users(id),
 charger_id INTEGER NOT NULL REFERENCES chargers(id), start_at INTEGER NOT NULL, end_at INTEGER,
 meter_start REAL NOT NULL, meter_end REAL NOT NULL, energy REAL NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0,
 tariff INTEGER NOT NULL, target REAL NOT NULL, status TEXT NOT NULL CHECK(status IN ('charging','unpaid','settled')),
 stop_reason TEXT NOT NULL DEFAULT '', disputed INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS one_session_per_charger ON sessions(charger_id) WHERE status='charging';
CREATE TABLE IF NOT EXISTS payments (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), user_id INTEGER NOT NULL REFERENCES users(id),
 amount INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('paid','declined','timeout')),
 last4 TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_paid_session ON payments(session_id) WHERE status='paid';
CREATE TABLE IF NOT EXISTS notifications (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, message TEXT NOT NULL,
 created_at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY, actor_id INTEGER, action TEXT NOT NULL, entity TEXT NOT NULL, detail TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), endpoint TEXT NOT NULL UNIQUE,
 p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_deliveries (
 id INTEGER PRIMARY KEY, subscription_id INTEGER NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
 notification_id INTEGER NOT NULL REFERENCES notifications(id), reservation_id TEXT NOT NULL REFERENCES reservations(id),
 start_at INTEGER NOT NULL, sent_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
 UNIQUE(subscription_id,notification_id)
);
CREATE TRIGGER IF NOT EXISTS prevent_charger_overlap_insert BEFORE INSERT ON reservations
WHEN NEW.status IN ('confirmed','checked_in') AND EXISTS(
 SELECT 1 FROM reservations r WHERE r.charger_id=NEW.charger_id AND r.status IN ('confirmed','checked_in')
 AND r.start_at<NEW.end_at AND r.end_at>NEW.start_at)
BEGIN SELECT RAISE(ABORT,'Charger already reserved for this window'); END;
CREATE TRIGGER IF NOT EXISTS prevent_charger_overlap_update BEFORE UPDATE ON reservations
WHEN NEW.status IN ('confirmed','checked_in') AND EXISTS(
 SELECT 1 FROM reservations r WHERE r.id<>NEW.id AND r.charger_id=NEW.charger_id AND r.status IN ('confirmed','checked_in')
 AND r.start_at<NEW.end_at AND r.end_at>NEW.start_at)
BEGIN SELECT RAISE(ABORT,'Charger already reserved for this window'); END;
CREATE TRIGGER IF NOT EXISTS prevent_driver_overlap_insert BEFORE INSERT ON reservations
WHEN NEW.status IN ('confirmed','checked_in') AND EXISTS(
 SELECT 1 FROM reservations r WHERE r.user_id=NEW.user_id AND r.status IN ('confirmed','checked_in')
 AND r.start_at<NEW.end_at AND r.end_at>NEW.start_at)
BEGIN SELECT RAISE(ABORT,'Driver already has an overlapping reservation'); END;
CREATE TRIGGER IF NOT EXISTS prevent_driver_overlap_update BEFORE UPDATE ON reservations
WHEN NEW.status IN ('confirmed','checked_in') AND EXISTS(
 SELECT 1 FROM reservations r WHERE r.id<>NEW.id AND r.user_id=NEW.user_id AND r.status IN ('confirmed','checked_in')
 AND r.start_at<NEW.end_at AND r.end_at>NEW.start_at)
BEGIN SELECT RAISE(ABORT,'Driver already has an overlapping reservation'); END;
