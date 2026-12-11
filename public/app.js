const $ = (s) => document.querySelector(s);
const app = $("#app"),
  modal = $("#modal"),
  modalBody = $("#modal-body");
function kmDist(a, b, c, d) {
  const r = (x) => (x * Math.PI) / 180,
    h =
      Math.sin(r(c - a) / 2) ** 2 +
      Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return (
    Math.round(6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 10) / 10
  );
}
function nearestRealStations(withinRadius = true) {
  const lat = Number(S.filters.lat),
    lng = Number(S.filters.lng),
    radius = Number(S.filters.radius || 100),
    q = (S.filters.q || "").toLowerCase(),
    conn = (S.filters.connector || "").toLowerCase(),
    vehicle = S.data?.vehicles.find(v => String(v.id) === String(S.filters.vehicle_id));
  return S.realStations
    .map((r) => ({
      ...r,
      distance: kmDist(lat, lng, r.lat, r.lng),
      travel_minutes: Math.max(
        1,
        Math.round((kmDist(lat, lng, r.lat, r.lng) / 35) * 60),
      ),
    }))
    .filter(
      (r) =>
        (!withinRadius || r.distance <= radius) &&
        (!q ||
          `${r.name} ${r.city || ""} ${r.operator}`
            .toLowerCase()
            .includes(q)) &&
        (!conn || (r.sockets || "").toLowerCase().includes(conn)) &&
        (!vehicle || (r.sockets || "").includes(vehicle.connector) && (vehicle.power_type === "AC" ? (r.sockets || "").includes("Type 2") : vehicle.connector !== "Type 2")) &&
        (!S.filters.available && Number(S.filters.maxPrice) === 100),
    )
    .sort((a, b) => a.distance - b.distance);
}
const S = {
  user: null,
  data: null,
  page: "find",
  stations: [],
  realStations: [],
  dashboard: null,
  users: [],
  report: null,
  backups: [],
  audit: [],
  events: [],
  disputes: [],
  selected: null,
  auth: "login",
  authRole: "driver",
  bookingStations: [],
  pushStatus: "",
  period: "weekly",
  filters: {
    q: "",
    connector: "",
    vehicle_id: null,
    radius: "100",
    maxPrice: "100",
    available: false,
    lat: 24.766,
    lng: 46.643,
  },
  busy: false,
};
const E = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const paths = {
  bolt: "M13 2 4 14h7l-1 8 10-13h-7l1-7Z",
  map: "m9 18-6 3V6l6-3 6 3 6-3v15l-6 3-6-3Zm0 0V3m6 3v15",
  calendar:
    "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Zm3 10h2m4 0h2m-8 4h2",
  car: "m5 6-2 7v6h3v-3h12v3h3v-6l-2-7H5Zm-2 7h18M7 6l1-3h8l1 3M6 13v2m12-2v2",
  clock: "M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  wallet: "M3 6h16v14H3V6Zm0 0V3h15v3m-1 5h5v5h-5v-5Z",
  user: "M20 21v-3a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v3m12-16a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  bell: "M18 8a6 6 0 0 0-12 0v6l-3 4h18l-3-4V8Zm-8 13h4",
  grid: "M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7Z",
  station: "M6 22V3h10v19M3 22h16M9 6h4v5H9V6Zm7 2 4 3v7h2v-7l-2-3",
  chart: "M4 3v18h18M8 16v-5m5 5V6m5 10V9",
  users:
    "M17 21v-3a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v3m20 0v-3a4 4 0 0 0-3-4M14 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-3a4 4 0 0 1 0 8",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
  database:
    "M21 5c0 2-4 3-9 3S3 7 3 5s4-3 9-3 9 1 9 3Zm0 0v14c0 2-4 3-9 3s-9-1-9-3V5m0 7c0 2 4 3 9 3s9-1 9-3",
  log: "M6 3h12v19H4V5h2V3Zm0 0v4h8V3m-6 8h6m-6 4h6m-6 4h4",
  exit: "M9 3H3v18h6m5-15 6 6-6 6m-7-6h13",
  search: "m21 21-6-6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  plus: "M12 4v16M4 12h16",
  close: "m6 6 12 12M6 18 18 6",
  check: "m4 12 5 5L20 6",
  down: "M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4",
  shield: "m12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6l9-4Zm-5 9 3 3 7-7",
  leaf: "M20 3C4 1 0 13 7 18s15-1 13-15ZM4 22 16 9",
  refresh: "M20 8a9 9 0 1 0 1 8m-1-14v6h-6",
  plug: "M8 2v5m8-5v5M5 7h14v4a7 7 0 0 1-14 0V7Zm7 11v4",
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.bolt}"/></svg>`;
const logo = () =>
  `<div class="logo"><span class="logo-mark">${icon("bolt")}</span><span>ChargeSpot<span style="color:#b7d9a2">.</span></span></div>`;
const money = (v) => `SAR ${Number(v || 0).toFixed(2)}`;
const dt = (t) =>
  new Date(t).toLocaleString("en-GB", {
    timeZone: "Asia/Riyadh",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
const time = (t) =>
  new Date(t).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Riyadh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
const local = (t) => {
  const d = new Date(t),
    offset = d.getTimezoneOffset() * 60000;
  return new Date(t - offset).toISOString().slice(0, 16);
};
const status = (v) =>
  `<span class="status ${E(v)}">${E(v.replaceAll("_", " "))}</span>`;
const btn = (label, action, arg = "", style = "") =>
  `<button type="button" class="btn ${style}" data-action="${action}" data-id="${E(arg)}">${label}</button>`;
const field = (label, name, value = "", type = "text", extra = "") =>
  `<label>${label}<input name="${name}" type="${type}" value="${E(value)}" ${extra}></label>`;
const select = (label, name, options, value = "") =>
  `<label>${label}<select name="${name}">${options
    .map((o) => {
      const [v, l] = Array.isArray(o) ? o : [o, o];
      return `<option value="${E(v)}" ${String(value) === String(v) ? "selected" : ""}>${E(l)}</option>`;
    })
    .join("")}</select></label>`;
const check = (label, name, value = false) =>
  `<label class="checkbox"><input name="${name}" type="checkbox" ${value ? "checked" : ""}>${label}</label>`;
const empty = (title, message, action = "") =>
  `<div class="empty">${icon("plug")}<h3>${title}</h3><p>${message}</p>${action}</div>`;
const heading = (title, subtitle, action = "", eyebrow = "") =>
  `<div class="page-heading"><div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}<h1>${title}</h1><p class="sub">${subtitle}</p></div>${action}</div>`;
const stat = (label, value, note = "", ico = "bolt", unit = "") =>
  `<div class="stat"><div class="stat-label">${label}${icon(ico)}</div><div class="stat-value">${value}${unit ? `<small>${unit}</small>` : ""}</div><div class="stat-note">${note}</div></div>`;
const table = (headers, rows) =>
  `<div class="table-wrap"><table class="table"><thead><tr>${headers.map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${headers.length}">No records yet.</td></tr>`}</tbody></table></div>`;
const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const shortId = (r) => E(r.id);
let toastTimer;
function toast(message, error = false) {
  const el = $("#toast");
  el.textContent = message;
  el.className = `show ${error ? "error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ""), 5000);
}
async function api(path, method = "GET", body) {
  const res = await fetch("/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-ChargeSpot-Request": "1",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(
      res.status >= 500
        ? "The server is temporarily unavailable. Please try again shortly."
        : "The server is not connected. The deployed site must include the ChargeSpot API functions; publishing only the public folder cannot sign you in.",
    );
  }
  if (!res.ok) {
    if (res.status === 401 && S.user) {
      S.user = null;
      S.data = null;
      render();
    }
    throw new Error(data.error || "Request failed.");
  }
  return data;
}
function formData(form) {
  const out = Object.fromEntries(new FormData(form));
  form
    .querySelectorAll("input[type=checkbox]")
    .forEach((x) => (out[x.name] = x.checked));
  return out;
}
function dialog(
  title,
  subtitle,
  body,
  { form = "", id: rid = "", submit = "Save changes", wide = false } = {},
) {
  modalBody.innerHTML = `<div class="form-title"><div><h2 id="modal-title">${title}</h2>${subtitle ? `<p class="sub">${subtitle}</p>` : ""}</div>${btn(icon("close"), "close", "", "icon-btn")}</div>${form ? `<form data-form="${form}" data-id="${E(rid)}">` : ""}${body}${form ? `<div class="form-error" role="alert"></div><div class="form-actions">${btn("Cancel", "close")}<button class="btn primary" type="submit">${submit}</button></div></form>` : ""}`;
  modal.style.maxWidth = wide ? "760px" : "640px";
  if (!modal.open) modal.showModal();
}
let refreshVersion = 0, refreshing = false, deepLinkHandled = false;
const requestedReservation = new URLSearchParams(window.location.search).get("reservation");
async function refresh(renderPage = true) {
  const version = ++refreshVersion;
  refreshing = true;
  try {
    const params = new URLSearchParams(Object.entries({ ...S.filters, page: S.page, period: S.period }).filter(([,v]) => v !== null));
    const data = await api("/workspace?" + params);
    if (version !== refreshVersion) return;
    S.user = data.user; S.data = data;
    S.stations = data.stations; S.realStations = data.stationDirectory;
    S.bookingStations = data.reservationStations;
    if (S.filters.vehicle_id === null) S.filters.vehicle_id = data.selectedVehicleId;
    for (const name of ["dashboard", "users", "report", "backups", "audit", "events", "disputes"]) if (data[name] !== undefined) S[name] = data[name];
    if (S.user.role === "admin" && S.page === "find") S.page = "overview";
    if (renderPage) render();
    if (requestedReservation && !deepLinkHandled && S.user.role === 'driver') {
      deepLinkHandled = true; S.page = 'reservations'; render();
      const detailButton = Array.from(document.querySelectorAll('[data-action="reservation-detail"]')).find(button => button.dataset.id === requestedReservation);
      if (detailButton) detailButton.click();
      else toast('This reservation is no longer upcoming. You can find it in History.');
    }
  } finally { if (version === refreshVersion) refreshing = false; }
}
const driverNav = [
  ["find", "Find stations", "map"],
  ["reservations", "Reservations", "calendar"],
  ["charging", "Charging session", "bolt"],
  ["history", "History & receipts", "clock"],
  ["vehicles", "My vehicles", "car"],
  ["wallet", "Payment methods", "wallet"],
  ["profile", "My profile", "user"],
];
const adminNav = [
  ["overview", "Overview", "grid"],
  ["stations", "Stations & chargers", "station"],
  ["users", "Driver accounts", "users"],
  ["reports", "Usage reports", "chart"],
  ["simulator", "IoT simulator", "settings"],
  ["backups", "Backup & restore", "database"],
  ["audit", "Activity log", "log"],
];
function render() {
  if (!S.user) return renderAuth();
  const previousMap = S.page === 'find' && mapInstance && mapDataKey === currentMapKey() ? $('#stations-map') : null;
  const admin = S.user.role === "admin",
    nav = admin ? adminNav : driverNav,
    unread = S.data.notifications.filter((n) => !n.read).length;
  const title =
    S.page === "notifications"
      ? "Notifications"
      : nav.find((x) => x[0] === S.page)?.[1] || "Overview";
  app.innerHTML = `<div class="shell"><aside class="sidebar">${logo()}<p class="nav-label">${admin ? "WORKSPACE" : "DRIVER SPACE"}</p><nav class="nav" aria-label="Main navigation">${nav.map(([page, label, ico]) => `<button type="button" class="${S.page === page ? "active" : ""}" data-action="navigate" data-id="${page}">${icon(ico)}<span>${label}</span>${page === "reservations" && S.data.reservations.filter((r) => r.status === "confirmed").length ? `<span class="count">${S.data.reservations.filter((r) => r.status === "confirmed").length}</span>` : ""}</button>`).join("")}</nav><div class="sidebar-bottom"><div class="user-box"><div class="avatar">${E(
    S.user.name
      .split(" ")
      .map((x) => x[0])
      .join("")
      .slice(0, 2),
  )}</div><div><strong>${E(S.user.name)}</strong><small>${admin ? "System administrator" : "EV driver"}</small></div><button class="logout" data-action="logout" title="Sign out" aria-label="Sign out">${icon("exit")}</button></div></div></aside><div class="main"><header class="topbar"><div class="breadcrumb">${admin ? "Administration" : "My ChargeSpot"}<strong>/ &nbsp;${E(title)}</strong></div><div class="top-right"><span class="live"><span class="dot"></span>Live availability</span><span class="date-text" style="font-size:11px;color:var(--muted)">${E(dt(S.data.now))} · Riyadh</span><button class="icon-btn" data-action="navigate" data-id="notifications" aria-label="Notifications">${icon("bell")}${unread ? `<span class="badge-count">${unread}</span>` : ""}</button><button class="icon-btn" data-action="logout" aria-label="Sign out" title="Sign out">${icon("exit")}</button></div></header><main class="content" id="main-content">${pageContent()}</main></div></div>`;
  if (S.page === "find") {
    if (previousMap) { $('#stations-map').replaceWith(previousMap); mapInstance.invalidateSize(); }
    else initMap();
  }
}
let mapDataKey = '', mapLoading = false;
const currentMapKey = () => JSON.stringify([S.filters, S.selected, S.stations.map(s => [s.id, s.chargers.map(c => [c.id, c.status])]), S.realStations]);
function loadMapLibrary() {
  if (mapLoading || window.L) return;
  mapLoading = true;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.append(css);
  const script = document.createElement('script'); script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; script.async = true;
  script.addEventListener('load', () => { if (S.user && S.page === 'find') initMap(); });
  script.addEventListener('error', () => { mapLoading = false; }); document.head.append(script);
}
let mapInstance = null,
  mapView = null,
  mapLocKey = "",
  realLayer = null,
  realMarkers = new Map();
function drawRealMarkers() {
  if (!mapInstance || typeof window.L === "undefined") return;
  if (realLayer) realLayer.clearLayers();
  else realLayer = window.L.layerGroup().addTo(mapInstance);
  realMarkers.clear();
  for (const r of nearestRealStations(false)) {
    const isSel = S.selected === r.id;
    const pin = window.L.divIcon({
      className: "",
      html: `<div class="map-pin real ${isSel ? "selected" : ""}" title="${E(r.name)}">⚡</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
    const meta = [r.city, `${r.distance} km away`, r.operator, r.sockets]
      .filter(Boolean)
      .join(" · ");
    const mk = window.L.marker([r.lat, r.lng], {
      icon: pin,
      zIndexOffset: isSel ? 400 : 150,
    })
      .addTo(realLayer)
      .bindPopup(
        `<div class="map-popup"><strong>${E(r.name)}</strong><small>${E(meta)}</small><div class="flex"><span class="tag">${E(r.city || "KSA")}</span><span class="tag">${r.distance} km</span></div></div>`,
      );
    mk.on("click", () => {
      S.selected = r.id;
    });
    realMarkers.set(r.id, mk);
  }
}
async function setUserLocation(lat, lng, preserveView = true) {
  S.filters.lat = Number(lat.toFixed(5));
  S.filters.lng = Number(lng.toFixed(5));
  S.selected = null;
  if (preserveView && mapInstance) {
    mapView = { center: mapInstance.getCenter(), zoom: mapInstance.getZoom() };
    mapLocKey = `${Number(S.filters.lat).toFixed(3)},${Number(S.filters.lng).toFixed(3)}`;
  }
  await refresh();
  toast("Location pinned. Nearest stations updated.");
}
function initMap() {
  const el = $("#stations-map");
  if (!el) return;
  if (mapInstance) {
    try {
      mapView = {
        center: mapInstance.getCenter(),
        zoom: mapInstance.getZoom(),
      };
      mapInstance.remove();
    } catch {}
    mapInstance = null;
    realLayer = null;
    realMarkers.clear();
  }
  const realNear = nearestRealStations(true);
  const nearest = realNear[0] || S.stations[0] || nearestRealStations(false)[0];
  if (typeof window.L === "undefined") {
    loadMapLibrary();
    if (nearest)
      el.innerHTML = `<iframe class="map" title="Station map showing ${E(nearest.name)}" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=${nearest.lng - 0.025}%2C${nearest.lat - 0.018}%2C${nearest.lng + 0.025}%2C${nearest.lat + 0.018}&layer=mapnik&marker=${nearest.lat}%2C${nearest.lng}"></iframe>`;
    return;
  }
  el.innerHTML = '';
  mapDataKey = currentMapKey();
  const locKey = `${Number(S.filters.lat).toFixed(3)},${Number(S.filters.lng).toFixed(3)}`;
  if (locKey !== mapLocKey) {
    mapView = null;
    mapLocKey = locKey;
  }
  const ulat = Number(S.filters.lat),
    ulng = Number(S.filters.lng);
  const center = mapView ? mapView.center : [ulat, ulng];
  mapInstance = window.L.map(el, {
    scrollWheelZoom: true,
    zoomControl: true,
  }).setView(center, mapView ? mapView.zoom : 12);
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap",
  }).addTo(mapInstance);
  const userPin = window.L.divIcon({
    className: "",
    html: '<div class="map-pin user" title="Your location"></div>',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
  const userMarker = window.L.marker([ulat, ulng], {
    icon: userPin,
    zIndexOffset: 900,
  }).addTo(mapInstance);
  userMarker.bindPopup(
    `<div class="map-popup"><strong>Your location</strong><small>${ulat.toFixed(4)}, ${ulng.toFixed(4)}<br>Click anywhere on the map to change.</small></div>`,
  );
  mapInstance.on("click", (e) => {
    setUserLocation(e.latlng.lat, e.latlng.lng, true);
  });
  const bounds = [
    [ulat, ulng],
    ...realNear.slice(0, 5).map((r) => [r.lat, r.lng]),
  ];
  if (!mapView && bounds.length > 1)
    mapInstance.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
  drawRealMarkers();
  for (const station of S.stations) {
    const icon = window.L.divIcon({
      className: "",
      html: '<div class="map-pin">⚡</div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    window.L.marker([station.lat, station.lng], {
      icon,
      title: station.name,
      zIndexOffset: 450,
    })
      .addTo(mapInstance)
      .bindPopup(
        "<strong>" +
          E(station.name) +
          "</strong> " +
          btn("View station", "station-detail", station.id, "small"),
      );
  }
}
function renderAuth() {
  const register = S.auth === "register";
  app.innerHTML = `<main class="auth"><section class="auth-form-side"><div class="auth-form"><p class="eyebrow">${register ? "GET STARTED" : "WELCOME BACK"}</p><h2>${register ? "Create your account" : "Sign in to ChargeSpot"}</h2><p class="sub">${register ? "Your next charging stop starts here." : "A simpler way to plan your next charge."}</p><form data-form="${register ? "register" : "login"}">${!register ? select("Sign in as", "role", [["driver", "User / Driver"], ["admin", "Administrator"]], S.authRole) : ""}${register ? field("Full name", "name", "", "text", 'required minlength="2" autocomplete="name"') : ""}${field("Email address", "email", "", "email", 'required autocomplete="email" placeholder="you@example.com"')}${register ? field("Mobile number", "phone", "", "tel", 'required autocomplete="tel" placeholder="+9665XXXXXXXX"') : ""}${field("Password", "password", "", "password", `required ${register ? 'minlength="8"' : ""} autocomplete="${register ? "new-password" : "current-password"}" placeholder="${register ? "Uppercase, lowercase, and a number" : "Enter your password"}"`)}${register ? `${check("I accept the prototype terms. No real payments or hardware are used.", "terms")}` : `<div class="between" style="margin-bottom:22px">${check("Stay signed in", "remember")}<button type="button" class="link-btn" data-action="recover">Forgot password?</button></div>`}<div class="form-error" role="alert"></div><button type="submit" class="btn primary block" style="margin-top:14px">${register ? "Create account" : "Sign in"}${icon("arrow")}</button></form><p class="auth-switch">${register ? "Already have an account?" : "New to ChargeSpot?"} <button class="link-btn" data-action="auth-mode" data-id="${register ? "login" : "register"}">${register ? "Sign in" : "Create an account"}</button></p>${!register ? `<div class="demo-box"><strong>Explore the course prototype</strong><div class="flex">${btn("Driver demo", "demo", "driver", "small")}${btn("Administrator demo", "demo", "admin", "small")}</div><p>Demo accounts are prefilled for you. All money and charging are simulated.</p></div><p class="auth-switch" style="font-size:10px"><button class="link-btn" data-action="resend">Resend account verification</button></p>` : ""}</div></section></main>`;
}
function pageContent() {
  switch (S.page) {
    case "find":
      return discovery();
    case "reservations":
      return reservations();
    case "charging":
      return charging();
    case "history":
      return history();
    case "vehicles":
      return vehicles();
    case "wallet":
      return wallet();
    case "profile":
      return profile();
    case "notifications":
      return notifications();
    case "overview":
      return overview();
    case "stations":
      return manageStations();
    case "users":
      return users();
    case "reports":
      return reports();
    case "simulator":
      return simulator();
    case "backups":
      return backups();
    case "audit":
      return audit();
    default:
      return "";
  }
}
function discovery() {
  const selected =
    S.stations.find((s) => s.id === Number(S.selected)) || S.stations[0];
  const realNear = nearestRealStations(true);
  const nearestReal =
    realNear.find((r) => r.id === S.selected) ||
    realNear[0] ||
    nearestRealStations(false)[0];
  return `<div class="discovery"><section><form class="filters" data-form="search"><div class="search-row"><div class="input-icon">${icon("search")}<input name="q" aria-label="Search station or city" placeholder="Search a station or city…" value="${E(S.filters.q)}"></div><button class="btn primary" type="submit">Search</button>${btn(icon("pin"), "location", "", "small")}</div><div class="filter-row"><select name="vehicle_id" aria-label="My vehicles"><option value="">All vehicles / connectors</option>${S.data.vehicles.map(v => `<option value="${v.id}" ${String(S.filters.vehicle_id) === String(v.id) ? "selected" : ""}>${E(v.name)} · ${E(v.connector)} / ${E(v.power_type)}</option>`).join("")}</select><select name="connector" aria-label="Connector type">${["", "CCS2", "Type 2", "CHAdeMO", "NACS"].map((x) => `<option value="${x}" ${S.filters.connector === x ? "selected" : ""}>${x || "All connectors"}</option>`).join("")}</select><select name="radius" aria-label="Maximum distance">${[5, 10, 25, 50, 100].map((x) => `<option value="${x}" ${Number(S.filters.radius) === x ? "selected" : ""}>Within ${x} km</option>`).join("")}</select><select name="maxPrice" aria-label="Maximum price">${[
    [100, "Any price"],
    [0.75, "Up to SAR 0.75"],
    [1, "Up to SAR 1.00"],
    [1.5, "Up to SAR 1.50"],
  ]
    .map(
      ([v, l]) =>
        `<option value="${v}" ${Number(S.filters.maxPrice) === v ? "selected" : ""}>${l}</option>`,
    )
    .join(
      "",
    )}</select>${check("Available only", "available", S.filters.available)}</div><div class="between" style="margin-top:13px"><span style="font-size:10px;color:var(--muted)">${icon("pin")} From ${Number(S.filters.lat).toFixed(3)}, ${Number(S.filters.lng).toFixed(3)}</span>${btn("Change location", "manual-location", "", "ghost small")}</div></form><div class="results-heading"><h2>${S.stations.length} bookable stations nearby</h2><small>Sorted by distance &nbsp; ↓</small></div><div class="stations">${S.stations.map((s) => `<article class="station ${selected?.id === s.id ? "selected" : ""}"><div class="station-top"><div class="station-icon">${icon("station")}</div><div><h3>${E(s.name)}</h3><p class="address">${E(s.address)}</p></div><span class="status ${s.available ? "available" : "reserved"}">${s.available ? s.available + " available" : "View slots"}</span></div><div class="station-meta"><span>${icon("pin")}${s.distance} km away</span><span>${icon("clock")}~${s.travel_minutes} min drive</span><span>${icon("bolt")}Up to ${Math.max(...s.chargers.map((c) => c.power))} kW</span></div><div class="station-footer"><div class="connector-tags">${[...new Set(s.chargers.map((c) => c.connector))].map((c) => `<span class="tag">${E(c)}</span>`).join("")}</div><div class="flex"><div class="price">${Number(s.min_price || 0).toFixed(2)} <small>SAR/kWh</small></div>${btn("View station " + icon("arrow"), "station-detail", s.id, "small")}</div></div></article>`).join("") || empty("No matching stations", "Widen your radius or choose another connector.")}</div><details><summary>Other EV locations (${realNear.length})</summary><div class="stations">${realNear.map((r) => `<article class="station ${nearestReal?.id === r.id ? "selected" : ""}"><div class="station-top"><div class="station-icon" style="color:#1d6fa5;background:#edf4fa;border-color:#d8e8f5">${icon("bolt")}</div><div><h3>${E(r.name)}</h3><p class="address">${E(r.city || "KSA")} · ${E(r.operator || "Public EV Station")}</p></div><span class="tag">${r.distance} km</span></div><div class="station-meta"><span>${icon("pin")}${r.distance} km away</span><span>${icon("clock")}~${r.travel_minutes} min drive</span><span>${icon("bolt")}${E(r.sockets || "CCS2 · Type 2")}</span></div><div class="station-footer"><div class="connector-tags"><span class="tag">${E(r.city || "KSA")}</span></div><div class="flex">${btn("Show on map", "focus-real", r.id, "small")}</div></div></article>`).join("") || empty("No nearby EV stations", "Click another area on the map or widen your distance radius.")}</div></details></section><aside class="discovery-map"><div class="panel map-panel"><div class="map-head between"><h3>Stations Map</h3><div class="flex" style="gap:6px">${btn("My pin", "map-me", "", "small")}${btn("All KSA", "map-ksa", "", "small")}</div></div><div class="map-legend"><span><i style="background:#d9534f"></i>Your location</span><span><i style="background:var(--green)"></i>Bookable station</span><span><i style="background:#1d6fa5"></i>Other EV locations</span></div><div id="stations-map" class="map" role="region" aria-label="Charging stations map"></div>${nearestReal ? `<div class="map-foot"><div class="between"><h3 style="font-size:13px;margin:0">${E(nearestReal.name)}</h3><span class="tag">${nearestReal.distance} km</span></div><p>${E(nearestReal.city || "KSA")} · ${E(nearestReal.operator || "Public EV Station")} · ${E(nearestReal.sockets || "")}</p><div class="between"><span style="font-size:10px;color:var(--muted)">Nearest station to your pin</span>${btn("Show on map", "focus-real", nearestReal.id, "small")}</div></div>` : '<div class="empty">No station selected.</div>'}</div></aside></div><div class="footer">Distances are straight-line estimates. Drive times are approximate. Map data © OpenStreetMap contributors.</div>`;
}
function reservations() {
  const rows = S.data.reservations.filter((r) =>
    ["confirmed", "checked_in"].includes(r.status),
  );
  return (
    heading(
      "Your reservations",
      "Your charger, held for the journey ahead.",
      btn("Find a charger " + icon("arrow"), "navigate", "find", "primary"),
      "PLAN YOUR CHARGE",
    ) +
    `${notificationSettings()}<div class="stack">${rows.map((r) => `<article class="panel list-card"><div><div class="flex"><h3 style="margin:0">${E(r.station_name)}</h3>${status(r.status)}</div><p class="sub">${E(r.charger_label)} · ${E(r.vehicle_name)}</p><p class="sub">${dt(r.start_at)} — ${time(r.end_at)} · ${money(r.tariff / 100)}/kWh</p><small class="mini-label">${shortId(r)} &nbsp; · &nbsp; CHECK-IN CODE <strong>${E(r.code)}</strong></small>${r.review ? '<div class="notice warning">The charger reports occupancy. This booking needs administrator review.</div>' : ""}</div><div class="actions">${r.status === "confirmed" ? `${btn("Details", "reservation-detail", r.id, "small")}${btn("Modify", "modify", r.id, "small")}${btn("Cancel", "cancel-booking", r.id, "small")}${btn("Check in", "checkin", r.id, "primary small")}` : btn("Open session", "navigate", "charging", "primary small")}</div></article>`).join("") || empty("No upcoming reservations", "Find a station and reserve the time that works for you.", btn("Find stations", "navigate", "find", "primary"))}</div><div class="notice">Standard grace period: 15 minutes. “Charge now” grace period: 5 minutes. You can modify a confirmed reservation until check-in. Cancellations are free in this prototype.</div>`
  );
}
function charging() {
  const sessions = S.data.sessions.filter((s) => s.status === "charging");
  return (
    heading(
      "Your charging session",
      "Live energy and cost from the simulated charger.",
      btn(icon("refresh") + " Refresh", "refresh"),
      "CHARGE IN PROGRESS",
    ) +
    sessions
      .map(
        (s) =>
          `<section class="session-hero"><div class="between"><div><h2>${E(s.station_name)}</h2><p class="sub" style="margin:8px 0 0">${E(s.charger_label)} · ${E(s.id)}</p></div>${status(s.status)}</div><div class="grid-3"><div><div class="stat-label">Energy delivered</div><div class="stat-value">${s.energy.toFixed(3)}<small>kWh</small></div></div><div><div class="stat-label">Running cost</div><div class="stat-value">${(s.cost / 100).toFixed(2)}<small>SAR</small></div></div><div><div class="stat-label">Power rating</div><div class="stat-value">${s.power}<small>kW</small></div></div></div><div class="between" style="font-size:11px;color:#a7c2b1"><span>Target ${s.target.toFixed(1)} kWh</span><span>${Math.min(100, (s.energy / s.target) * 100).toFixed(0)}%</span></div><div class="progress"><span style="width:${Math.min(100, (s.energy / s.target) * 100)}%"></span></div><p style="font-size:11px;color:#b6ccbe">Started ${time(s.start_at)} · Ends by ${time(s.planned_end)} · Fixed tariff ${money(s.tariff / 100)}/kWh</p><div class="flex">${btn("Stop charging", "stop", s.id, "lime")}${btn("Extend session", "extend", s.id)}</div></section>`,
      )
      .join("") +
    (!sessions.length
      ? empty(
          "No charging session in progress",
          "Check in to an existing reservation, or choose “Charge now” at an available station.",
          btn("View reservations", "navigate", "reservations", "primary"),
        )
      : '<div class="notice">Charging ends automatically when the target energy is reached or the reservation window ends. Only delivered energy is billed.</div>')
  );
}
function history() {
  const unpaid = S.data.sessions.filter((s) => s.status === "unpaid");
  return (
    heading(
      "History & receipts",
      "Every reservation, charging session, and simulated payment.",
      "",
      "YOUR CHARGING ACTIVITY",
    ) +
    (unpaid.length
      ? `<div class="notice warning">Outstanding balance: ${money(unpaid.reduce((n, s) => n + s.cost / 100, 0))}. Settle your sessions to make new reservations.</div>`
      : "") +
    `<div class="panel" style="margin-bottom:22px"><div class="section-head"><h2>Charging sessions</h2><span class="tag">${S.data.sessions.length} sessions</span></div>${table(
      ["Station / session", "Date", "Energy", "Total", "Status", "Actions"],
      S.data.sessions.map((s) =>
        row([
          `${E(s.station_name)}<small>${E(s.id)}</small>`,
          dt(s.start_at),
          s.energy.toFixed(3) + " kWh",
          money(s.cost / 100),
          status(s.status) +
            (s.disputed ? ' <span class="tag">In review</span>' : ""),
          s.status === "unpaid"
            ? `${btn("Pay", "pay", s.id, "primary small")}${!s.disputed ? btn("Dispute", "dispute", s.id, "small") : ""}`
            : s.status === "settled"
              ? S.data.payments
                  .filter((p) => p.session_id === s.id && p.status === "paid")
                  .map(
                    (p) =>
                      `<a class="btn small" href="/api/receipts/${E(p.id)}" download>${icon("down")}Receipt PDF</a>`,
                  )
                  .join("")
              : btn("Open", "navigate", "charging", "small"),
        ]),
      ),
    )}</div><div class="panel"><div class="section-head"><h2>Reservation history</h2></div>${table(
      ["Reservation", "Station / charger", "Window", "Status"],
      S.data.reservations.map((r) =>
        row([
          shortId(r),
          `${E(r.station_name)}<small>${E(r.charger_label)}</small>`,
          `${dt(r.start_at)}<small>Until ${time(r.end_at)}</small>`,
          `${status(r.status)}${r.reason ? `<small>${E(r.reason)}</small>` : ""}`,
        ]),
      ),
    )}</div>`
  );
}
function vehicles() {
  return (
    heading(
      "My vehicles",
      "Save your connector and vehicle details for a compatible charge.",
      btn(icon("plus") + " Add vehicle", "vehicle", "", "primary"),
      "YOUR GARAGE",
    ) +
    `<div class="grid-2">${S.data.vehicles.map((v) => `<article class="panel"><div class="between"><div class="station-icon">${icon("car")}</div>${btn("Edit", "vehicle", v.id, "small")}</div><h2 style="margin-top:20px">${E(v.name)}</h2><p class="sub">${E(v.plate)}</p><div class="connector-tags"><span class="tag">${E(v.connector)}</span><span class="tag">${E(v.power_type)}</span><span class="tag">${v.battery} kWh battery</span></div><div style="margin-top:17px">${btn("Remove vehicle", "remove-vehicle", v.id, "ghost small")}</div></article>`).join("")}</div>${!S.data.vehicles.length ? empty("Your garage is empty", "Add a vehicle before reserving a charger.", btn("Add vehicle", "vehicle", "", "primary")) : ""}`
  );
}
function wallet() {
  return (
    heading(
      "Payment methods",
      "Test payment methods for the course prototype.",
      btn(icon("plus") + " Add test method", "payment-method", "", "primary"),
      "YOUR WALLET",
    ) +
    `<div class="notice">Use a label and the last four test digits only. No real card numbers, CVVs, or money are used.</div><div class="grid-2">${S.data.methods.map((m) => `<article class="panel"><div class="between">${icon("wallet")}<span class="tag">${E(m.outcome === "success" ? "Successful payment" : m.outcome === "timeout" ? "Simulate timeout" : "Simulate decline")}</span></div><h2 style="margin-top:25px;letter-spacing:3px">•••• &nbsp; ${E(m.last4)}</h2><p class="sub">${E(m.label)}</p>${btn("Remove", "remove-method", m.id, "small")}</article>`).join("")}</div>${!S.data.methods.length ? empty("No test methods saved", "Add a successful test method to settle charging sessions.") : ""}`
  );
}
function profile() {
  return (
    heading(
      "My profile",
      "Keep your contact information up to date.",
      "",
      "ACCOUNT DETAILS",
    ) +
    `<div class="grid-2"><div class="panel"><h2 style="margin-bottom:25px">Personal information</h2><form data-form="profile">${field("Full name", "name", S.user.name, "text", 'required minlength="2"')}${field("Email address", "email", S.user.email, "email", "required")}${field("Mobile number", "phone", S.user.phone, "tel", "required")}<div class="form-error" role="alert"></div><button class="btn primary" type="submit">Save changes</button></form></div><div class="panel"><h2>Account status</h2><div class="summary-grid"><div><div class="label">Role</div><div class="value">EV driver</div></div><div><div class="label">Status</div>${status(S.user.status)}</div><div><div class="label">No-shows</div><div class="value">${S.user.no_shows}</div></div><div><div class="label">Booking limit</div><div class="value">2 active reservations</div></div></div>${S.user.suspended_until > S.data.now ? `<div class="notice warning">New bookings are suspended until ${dt(S.user.suspended_until)}.</div>` : ""}<div class="notice">Three no-shows temporarily pause new bookings for 24 hours. Contact an administrator to review your account.</div>${btn("Change password", "recover", "", "small")}</div></div>`
  );
}
function notifications() {
  return (
    heading(
      "Notifications",
      "Reservation updates, reminders, and payment confirmations.",
      btn("Mark all as read", "read-notifications"),
      "YOUR INBOX",
    ) +
    `${notificationSettings()}<div class="stack">${S.data.notifications.map((n) => `<article class="panel notification ${n.read ? "" : "unread"}"><div class="station-icon">${icon("bell")}</div><div><h3>${E(n.title)}</h3><p class="sub">${E(n.message)}</p><time>${dt(n.created_at)}</time></div></article>`).join("") || empty("You’re all caught up", "Reservation and charging updates will appear here.")}</div>`
  );
}
function overview() {
  const d = S.dashboard;
  if (!d) return "";
  return (
    heading(
      "Network overview",
      "A clear view of your charging network.",
      btn(icon("plus") + " Add station", "edit-station", "", "primary"),
      "OPERATIONS DASHBOARD",
    ) +
    `<div class="stats">${stat("Active stations", d.stations, `${d.chargers} registered chargers`, "station")}${stat("Charging now", d.active_sessions, `${d.today_sessions} sessions started today`, "bolt")}${stat("Upcoming reservations", d.reservations, `${d.cancellations} cancellations recorded`, "calendar")}${stat("Collected revenue", d.revenue.toFixed(2), `SAR ${d.outstanding.toFixed(2)} outstanding`, "wallet", "SAR")}</div><div class="grid-2"><section class="panel"><div class="section-head"><h2>Charger availability</h2>${btn("Manage network", "navigate", "stations", "ghost small")}</div><div class="network-grid">${[
      ["Available", d.available],
      ["Occupied", d.occupied],
      ["Reserved", d.reserved],
      ["Out of service", d.out_of_service],
    ]
      .map(([l, v]) => `<div><strong>${v}</strong><small>${l}</small></div>`)
      .join(
        "",
      )}</div><div class="tip">Physical charger status and future booking windows are stored separately, keeping availability accurate.</div></section><section class="panel"><div class="section-head"><h2>Recent network activity</h2>${btn("View log", "navigate", "audit", "ghost small")}</div><div class="timeline">${
      d.recent
        .slice(0, 4)
        .map(
          (r) =>
            `<div class="timeline-item"><div class="avatar">${icon("bolt")}</div><div><strong>${E(r.action.replaceAll(".", " ").replaceAll("_", " "))}</strong><small>${E(r.entity)} · ${dt(r.created_at)}</small></div></div>`,
        )
        .join("") || '<p class="sub">New network activity appears here.</p>'
    }</div></section></div><section class="panel" style="margin-top:22px"><div class="section-head"><h2>Active charging sessions</h2></div>${table(
      ["Driver", "Station", "Energy", "Running cost", "Action"],
      d.sessions.map((s) =>
        row([
          E(s.user_name),
          `${E(s.station_name)}<small>${E(s.charger_label)}</small>`,
          `${s.energy.toFixed(3)} kWh`,
          money(s.cost / 100),
          btn("Stop session", "admin-stop", s.id, "small"),
        ]),
      ),
    )}</section>${
      d.review.length
        ? `<section class="panel" style="margin-top:22px"><h2>Reservations needing review</h2>${table(
            ["Reservation", "Driver", "Charger", "Action"],
            d.review.map((r) =>
              row([
                shortId(r),
                E(r.user_name),
                E(r.charger_label),
                btn("Cancel without fee", "admin-cancel", r.id, "small"),
              ]),
            ),
          )}</section>`
        : ""
    }${
      S.disputes.length
        ? `<section class="panel" style="margin-top:22px"><h2>Payment disputes</h2>${table(
            ["Session", "Driver", "Amount", "Action"],
            S.disputes.map((s) =>
              row([
                shortId(s),
                E(s.user_name),
                money(s.cost / 100),
                btn("Review & resolve", "resolve-dispute", s.id, "small"),
              ]),
            ),
          )}</section>`
        : ""
    }`
  );
}
function manageStations() {
  return (
    heading(
      "Stations & chargers",
      "Keep station details, equipment, and tariffs accurate.",
      btn(icon("plus") + " Add station", "edit-station", "", "primary"),
      "NETWORK MANAGEMENT",
    ) +
    `<div class="stack">${
      S.stations
        .map(
          (s) =>
            `<section class="panel"><div class="between"><div><div class="flex"><h2 style="margin:0">${E(s.name)}</h2>${status(s.active ? "active" : "suspended")}</div><p class="sub" style="margin:8px 0">${E(s.address)} · ${E(s.hours)}</p></div><div class="flex">${btn("Edit", "edit-station", s.id, "small")}${btn(icon("plus") + " Charger", "edit-charger", "station-" + s.id, "small primary")}</div></div>${table(
              ["Charger", "Specification", "Tariff / kWh", "Status", "Actions"],
              s.chargers.map((c) =>
                row([
                  `${E(c.label)}<small>${E(c.sensor_id)}</small>`,
                  `${E(c.connector)} · ${E(c.power_type)} · ${c.power} kW`,
                  money(c.price_sar),
                  status(c.status) +
                    (!c.active ? "<small>Deactivated</small>" : ""),
                  btn("Edit", "edit-charger", c.id, "small") +
                    btn("Status", "status", c.id, "small"),
                ]),
              ),
            )}</section>`,
        )
        .join("") ||
      empty(
        "No stations registered",
        "Create your first station to set up its chargers.",
      )
    }</div><section class="panel" style="margin-top:22px"><h2>Other EV locations (${S.realStations.length})</h2><p class="sub">The same reference directory shown on the driver map. These locations are not connected to the simulator; live availability, tariffs and reservations are not provided.</p>${table(["Location", "City / operator", "Connectors", "Map"], S.realStations.map(r => row([E(r.name), E(r.city) + " / " + E(r.operator), E(r.sockets), directionsLink(r)])))}</section>`
  );
}
function users() {
  return (
    heading(
      "Driver accounts",
      "Review accounts and control access to the network.",
      "",
      "ACCOUNT MANAGEMENT",
    ) +
    `<div class="panel">${table(
      ["Name", "Contact details", "Role", "Status", "No-shows", "Actions"],
      S.users.map((u) =>
        row([
          E(u.name),
          `${E(u.email)}<small>${E(u.phone)}</small>`,
          E(u.role),
          status(u.status),
          `${u.no_shows}${u.suspended_until > S.data.now ? `<small>Paused until ${dt(u.suspended_until)}</small>` : ""}`,
          u.role === "driver"
            ? btn("Manage", "manage-user", u.id, "small")
            : "—",
        ]),
      ),
    )}</div>`
  );
}
function reports() {
  const r = S.report;
  if (!r) return "";
  const max = Math.max(1, ...r.rows.map((x) => x.kwh));
  return (
    heading(
      "Usage & revenue reports",
      "Understand charger utilization and network performance.",
      `<a class="btn" href="/api/admin/report?period=${S.period}&format=pdf" download>${icon("down")} Export PDF</a>`,
      "NETWORK INSIGHTS",
    ) +
    `<div class="between" style="margin-bottom:22px"><div class="tabs">${[
      ["daily", "Daily"],
      ["weekly", "Weekly"],
      ["monthly", "Monthly"],
    ]
      .map(
        ([id, l]) =>
          `<button data-action="period" data-id="${id}" class="${id === S.period ? "active" : ""}">${l}</button>`,
      )
      .join(
        "",
      )}</div><span class="mini-label">${dt(r.start)} — ${dt(r.end)}</span></div><div class="stats" style="grid-template-columns:repeat(3,1fr)">${stat("Sessions in period", r.totals.sessions, "Includes sessions crossing period boundaries", "bolt")}${stat("Energy delivered", r.totals.kwh.toFixed(2), "Time-prorated at report boundaries", "leaf", "kWh")}${stat("Collected revenue", r.totals.revenue.toFixed(2), "Successful payments only", "wallet", "SAR")}</div><section class="panel" style="margin-bottom:22px"><h2>Energy by charger</h2>${
      r.rows
        .filter((x) => x.kwh > 0)
        .map(
          (x) =>
            `<div class="bar-row"><span>${E(x.station)}<br><small>${E(x.charger)}</small></span><div class="bar-track"><div class="bar-fill" style="width:${(x.kwh / max) * 100}%"></div></div><strong>${x.kwh} kWh</strong></div>`,
        )
        .join("") || '<p class="sub">No delivered energy in this period.</p>'
    }</section><section class="panel">${table(
      [
        "Station",
        "Charger",
        "Sessions",
        "Energy",
        "Occupied hours",
        "Utilization",
        "Revenue",
      ],
      r.rows.map((x) =>
        row([
          E(x.station),
          E(x.charger),
          x.sessions,
          x.kwh.toFixed(3) + " kWh",
          x.hours,
          x.utilization.toFixed(2) + "%",
          money(x.revenue),
        ]),
      ),
    )}</section><p class="footer">${E(r.definition)}</p>`
  );
}
function simulator() {
  const chargers = S.stations.flatMap((s) =>
    s.chargers.map((c) => ({ ...c, station_name: s.name })),
  );
  return (
    heading(
      "IoT simulator",
      "Test status transitions, heartbeats, and lock acknowledgements.",
      btn(icon("refresh") + " Refresh", "refresh"),
      "SIMULATED CHARGER NETWORK",
    ) +
    `<div class="notice">Hardware and the topic broker are simulated in this process. No physical chargers are connected. Manual “Out of service” overrides sensor availability.</div>${S.data.prototype ? `<div class="panel between" style="margin-bottom:22px"><div><h2>Simulation clock</h2><p class="sub" style="margin:0">${dt(S.data.now)} · Riyadh. Advancing time updates all bookings and charging sessions.</p></div><div class="flex">${btn("+ 5 min", "advance", "5", "small")}${btn("+ 16 min", "advance", "16", "small")}${btn("+ 1 hour", "advance", "60", "primary small")}</div></div>` : ""}<div class="panel">${table(
      [
        "Station / charger",
        "Physical state",
        "Heartbeat",
        "Lock ACK",
        "Actions",
      ],
      chargers.map((c) =>
        row([
          `${E(c.station_name)}<small>${E(c.label)} · ${E(c.sensor_id)}</small>`,
          status(c.status),
          `<span class="status ${c.online ? "available" : "out_of_service"}">${c.online ? "Online" : "Offline"}</span>`,
          c.lock_ack ? "Enabled" : "Disabled",
          btn("Controls", "status", c.id, "small") +
            btn("Telemetry", "telemetry", c.id, "small") +
            btn("Maintenance", "maintenance", c.id, "small"),
        ]),
      ),
    )}</div><div class="panel" style="margin-top:22px"><h2>Recent topic messages</h2>${table(
      ["Topic", "Payload"],
      S.events
        .slice(0, 14)
        .map((e) =>
          row([
            `<span class="mono">${E(e.topic)}</span>`,
            `<span class="mono">${E(JSON.stringify(e.payload))}</span>`,
          ]),
        ),
    )}</div>`
  );
}
function backups() {
  return (
    heading(
      "Backup & restore",
      "Keep a recoverable copy of the complete system database.",
      btn(icon("plus") + " Create backup", "create-backup", "", "primary"),
      "SYSTEM RECOVERY",
    ) +
    `<div class="notice">An automatic backup runs daily while the server is running. Restoring creates a safety backup, validates the selected database, and signs everyone out.</div><div class="panel">${table(
      ["Backup", "Created", "Size", "Actions"],
      S.backups.map((b) =>
        row([
          E(b.name),
          dt(b.created_at),
          Math.round(b.size / 1024) + " KB",
          `<a class="btn small" href="/api/admin/backups/${E(b.name)}" download>${icon("down")}Record PDF</a>` +
            btn("Restore", "restore", b.name, "small"),
        ]),
      ),
    )}</div>`
  );
}
function audit() {
  return (
    heading(
      "Activity log",
      "Changes to stations, bookings, sessions, and system data.",
      `<a class="btn" href="/api/admin/audit/export" download>${icon("down")} Export PDF</a>`,
      "SYSTEM HISTORY",
    ) +
    `<div class="panel">${table(
      ["Time", "Action", "Entity", "Actor", "Details"],
      S.audit.map((a) =>
        row([
          dt(a.created_at),
          E(a.action),
          E(a.entity),
          a.actor_id ?? "System",
          `<span class="mono">${E(a.detail)}</span>`,
        ]),
      ),
    )}</div>`
  );
}
function findCharger(cid) {
  for (const station of [...S.bookingStations, ...S.stations]) {
    const charger = (station.booking_chargers || station.chargers).find((c) => c.id === Number(cid));
    if (charger)
      return { ...charger, station_name: station.name, station_id: station.id };
  }
  return null;
}
function stationDialog(sid) {
  const s = S.stations.find((s) => s.id === Number(sid));
  if (!s) return;
  S.selected = s.id;
  dialog(
    E(s.name),
    E(s.address),
    `<div class="summary-grid"><div><div class="label">Opening hours (Riyadh)</div><div class="value">${E(s.hours)}</div></div><div><div class="label">Distance</div><div class="value">${s.distance} km · ~${s.travel_minutes} min</div></div></div><p class="sub">${E(s.amenities.replaceAll(",", " · "))}</p>${s.chargers
      .filter((c) => c.active)
      .map(
        (c) =>
          `<div class="charger-row"><div><h3>${E(c.label)} <span class="tag">${E(c.connector)} · ${E(c.power_type)}</span></h3><small>${c.power} kW · ${money(c.price_sar)}/kWh</small><div>${status(c.status)}${c.expected_free ? ` <small>Expected free ${time(c.expected_free)}</small>` : ""}</div>${
            c.booked.length
              ? `<div class="booking-windows">Booked intervals (Riyadh):<br>${c.booked
                  .slice(0, 12)
                  .map((b) => `${dt(b.start_at)} — ${time(b.end_at)}`)
                  .join("<br>")}</div>`
              : '<div class="booking-windows">No upcoming reservations.</div>'
          }${c.maintenance.length ? `<div class="booking-windows">Maintenance: ${c.maintenance.map((m) => `${dt(m.start_at)} — ${dt(m.end_at)}`).join(", ")}</div>` : ""}</div><div class="stack" style="gap:6px">${["available", "reserved"].includes(c.status) ? btn("Reserve", "book", c.id, "primary small") : ""}${c.status === "available" ? btn("Charge now", "charge-now", c.id, "small") : ""}</div></div>`,
      )
      .join(
        "",
      )}<div class="form-actions"><a class="btn" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}">${icon("pin")} Get directions</a>${btn("Close", "close")}</div>`,
    { wide: true },
  );
}
function bookingDialog(cid, rid, now = false) {
  if (!S.data.vehicles.length) {
    toast("Add a vehicle before making a reservation.");
    return vehicleDialog();
  }
  const c = findCharger(cid);
  if (!c) return;
  const r = rid ? S.data.reservations.find((r) => r.id === rid) : null;
  const start =
    r?.start_at || Math.ceil((S.data.now + 5 * 60000) / 900000) * 900000;
  const station = [...S.bookingStations, ...S.stations].find((s) => s.id === c.station_id);
  const chargerOptions = (station.booking_chargers || station.chargers)
    .filter((c) => c.active)
    .map((c) => [
      c.id,
      `${c.label} · ${c.connector} · ${c.power_type} · ${money(c.price_sar)}/kWh`,
    ]);
  dialog(
    r ? "Modify reservation" : now ? "Charge now" : "Reserve a charger",
    `${E(c.station_name)} · ${E(c.label)}`,
    `<div class="form-grid">${select(
      "Vehicle",
      "vehicle_id",
      S.data.vehicles.map((v) => [
        v.id,
        `${v.name} · ${v.connector} / ${v.power_type}`,
      ]),
      r?.vehicle_id || S.filters.vehicle_id || S.data.vehicles.find(v => v.connector === c.connector && v.power_type === c.power_type)?.id || S.data.vehicles[0].id,
    )}${select("Charger", "charger_id", chargerOptions, c.id)}${!now ? field("Start time (your device time zone)", "start", local(start), "datetime-local", "required") : ""}${select(
      "Duration",
      "duration",
      [
        [30, "30 minutes"],
        [60, "1 hour"],
        [90, "1 hour 30 minutes"],
        [120, "2 hours"],
        [180, "3 hours"],
        [240, "4 hours"],
      ],
      r ? (r.end_at - r.start_at) / 60000 : 60,
    )}<input type="hidden" name="charge_now" value="${now ? "true" : "false"}"></div><div class="notice">${now ? "Starts immediately. Check in within 5 minutes." : "Reserve 30 minutes–4 hours, up to 7 days ahead. Check in within 15 minutes of start."}<br>Your tariff is fixed at booking. You can modify a confirmed reservation until check-in. All cancellations are free in this prototype.</div>${c.booked.length ? `<div class="booking-windows">Existing booked intervals:<br>${c.booked.map((b) => `${dt(b.start_at)} — ${time(b.end_at)}`).join("<br>")}</div>` : ""}`,
    {
      form: "booking",
      id: rid || "",
      submit: r ? "Update reservation" : "Confirm reservation",
    },
  );
  updateBookingCompatibility();
}
function directionsLink(location) {
  const lat = Number(location.station_lat ?? location.lat), lng = Number(location.station_lng ?? location.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  return `<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}">${icon("pin")} Open charger location</a>`;
}
function updateBookingCompatibility() {
  const form = document.querySelector('[data-form="booking"]'); if (!form) return;
  const vehicle = S.data.vehicles.find(v => String(v.id) === form.elements.vehicle_id.value);
  const chargerSelect = form.elements.charger_id, selected = chargerSelect.value;
  const current = findCharger(selected), stationId = Number(form.dataset.stationId) || current?.station_id, station = [...S.bookingStations, ...S.stations].find(s => s.id === stationId);
  form.dataset.stationId = stationId;
  if (!station || !vehicle) return;
  const compatible = (station.booking_chargers || station.chargers).filter(c => c.active && c.connector === vehicle.connector && c.power_type === vehicle.power_type);
  chargerSelect.innerHTML = compatible.length ? compatible.map(c => `<option value="${c.id}" ${String(c.id) === selected ? "selected" : ""}>${E(c.label)} · ${E(c.connector)} / ${E(c.power_type)} · ${money(c.price_sar)}/kWh</option>`).join("") : '<option value="">No compatible charger at this station</option>';
  form.querySelector('[type="submit"]').disabled = !compatible.length;
}
document.addEventListener('change', event => {
  if (event.target.matches('[data-form="booking"] [name="vehicle_id"]')) updateBookingCompatibility();
  if (event.target.matches('[data-form="search"] select, [data-form="search"] [type="checkbox"]')) event.target.form.requestSubmit();
  if (event.target.matches('[data-form="login"] [name="role"]')) S.authRole = event.target.value;
});

function notificationSettings() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  const message = S.pushStatus || (supported ? 'Get a reminder 10 minutes before your booking, including your check-in code, even when this page is closed.' : 'Device notifications need a supported browser and HTTPS. On iPhone, add ChargeSpot to your Home Screen and open it there.');
  return `<section class="panel reminder-settings"><div><h3>${icon("bell")} Reservation reminders</h3><p class="sub">${E(message)}</p>${supported ? '<p class="sub" style="margin-top:7px">Allow notifications on each device. On iPhone, open the app from your Home Screen.</p>' : ''}</div>${supported ? `<div class="actions">${btn("Enable on this device", "enable-push", "", "small primary")}${btn("Disable", "disable-push", "", "small")}</div>` : ''}</section>`;
}
async function enablePush() {
  // Request permission directly from this explicit user gesture (required on iOS).
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') { S.pushStatus = 'Notifications are blocked. Allow notifications in your browser settings to receive reminders.'; render(); return; }
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { publicKey } = await api('/push/config');
  const binary = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/'));
  const key = Uint8Array.from(binary, char => char.charCodeAt(0));
  const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('/push/subscription', 'POST', subscription.toJSON());
  S.pushStatus = 'Reminders are enabled on this device. Your check-in code will appear in the notification.';
  render(); toast('10-minute reservation reminders enabled.');
}
async function disablePush(silent = false) {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager?.getSubscription();
  if (subscription) { await api('/push/subscription', 'DELETE', { endpoint: subscription.endpoint }); await subscription.unsubscribe(); }
  S.pushStatus = 'Device reminders are disabled. Reservation updates remain in Notifications.';
  if (!silent) { render(); toast('Device reminders disabled.'); }
}

function vehicleDialog(vid) {
  const v = S.data.vehicles.find((v) => v.id === Number(vid)) || {};
  dialog(
    vid ? "Edit vehicle" : "Add a vehicle",
    "Match your vehicle to a compatible charger.",
    `<div class="form-grid">${field("Vehicle name", "name", v.name || "", "text", 'required placeholder="e.g. Hyundai IONIQ 5"')}${field("License plate", "plate", v.plate || "", "text", "required")}${select("Connector", "connector", ["CCS2", "Type 2", "CHAdeMO", "NACS"], v.connector || "CCS2")}${select("Charging power type", "power_type", ["DC", "AC"], v.power_type || "DC")}${field("Battery capacity (kWh)", "battery", v.battery || 77.4, "number", 'required min="1" max="300" step="0.1"')}</div>`,
    {
      form: "vehicle",
      id: vid || "",
      submit: vid ? "Save vehicle" : "Add vehicle",
    },
  );
}
function chargerStatusDialog(cid) {
  const c = findCharger(cid);
  dialog(
    `Charger ${E(c.label)}`,
    `${E(c.station_name)} · ${E(c.sensor_id)}`,
    `${status(c.status)}<p class="sub" style="margin-top:14px">Tariffs and future reservations remain separate from physical status.</p>${select(
      "Physical status",
      "status",
      [
        ["available", "Available"],
        ["occupied", "Occupied"],
        ["out_of_service", "Out of service"],
      ],
      c.physical_status,
    )}${check("Sensor online (automatic heartbeat)", "online", !!c.online)}${check("Acknowledge lock / unlock commands", "lock_ack", !!c.lock_ack)}${check("Charger active in catalogue", "active", !!c.active)}${check("Confirm cancellation of affected bookings if deactivating", "confirm")}<div class="notice warning">Taking a charger out of service cancels its confirmed bookings without a fee and ends its active session at the energy delivered.</div>`,
    { form: "status", id: cid },
  );
}
function paymentDialog(sid) {
  const session = S.data.sessions.find((s) => s.id === sid);
  if (!S.data.methods.length) {
    toast("Add a test payment method first.");
    return methodDialog();
  }
  dialog(
    "Complete simulated payment",
    `${E(session.station_name)} · ${E(sid)}`,
    `<div class="summary-grid"><div><div class="label">Delivered energy</div><div class="value">${session.energy.toFixed(3)} kWh</div></div><div><div class="label">Booked tariff</div><div class="value">${money(session.tariff / 100)}/kWh</div></div></div><h2 style="margin:22px 0">Total ${money(session.cost / 100)}</h2>${select(
      "Test method",
      "method_id",
      S.data.methods.map((m) => [
        m.id,
        `${m.label} · ${m.last4} · ${m.outcome}`,
      ]),
    )}<div class="notice">This payment is simulated. The same session can be successfully paid only once.</div>`,
    { form: "pay", id: sid, submit: "Confirm test payment" },
  );
}
function methodDialog() {
  dialog(
    "Add a test method",
    "Choose an outcome to test the payment workflow.",
    `${field("Method label", "label", "", "text", 'required placeholder="e.g. Demo Visa"')}${field("Last four test digits", "last4", "4242", "text", 'required pattern="[0-9]{4}" maxlength="4" inputmode="numeric"')}${select(
      "Simulated gateway outcome",
      "outcome",
      [
        ["success", "Payment succeeds"],
        ["declined", "Payment declined"],
        ["timeout", "Gateway timeout"],
      ],
    )}<div class="notice">Never enter a real card number or CVV.</div>`,
    { form: "method", submit: "Save test method" },
  );
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action,
    rid = button.dataset.id;
  try {
    if (action === "enable-push") return await enablePush();
    if (action === "disable-push") return await disablePush();
    if (action === "close") return modal.close();
    if (action === "map-ksa") {
      if (mapInstance) {
        const pts = S.realStations.map((r) => [r.lat, r.lng]);
        mapInstance.fitBounds(pts, { padding: [24, 24] });
        mapView = {
          center: mapInstance.getCenter(),
          zoom: mapInstance.getZoom(),
        };
      }
      return;
    }
    if (action === "map-me") {
      if (mapInstance) {
        mapInstance.setView([Number(S.filters.lat), Number(S.filters.lng)], 13);
        mapView = { center: mapInstance.getCenter(), zoom: 13 };
      }
      return;
    }
    if (action === "focus-real") {
      const r = S.realStations.find((x) => x.id === rid);
      if (r && !mapInstance) {
        const frame = document.querySelector("#stations-map iframe");
        if (frame) {
          frame.src =
            "https://www.openstreetmap.org/export/embed.html?bbox=" +
            [r.lng - 0.025, r.lat - 0.018, r.lng + 0.025, r.lat + 0.018].join(
              "%2C",
            ) +
            "&marker=" +
            r.lat +
            "%2C" +
            r.lng;
          frame.scrollIntoView();
        }
        return;
      }
      if (r && mapInstance) {
        mapInstance.setView([r.lat, r.lng], 15);
        mapView = { center: mapInstance.getCenter(), zoom: 15 };
        realMarkers.get(rid)?.openPopup();
      }
      return;
    }
    if (action === "auth-mode") {
      S.auth = rid;
      return renderAuth();
    }
    if (action === "demo") {
      S.auth = "login";
      S.authRole = rid;
      renderAuth();
      $("[name=email]").value = rid + "@chargespot.demo";
      $("[name=password]").value = rid === "admin" ? "Admin123!" : "Driver123!";
      return;
    }
    if (action === "navigate") {
      S.page = rid;
      if (S.user.role === "driver") render();
      await refresh();
      window.scrollTo(0, 0);
      return;
    }
    if (action === "logout") {
      await disablePush(true);
      await api("/auth/logout", "POST", {});
      refreshVersion++;
      S.user = null;
      S.data = null;
      S.filters.vehicle_id = null;
      S.auth = "login";
      S.page = "find";
      modal.close();
      return renderAuth();
    }
    if (action === "refresh") return await refresh();
    if (action === "recover" || action === "resend") {
      return dialog(
        action === "resend" ? "Resend verification" : "Reset your password",
        "Email delivery is simulated within this prototype.",
        field(
          "Email address",
          "email",
          S.user?.email || "",
          "email",
          "required",
        ),
        {
          form: action === "resend" ? "resend" : "recover",
          submit: "Prepare simulated email",
        },
      );
    }
    if (action === "verify") {
      const result = await api("/auth/verify", "POST", { token: rid });
      S.user = result.user;
      S.page = "vehicles";
      modal.close();
      await refresh();
      return toast("Account activated. Add your vehicle to get started.");
    }
    if (action === "reset-link")
      return dialog(
        "Choose a new password",
        "Use at least 8 characters, uppercase, lowercase, and a number.",
        `<input name="token" type="hidden" value="${E(rid)}">${field("New password", "password", "", "password", 'required minlength="8" autocomplete="new-password"')}`,
        { form: "reset", submit: "Change password" },
      );
    if (action === "station-detail") return stationDialog(rid);
    if (action === "book" || action === "charge-now")
      return bookingDialog(rid, null, action === "charge-now");
    if (action === "modify") {
      const r = S.data.reservations.find((r) => r.id === rid);
      return bookingDialog(r.charger_id, rid);
    }
    if (action === "vehicle") return vehicleDialog(rid);
    if (action === "payment-method") return methodDialog();
    if (action === "remove-vehicle" || action === "remove-method")
      return dialog(
        "Remove this item?",
        "Records linked to booking history are retained.",
        '<p class="sub">Confirm that you want to remove this saved item.</p>',
        { form: action, id: rid, submit: "Remove" },
      );
    if (action === "reservation-detail") {
      const r = S.data.reservations.find((r) => r.id === rid);
      return dialog(
        "Reservation confirmed",
        `${E(r.station_name)} · ${E(r.charger_label)}`,
        `<div class="notice">${E(r.id)} · ${dt(r.start_at)} — ${time(r.end_at)}</div><p class="mini-label">YOUR CHECK-IN CODE</p><div class="code">${E(r.code)}</div><div class="summary-grid"><div><div class="label">Vehicle</div><div class="value">${E(r.vehicle_name)}</div></div><div><div class="label">Fixed tariff</div><div class="value">${money(r.tariff / 100)}/kWh</div></div></div><p class="sub">Check in at start time, within ${r.grace} minutes. Modify any confirmed reservation before check-in. Cancellations are free.</p><div class="form-actions">${directionsLink(r)}${btn("Close", "close")}${btn("Check in", "checkin", r.id, "primary")}</div>`,
      );
    }
    if (action === "cancel-booking")
      return dialog(
        "Cancel this reservation?",
        "The charger becomes available for other drivers.",
        '<div class="notice">Cancellation fee: SAR 0.00. No payment will be taken.</div>',
        { form: "cancel-booking", id: rid, submit: "Cancel reservation" },
      );
    if (action === "checkin") {
      const r = S.data.reservations.find((r) => r.id === rid);
      const vehicle = S.data.vehicles.find((v) => v.id === r.vehicle_id);
      const station = S.stations.find((s) => s.id === r.station_id);
      return dialog(
        "Check in & start charging",
        `${E(r.station_name)} · ${E(r.charger_label)}`,
        `${field("Check-in code", "code", "", "text", 'required minlength="6" maxlength="6" inputmode="numeric" placeholder="Your 6-digit reservation code"')}${select(
          "Charger you are standing at",
          "charger_id",
          (station?.chargers || []).map((c) => [c.id, c.label]),
          r.charger_id,
        )}${field("Target energy to add (kWh)", "target", (vehicle?.battery * 0.8 || 40).toFixed(1), "number", `required min="0.1" max="${vehicle?.battery || 300}" step="0.1"`)}${check("My vehicle is plugged into this charger.", "plugged")}<div class="notice">Check-in opens at ${time(r.start_at)} and closes after ${r.grace} minutes. The simulated charger must acknowledge unlock.</div>`,
        { form: "checkin", id: rid, submit: "Start charging" },
      );
    }
    if (action === "stop" || action === "admin-stop")
      return dialog(
        "Stop charging?",
        "Only delivered energy will be billed.",
        '<p class="sub">The session will close and release the charger.</p>',
        { form: action, id: rid, submit: "Stop session" },
      );
    if (action === "extend") {
      const s = S.data.sessions.find((x) => x.id === rid);
      return dialog(
        "Extend your session",
        "Your original tariff is kept if the next window is free.",
        field(
          "New end time (device time zone)",
          "end",
          local(s.planned_end + 30 * 60000),
          "datetime-local",
          "required",
        ),
        { form: "extend", id: rid, submit: "Extend session" },
      );
    }
    if (action === "pay") return paymentDialog(rid);
    if (action === "dispute")
      return dialog(
        "Dispute a payment",
        "An administrator can review the amount before you pay.",
        '<label>Reason<textarea name="reason" required minlength="5"></textarea></label>',
        { form: "dispute", id: rid, submit: "Request review" },
      );
    if (action === "read-notifications") {
      await api("/notifications/read", "POST", {});
      await refresh();
      return;
    }
    if (action === "manual-location")
      return dialog(
        "Choose your search location",
        "Search an address, use coordinates, or choose a Riyadh destination.",
        `<label>Address or landmark<input name="address" placeholder="e.g. KAFD, Riyadh Park, or Imam University"></label><div class="form-grid">${field("Latitude", "lat", S.filters.lat, "number", 'required step="any" min="-90" max="90"')}${field("Longitude", "lng", S.filters.lng, "number", 'required step="any" min="-180" max="180"')}</div><div class="field-help">An address is looked up first. Leave it blank to use the coordinates.</div>`,
        { form: "location", submit: "Use this location" },
      );
    if (action === "location") {
      if (!navigator.geolocation)
        return toast(
          "Location access is unavailable. Choose a location manually.",
          true,
        );
      button.disabled = true;
      navigator.geolocation.getCurrentPosition(
        async (p) => {
          S.filters.lat = p.coords.latitude;
          S.filters.lng = p.coords.longitude;
          S.selected = null;
          await refresh();
          toast("Searching near your device location.");
        },
        () => {
          button.disabled = false;
          toast(
            "Location denied. Use Change location to select an address or coordinates.",
            true,
          );
        },
        { timeout: 8000 },
      );
      return;
    }
    if (action === "edit-station") {
      const s = S.stations.find((s) => s.id === Number(rid)) || {
        active: 1,
        hours: "00:00-24:00",
        lat: 24.766,
        lng: 46.643,
      };
      return dialog(
        rid ? "Edit station" : "Add a station",
        "Coordinates are used for station search and map placement.",
        `<div class="form-grid">${field("Station name", "name", s.name || "", "text", "required")}${field("Address", "address", s.address || "", "text", "required")}${field("Latitude", "lat", s.lat, "number", 'required step="any" min="-90" max="90"')}${field("Longitude", "lng", s.lng, "number", 'required step="any" min="-180" max="180"')}${field("Opening hours (Riyadh)", "hours", s.hours, "text", 'required placeholder="00:00-24:00"')}${field("Amenities (comma separated)", "amenities", s.amenities || "")}</div>${check("Station active", "active", !!s.active)}${check("Confirm cancellation of affected reservations if deactivating", "confirm")}`,
        {
          form: "station",
          id: rid || "",
          submit: rid ? "Save station" : "Create station",
        },
      );
    }
    if (action === "edit-charger") {
      let c = rid.startsWith("station-")
        ? {
            station_id: Number(rid.slice(8)),
            connector: "CCS2",
            power_type: "DC",
            power: 50,
            price_sar: 0.85,
          }
        : findCharger(rid);
      const edit = !!c.id;
      return dialog(
        edit ? "Edit charger" : "Register a charger",
        "New chargers stay out of service until the first simulated heartbeat.",
        `<div class="form-grid">${select(
          "Station",
          "station_id",
          S.stations.map((s) => [s.id, s.name]),
          c.station_id,
        )}${field("Charger identifier", "label", c.label || "", "text", "required")}${select("Connector", "connector", ["CCS2", "Type 2", "CHAdeMO", "NACS"], c.connector)}${select("Power type", "power_type", ["DC", "AC"], c.power_type)}${field("Power rating (kW)", "power", c.power, "number", 'required min="1" max="500" step="any"')}${field("Price (SAR per kWh)", "price_sar", c.price_sar, "number", 'required min="0" max="100" step="0.01"')}${field("Sensor identifier", "sensor_id", c.sensor_id || "", "text", "required")}</div><div class="notice">Tariff changes apply to new bookings. Existing bookings keep their recorded tariff.</div>`,
        {
          form: "charger",
          id: edit ? c.id : "",
          submit: edit ? "Save charger" : "Register charger",
        },
      );
    }
    if (action === "status") return chargerStatusDialog(rid);
    if (action === "telemetry") {
      const c = findCharger(rid);
      return dialog(
        "Publish sensor telemetry",
        `${E(c.sensor_id)} · ${E(c.label)}`,
        `${field("Authenticated sensor identifier", "sensor_id", c.sensor_id, "text", "required")}${select(
          "Sensor status",
          "status",
          [
            ["available", "Available / unplugged"],
            ["occupied", "Occupied / plugged in"],
            ["out_of_service", "Fault detected"],
          ],
          c.physical_status,
        )}${field("Cumulative meter reading (kWh)", "meter", c.meter, "number", `required min="${c.meter}" step="0.001"`)}<div class="notice">Readings must be monotonic. A physical fault cancels future bookings and ends a current session at the reported meter reading.</div>`,
        { form: "telemetry", id: rid, submit: "Publish telemetry" },
      );
    }
    if (action === "maintenance")
      return dialog(
        "Schedule charger maintenance",
        "Overlapping future reservations are cancelled without a fee.",
        `${field("Start (device time zone)", "start", local(S.data.now + 3600000), "datetime-local", "required")}${field("End (device time zone)", "end", local(S.data.now + 7200000), "datetime-local", "required")}${field("Reason", "reason", "", "text", 'required minlength="3"')}${check("Confirm cancellation of affected bookings", "confirm")}`,
        { form: "maintenance", id: rid, submit: "Schedule maintenance" },
      );
    if (action === "advance") {
      await api("/admin/advance", "POST", { minutes: Number(rid) });
      await refresh();
      return toast(`Simulation advanced ${rid} minutes.`);
    }
    if (action === "manage-user") {
      const u = S.users.find((u) => u.id === Number(rid));
      return dialog(
        "Manage driver account",
        `${E(u.name)} · ${E(u.email)}`,
        `${select(
          "Account status",
          "status",
          [
            ["active", "Active"],
            ["suspended", "Suspended"],
          ],
          u.status,
        )}${field("Reason (required for suspension)", "reason", u.reason)}${check("Reset no-show counter and booking suspension", "reset_no_shows")}<div class="notice">Suspending an account revokes its sign-in sessions and cancels its confirmed reservations.</div>`,
        { form: "manage-user", id: rid },
      );
    }
    if (action === "period") {
      S.period = rid;
      return await refresh();
    }
    if (action === "create-backup") {
      await api("/admin/backups", "POST", {});
      await refresh();
      return toast("Backup created.");
    }
    if (action === "restore")
      return dialog(
        "Restore this backup?",
        E(rid),
        `<div class="notice warning">Current data will be replaced with the selected backup. A safety copy is created first. All users will be signed out.</div>${field("Type RESTORE to confirm", "confirm", "", "text", 'required pattern="RESTORE"')}`,
        { form: "restore", id: rid, submit: "Restore backup" },
      );
    if (action === "admin-cancel")
      return dialog(
        "Cancel reservation without a fee",
        E(rid),
        field(
          "Operational reason",
          "reason",
          "",
          "text",
          'required minlength="3"',
        ),
        { form: "admin-cancel", id: rid, submit: "Cancel reservation" },
      );
    if (action === "resolve-dispute")
      return dialog(
        "Review payment dispute",
        E(rid),
        `<p class="sub">Review the activity log for the driver’s explanation, then enter your resolution. The original amount stays due.</p>${field("Resolution", "reason", "", "text", 'required minlength="3"')}`,
        { form: "resolve-dispute", id: rid, submit: "Resolve dispute" },
      );
  } catch (e) {
    toast(e.message, true);
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  const type = form.dataset.form,
    rid = form.dataset.id,
    b = formData(form),
    submit = form.querySelector("button[type=submit]"),
    err = form.querySelector(".form-error");
  if (submit) submit.disabled = true;
  if (err) err.textContent = "";
  try {
    if (type === "login") {
      const r = await api("/auth/login", "POST", b);
      S.user = r.user;
      S.page = r.user.role === "admin" ? "overview" : "find";
      await refresh();
      return;
    }
    if (type === "register") {
      const r = await api("/auth/register", "POST", b);
      return dialog(
        "Verify your account",
        "Simulated email delivery",
        `<div class="notice">${E(r.message)}</div><div class="form-actions">${btn("Open verification link", "verify", r.verificationToken, "primary")}</div>`,
      );
    }
    if (type === "recover" || type === "resend") {
      const r = await api(
        type === "resend" ? "/auth/resend" : "/auth/recover",
        "POST",
        b,
      );
      return dialog(
        "Simulated email",
        E(r.message),
        `${r.deliveryToken ? `<div class="notice">Prototype mail is shown here for testing. No email was sent externally.</div><div class="form-actions">${btn(type === "resend" ? "Verify account" : "Open reset link", type === "resend" ? "verify" : "reset-link", r.deliveryToken, "primary")}</div>` : '<p class="sub">Check the address and try again if needed.</p>'}`,
      );
    }
    if (type === "reset") {
      const r = await api("/auth/reset", "POST", b);
      S.user = null;
      S.data = null;
      modal.close();
      render();
      return toast(r.message);
    }
    if (type === "search") {
      S.filters = { ...S.filters, ...b };
      await refresh();
      return;
    }
    if (type === "location") {
      if (b.address.trim()) {
        const results = await api(
          "/geocode?q=" + encodeURIComponent(b.address),
        );
        if (!results.length)
          throw new Error(
            "No matching address. Try a listed landmark or manual coordinates.",
          );
        S.filters.lat = results[0].lat;
        S.filters.lng = results[0].lng;
      } else {
        S.filters.lat = Number(b.lat);
        S.filters.lng = Number(b.lng);
      }
      S.filters.q = "";
      S.selected = null;
      modal.close();
      await refresh();
      return;
    }
    if (type === "profile") {
      await api("/profile", "PUT", b);
      await refresh();
      return toast("Profile updated.");
    }
    if (type === "vehicle")
      await api("/vehicles" + (rid ? "/" + rid : ""), rid ? "PUT" : "POST", b);
    else if (type === "method") await api("/methods", "POST", b);
    else if (type === "remove-vehicle")
      await api("/vehicles/" + rid, "DELETE", {});
    else if (type === "remove-method")
      await api("/methods/" + rid, "DELETE", {});
    else if (type === "booking") {
      const isNow = b.charge_now === "true",
        original = rid ? S.data.reservations.find(r => r.id === rid) : null,
        start = original && b.start === local(original.start_at) ? original.start_at : new Date(b.start).getTime();
      const result = await api(
        "/reservations" + (rid ? "/" + rid : ""),
        rid ? "PUT" : "POST",
        {
          charger_id: Number(b.charger_id),
          vehicle_id: Number(b.vehicle_id),
          start_at: start,
          end_at: start + Number(b.duration) * 60000,
          charge_now: isNow,
          duration: Number(b.duration),
        },
      );
      S.page = "reservations";
      await refresh();
      const r = S.data.reservations.find((r) => r.id === result.id);
      return dialog(
        rid ? "Reservation updated" : "Your spot is reserved",
        `${E(r.station_name)} · ${E(r.charger_label)}`,
        `<div class="notice">${dt(r.start_at)} — ${time(r.end_at)} · ${money(r.tariff / 100)}/kWh</div><p class="mini-label">YOUR CHECK-IN CODE</p><div class="code">${E(r.code)}</div><p class="sub">Reservation ${E(r.id)}. Check in within ${r.grace} minutes of start. Save this code for arrival.</p><div class="form-actions">${directionsLink(r)}${btn("Done", "close")}${btn("Check in", "checkin", r.id, "primary")}</div>`,
      );
    } else if (type === "cancel-booking")
      await api("/reservations/" + rid + "/cancel", "POST", {});
    else if (type === "checkin") {
      await api("/reservations/" + rid + "/checkin", "POST", {
        ...b,
        charger_id: Number(b.charger_id),
        target: Number(b.target),
      });
      S.page = "charging";
    } else if (type === "stop") {
      await api("/sessions/" + rid + "/stop", "POST", {});
      S.page = "history";
    } else if (type === "extend")
      await api("/sessions/" + rid + "/extend", "POST", {
        end_at: new Date(b.end).getTime(),
      });
    else if (type === "pay") {
      const r = await api("/sessions/" + rid + "/pay", "POST", b);
      if (r.status !== "paid") {
        await refresh(false);
        throw new Error(
          r.status === "declined"
            ? "Test payment declined. Choose a successful test method to retry."
            : "Simulated gateway timeout. Nothing was charged. Choose another test method.",
        );
      }
      await refresh();
      return dialog(
        "Payment confirmed",
        "No real money was transferred.",
        `<h2>${money(r.amount / 100)}</h2><p class="sub">Receipt ${E(r.id)}</p><div class="form-actions"><a class="btn primary" href="/api/receipts/${E(r.id)}" download>${icon("down")} Download receipt PDF</a>${btn("Done", "close")}</div>`,
      );
    } else if (type === "dispute")
      await api("/sessions/" + rid + "/dispute", "POST", b);
    else if (type === "station")
      await api(
        "/admin/stations" + (rid ? "/" + rid : ""),
        rid ? "PUT" : "POST",
        b,
      );
    else if (type === "charger")
      await api(
        "/admin/chargers" + (rid ? "/" + rid : ""),
        rid ? "PUT" : "POST",
        b,
      );
    else if (type === "status")
      await api("/admin/chargers/" + rid + "/status", "PUT", b);
    else if (type === "telemetry")
      await api("/admin/chargers/" + rid + "/telemetry", "PUT", {
        ...b,
        timestamp: S.data.now,
      });
    else if (type === "maintenance")
      await api("/admin/maintenance", "POST", {
        ...b,
        charger_id: Number(rid),
        start_at: new Date(b.start).getTime(),
        end_at: new Date(b.end).getTime(),
      });
    else if (type === "manage-user") await api("/admin/users/" + rid, "PUT", b);
    else if (type === "restore") {
      await api("/admin/restore", "POST", { ...b, name: rid });
      modal.close();
      S.user = null;
      S.page = "find";
      render();
      return toast("Backup restored. Sign in again.");
    } else if (type === "admin-cancel")
      await api("/admin/reservations/" + rid + "/cancel", "POST", b);
    else if (type === "admin-stop")
      await api("/admin/sessions/" + rid + "/stop", "POST", {});
    else if (type === "resolve-dispute")
      await api("/admin/sessions/" + rid + "/resolve", "POST", b);
    modal.close();
    await refresh();
    toast("Changes saved.");
  } catch (e) {
    if (err) err.textContent = e.message;
    else toast(e.message, true);
  } finally {
    if (submit) submit.disabled = false;
  }
});

modal.addEventListener("click", (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      modal.close();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") modal.close();
});
try {
  await refresh();
} catch (e) {
  if (S.user) toast(e.message, true);
  else renderAuth();
}
setInterval(async () => {
  if (
    !S.user ||
    refreshing ||
    document.hidden ||
    modal.open ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
  )
    return;
  try {
    await refresh();
  } catch (e) {
    toast(e.message, true);
  }
}, 15000);
