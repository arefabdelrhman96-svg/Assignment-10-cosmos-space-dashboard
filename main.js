/* =====================================================
   COSMOS – Space Dashboard
   APIs:
   1) NASA APOD              https://api.nasa.gov/planetary/apod
   2) SpaceDevs Launches     https://ll.thespacedevs.com/2.2.0/launch/upcoming/
   3) Solar System OpenData  https://api.le-systeme-solaire.net/rest/bodies
   Docs: https://tinyurl.com/cosmos-docs  (Postman collection)
   ===================================================== */

/* ================= CONFIG (غيّر من هنا فقط) ================= */
const NASA_KEY = "m6ng7cG8ng8wfMDKJ9DrmhNgQRjf7bk7NTj7GPmD"; // اعمل key مجاني من https://api.nasa.gov (DEMO_KEY محدود جدًا)

// كل API ليه قائمة مصادر: لو الأول فشل بيجرب اللي بعده تلقائيًا.
// لو الـ Docs فيها Base URL مختلف/Proxy، حطه هنا في أول القائمة.
const APOD_SOURCES = (date) => [
  `https://api.nasa.gov/planetary/apod?api_key=${NASA_KEY}&date=${date}`,
];
const LAUNCH_SOURCES = [
  "https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=10&mode=detailed",
  "https://lldev.thespacedevs.com/2.2.0/launch/upcoming/?limit=10&mode=detailed", // نسخة تجريبية (بدون حد صارم)
];
const PLANETS_API = "https://api.le-systeme-solaire.net/rest/bodies?filter[]=isPlanet,eq,true";
const PLANETS_SOURCES = [
  PLANETS_API,
  // Proxy احتياطي لو حصلت مشكلة CORS. لو الـ Docs فيها Proxy خاص بيكم استبدله هنا:
  "https://api.allorigins.win/raw?url=" + encodeURIComponent(PLANETS_API),
];

/* ================= IMAGE SLOTS (أماكن الصور) =================
   كل الصور في assets/images/ — غيّر الاسم هنا لو عايز صورة تانية */
const IMG = {
  planet: (key) => `./assets/images/${key}.png`,
  apodPlaceholder: "./assets/images/placeholder.webp",
  launchPlaceholder: "./assets/images/launch-placeholder.png",
  favicon: "./assets/images/favicon.png",
};

/* ================= HELPERS ================= */
const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const el = $(id); if (el) el.textContent = v ?? "N/A"; };
const fmt = (n, d = 2) => (n == null || isNaN(n) ? "N/A" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d }));
const pad2 = (n) => String(n).padStart(2, "0");
const isoOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; // تاريخ محلي (مش UTC)
const todayISO = () => isoOf(new Date());
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* fetch بـ timeout + رسالة خطأ واضحة */
async function getJSON(url, timeout = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try { const j = await r.json(); msg = j?.msg || j?.error?.message || j?.detail || msg; } catch (_) {}
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return await r.json();
  } catch (e) {
    if (e.name === "AbortError") throw new Error("Request timed out");
    throw e;
  } finally { clearTimeout(t); }
}

/* كاش في localStorage (بيحمي من الـ rate-limit ويشتغل لو النت وقع) */
const cache = {
  get(key, ttl) {
    try {
      const o = JSON.parse(localStorage.getItem(key) || "null");
      if (!o) return null;
      return { data: o.data, fresh: Date.now() - o.t < ttl };
    } catch (_) { return null; }
  },
  set(key, data) { try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), data })); } catch (_) {} },
};

/* بيجرب المصادر واحد ورا التاني. لو كله فشل بيرجّع آخر كاش (حتى لو قديم). */
async function fetchWithFallback(sources, { cacheKey, ttl = 0 } = {}) {
  const c = cacheKey ? cache.get(cacheKey, ttl) : null;
  if (c && c.fresh) return c.data;
  let lastErr;
  for (const url of sources) {
    try {
      const data = await getJSON(url);
      if (cacheKey) cache.set(cacheKey, data);
      return data;
    } catch (e) {
      lastErr = e;
      console.warn("API source failed:", url, e.message);
      if (e.status === 400 || e.status === 404) break; // خطأ في الطلب نفسه، مفيش فايدة من المصدر التاني
    }
  }
  if (c) return c.data; // كاش قديم أفضل من شاشة فاضية
  throw lastErr || new Error("All sources failed");
}

/* ================= NAVIGATION ================= */
const sections = document.querySelectorAll(".app-section");
const navLinks = document.querySelectorAll(".nav-link-c");
let launchesLoaded = false, planetsLoaded = false;

function showSection(id) {
  sections.forEach((s) => s.classList.toggle("d-none", s.dataset.section !== id));
  navLinks.forEach((l) => l.classList.toggle("active", l.dataset.section === id));
  window.scrollTo({ top: 0 });
  if (id === "launches" && !launchesLoaded) loadLaunches();
  if (id === "planets" && !planetsLoaded) loadPlanets();
  const oc = bootstrap.Offcanvas.getInstance($("sidebar"));
  if (oc) oc.hide();
}
navLinks.forEach((l) => l.addEventListener("click", (e) => { e.preventDefault(); showSection(l.dataset.section); }));

/* ================= 1) TODAY IN SPACE (NASA APOD) ================= */
const apodInput = $("apod-date-input");
apodInput.max = todayISO();
apodInput.value = todayISO();

function prettyDate(iso) {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? "Invalid Date" : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}
function shiftDay(iso, delta) {
  const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + delta); return isoOf(d);
}

/* >>> IMAGE SLOT: صورة اليوم. بتبدأ بـ placeholder.webp وبترجع له لو الـ API فشل <<< */
function showApodPlaceholder(loading) {
  const img = $("apod-image");
  img.src = IMG.apodPlaceholder;
  img.classList.remove("d-none");
  $("apod-video").classList.add("d-none");
  $("apod-loading").classList.toggle("d-none", !loading);
  $("apod-box").classList.toggle("is-loading", loading);
}

function fillApod(data) {
  const nice = prettyDate(data.date);
  setText("apod-date", `Astronomy Picture of the Day - ${nice}`);
  setText("apod-title", data.title);
  $("apod-date-detail").innerHTML = `<i class="far fa-calendar me-2"></i>${nice}`;
  setText("apod-explanation", data.explanation);
  setText("apod-copyright", data.copyright ? `© ${data.copyright.replace(/\s+/g, " ").trim()}` : "Public Domain – NASA");
  setText("apod-date-info", nice);
  setText("apod-media-type", data.media_type === "video" ? "Video" : "Image");
  const img = $("apod-image"), vid = $("apod-video");
  $("apod-box").classList.remove("is-loading");
  $("apod-loading").classList.add("d-none");
  if (data.media_type === "video") {
    img.classList.add("d-none");
    vid.src = data.url; vid.classList.remove("d-none");
    $("apod-hd-link").href = data.url;
  } else {
    vid.classList.add("d-none"); vid.removeAttribute("src");
    img.onerror = () => { img.onerror = null; img.src = IMG.apodPlaceholder; };
    img.src = data.hdurl || data.url;
    img.classList.remove("d-none");
    $("apod-hd-link").href = data.hdurl || data.url;
  }
}

function apodError(msg) {
  showApodPlaceholder(false);
  setText("apod-title", "Couldn't load the image");
  setText("apod-explanation", msg);
  setText("apod-copyright", "");
  setText("apod-date-info", "—");
  setText("apod-media-type", "—");
  $("apod-hd-link").href = IMG.apodPlaceholder;
}

let apodReq = 0;
async function loadAPOD(date, allowFallback = false) {
  const my = ++apodReq;
  if (!date || isNaN(new Date(date + "T00:00:00"))) return apodError("Please choose a valid date.");
  if (date > todayISO()) return apodError("The date can't be in the future.");
  if (date < "1995-06-16") return apodError("APOD starts on June 16, 1995.");
  showApodPlaceholder(true);
  try {
    const data = await fetchWithFallback(APOD_SOURCES(date), { cacheKey: `cosmos:apod:${date}`, ttl: 24 * 3600e3 });
    if (my !== apodReq) return; // طلب أحدث بدأ
    fillApod(data);
  } catch (err) {
    if (my !== apodReq) return;
    // صورة اليوم ممكن ماتكونش نزلت لسه بتوقيت أمريكا -> جرّب امبارح تلقائيًا
    if (allowFallback) { apodInput.value = shiftDay(date, -1); return loadAPOD(apodInput.value, false); }
    const hint = err.status === 429 ? "NASA rate limit reached (DEMO_KEY). Add your own free key in index.js (NASA_KEY)." : err.message;
    apodError(hint);
  }
}
$("load-date-btn").addEventListener("click", () => loadAPOD(apodInput.value));
$("today-apod-btn").addEventListener("click", () => { apodInput.value = todayISO(); loadAPOD(todayISO(), true); });
apodInput.addEventListener("keydown", (e) => { if (e.key === "Enter") loadAPOD(apodInput.value); });

/* ================= 2) LAUNCHES (SpaceDevs) ================= */
const statusColor = (abbr) =>
  ({ Go: "success", TBC: "warning", TBD: "secondary", Success: "success", Failure: "danger", Hold: "warning" }[abbr] || "secondary");

function launchInfo(l) {
  const d = l.net ? new Date(l.net) : null;
  return {
    name: esc(l.name),
    status: esc(l.status?.abbrev || "TBD"),
    provider: esc(l.launch_service_provider?.name || "Unknown"),
    rocket: esc(l.rocket?.configuration?.name || "Unknown"),
    date: d ? d.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : "TBD",
    short: d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "TBD",
    time: d ? d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "TBD",
    pad: esc(l.pad?.location?.name || l.pad?.name || "Unknown"),
    country: esc(l.pad?.location?.country_code || "N/A"),
    desc: esc(l.mission?.description || "Details: TBD."),
    image: l.image || l.thumbnail_url || "",
    days: d ? Math.max(0, Math.ceil((d - Date.now()) / 864e5)) : null,
    url: l.url || "#",
  };
}

/* >>> IMAGE SLOT: صورة الرحلة. لو مفيش صورة أو فشلت بتظهر launch-placeholder.png <<< */
const launchImg = (src, cls = "") =>
  `<img src="${esc(src || IMG.launchPlaceholder)}" alt="Launch" loading="lazy" class="${cls}"
    onerror="this.onerror=null;this.src='${IMG.launchPlaceholder}'">`;

function renderFeatured(l) {
  const i = launchInfo(l);
  $("featured-launch").innerHTML = `
  <div class="card-c p-3 p-md-4">
    <div class="row g-4">
      <div class="col-12 col-lg-6 d-flex flex-column justify-content-between">
        <div>
          <div class="d-flex gap-2 mb-3 flex-wrap">
            <span class="badge rounded-pill text-bg-primary bg-opacity-25 text-primary px-3 py-2"><i class="fas fa-star me-1"></i>Featured Launch</span>
            <span class="badge rounded-pill text-bg-${statusColor(i.status)} bg-opacity-25 px-3 py-2">${i.status}</span>
          </div>
          <h3 class="h2 fw-bold mb-3">${i.name}</h3>
          <div class="d-flex flex-wrap gap-3 text-secondary mb-3">
            <span><i class="fas fa-building me-2"></i>${i.provider}</span>
            <span><i class="fas fa-rocket me-2"></i>${i.rocket}</span>
          </div>
          ${i.days !== null ? `<div class="countdown-box d-inline-flex align-items-center gap-3 px-4 py-2 mb-3">
            <i class="fas fa-clock fs-3 text-primary"></i>
            <div><div class="fs-4 fw-bold text-primary lh-1">${i.days}</div><small class="text-secondary">Days Until Launch</small></div></div>` : ""}
          <div class="row g-3 mb-3">
            <div class="col-6"><div class="mini-box"><small class="text-secondary"><i class="fas fa-calendar me-1"></i>Launch Date</small><div class="fw-semibold">${i.date}</div></div></div>
            <div class="col-6"><div class="mini-box"><small class="text-secondary"><i class="fas fa-clock me-1"></i>Launch Time</small><div class="fw-semibold">${i.time}</div></div></div>
            <div class="col-6"><div class="mini-box"><small class="text-secondary"><i class="fas fa-map-marker-alt me-1"></i>Location</small><div class="fw-semibold small">${i.pad}</div></div></div>
            <div class="col-6"><div class="mini-box"><small class="text-secondary"><i class="fas fa-globe me-1"></i>Country</small><div class="fw-semibold">${i.country}</div></div></div>
          </div>
          <p class="text-body-secondary">${i.desc}</p>
        </div>
        <div class="d-flex gap-2">
          <a class="btn btn-primary flex-grow-1 fw-semibold py-2" href="${esc(i.url)}" target="_blank" rel="noopener"><i class="fas fa-info-circle me-2"></i>View Full Details</a>
          <button class="btn btn-secondary"><i class="far fa-heart"></i></button>
          <button class="btn btn-secondary"><i class="fas fa-bell"></i></button>
        </div>
      </div>
      <div class="col-12 col-lg-6"><div class="featured-slot">${launchImg(i.image)}</div></div>
    </div>
  </div>`;
}

function renderLaunchCard(l) {
  const i = launchInfo(l);
  return `
  <div class="col-12 col-md-6 col-xl-4">
    <div class="card-c launch-card">
      <div class="launch-thumb">${launchImg(i.image)}
        <span class="badge text-bg-${statusColor(i.status)} position-absolute top-0 end-0 m-3 rounded-pill">${i.status}</span>
      </div>
      <div class="p-3 p-md-4 d-flex flex-column flex-grow-1">
        <h4 class="h6 fw-bold mb-2">${i.name}</h4>
        <small class="text-primary mb-3"><i class="fas fa-building me-1"></i>${i.provider}</small>
        <div class="small text-secondary d-flex flex-column gap-1 mb-3">
          <span><i class="fas fa-calendar me-2"></i>${i.short}</span>
          <span><i class="fas fa-clock me-2"></i>${i.time}</span>
          <span><i class="fas fa-rocket me-2"></i>${i.rocket}</span>
          <span class="text-truncate"><i class="fas fa-map-marker-alt me-2"></i>${i.pad}</span>
        </div>
        <div class="d-flex gap-2 mt-auto">
          <a class="btn btn-secondary btn-sm flex-grow-1" href="${esc(i.url)}" target="_blank" rel="noopener">Details</a>
          <button class="btn btn-secondary btn-sm"><i class="far fa-heart"></i></button>
        </div>
      </div>
    </div>
  </div>`;
}

// SpaceDevs: ~15 طلب/ساعة فقط -> كاش 15 دقيقة + مصدر احتياطي
let launchPromise = null;
function fetchLaunches() {
  if (!launchPromise) {
    launchPromise = fetchWithFallback(LAUNCH_SOURCES, { cacheKey: "cosmos:launches", ttl: 15 * 60e3 })
      .catch((e) => { launchPromise = null; throw e; }); // يسمح بإعادة المحاولة
  }
  return launchPromise;
}

async function loadLaunches() {
  $("launches-grid").innerHTML = `<div class="col-12 text-center py-5"><i class="fas fa-spinner fa-spin fs-1 text-primary"></i></div>`;
  try {
    const data = await fetchLaunches();
    const list = data.results || [];
    launchesLoaded = true;
    setText("launches-count", list.length);
    if (list.length) renderFeatured(list[0]);
    $("launches-grid").innerHTML = list.slice(1).map(renderLaunchCard).join("");
  } catch (err) {
    $("featured-launch").innerHTML = "";
    $("launches-grid").innerHTML = `<div class="col-12 text-center py-5">
      <i class="fas fa-triangle-exclamation fs-1 text-warning mb-3"></i>
      <p class="text-secondary">Couldn't load launches (${esc(err.message)}). The free API allows ~15 requests/hour.</p>
      <button id="retry-launches" class="btn btn-primary"><i class="fas fa-rotate me-2"></i>Retry</button></div>`;
    $("retry-launches").addEventListener("click", loadLaunches);
  }
}

/* ================= 3) PLANETS =================
   بيانات محلية كاملة لكل كوكب (تظهر فورًا وتكمّل أي حقل ناقص)
   + Solar System OpenData API بيحدّث الأرقام لما يرد.
   الوحدات: km / kg / g/cm³ / days / hours / m/s² / °C / km/s            */
const ORDER = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];
const DEFAULT_PLANET = "earth";

const PLANET_DATA = {
  mercury: {
    name: "Mercury", color: "#eab308", type: "Terrestrial", wiki: "Mercury_(planet)",
    desc: "Mercury is the smallest planet in the Solar System and the closest to the Sun. Its orbit around the Sun takes 87.97 Earth days, the shortest of all the Sun's planets.",
    discoverer: "Known since antiquity", discoveryDate: "Ancient times", bodyType: "Planet",
    semimajor: 57909050, radius: 2439.7, massV: 3.30114, massE: 23, density: 5.427,
    orbit: 87.97, rotation: 1407.6, moons: 0, gravity: 3.7, volV: 6.0827, volE: 10,
    perihelion: 46001200, aphelion: 69816900, ecc: 0.2056, incl: 7.0, tilt: 0.03, tempC: 167, escape: 4.25,
  },
  venus: {
    name: "Venus", color: "#f97316", type: "Terrestrial", wiki: "Venus",
    desc: "Venus is the second planet from the Sun. It is named after the Roman goddess of love and beauty. As the brightest natural object in the night sky after the Moon, Venus can cast shadows.",
    discoverer: "Known since antiquity", discoveryDate: "Ancient times", bodyType: "Planet",
    semimajor: 108208000, radius: 6051.8, massV: 4.86747, massE: 24, density: 5.24,
    orbit: 224.7, rotation: -5832.5, moons: 0, gravity: 8.87, volV: 9.2843, volE: 11,
    perihelion: 107476259, aphelion: 108942109, ecc: 0.0068, incl: 3.39, tilt: 177.36, tempC: 464, escape: 10.36,
  },
  earth: {
    name: "Earth", color: "#3b82f6", type: "Terrestrial", wiki: "Earth",
    desc: "Earth is the third planet from the Sun and the only astronomical object known to harbor life. About 29% of Earth's surface is land consisting of continents and islands. The remaining 71% is covered with water.",
    discoverer: "Known since antiquity", discoveryDate: "Ancient times", bodyType: "Planet",
    semimajor: 149598023, radius: 6371.0, massV: 5.97237, massE: 24, density: 5.51,
    orbit: 365.26, rotation: 23.93, moons: 1, gravity: 9.81, volV: 1.08321, volE: 12,
    perihelion: 147095000, aphelion: 152100000, ecc: 0.0167, incl: 0, tilt: 23.44, tempC: 15, escape: 11.19,
  },
  mars: {
    name: "Mars", color: "#ef4444", type: "Terrestrial", wiki: "Mars",
    desc: "Mars is the fourth planet from the Sun and the second-smallest planet in the Solar System. Named after the Roman god of war, it is often referred to as the \"Red Planet\" because of its reddish appearance.",
    discoverer: "Known since antiquity", discoveryDate: "Ancient times", bodyType: "Planet",
    semimajor: 227939366, radius: 3389.5, massV: 6.41712, massE: 23, density: 3.93,
    orbit: 686.98, rotation: 24.62, moons: 2, gravity: 3.71, volV: 1.6318, volE: 11,
    perihelion: 206655215, aphelion: 249261000, ecc: 0.0935, incl: 1.85, tilt: 25.19, tempC: -63, escape: 5.03,
  },
  jupiter: {
    name: "Jupiter", color: "#fb923c", type: "Gas Giant", wiki: "Jupiter",
    desc: "Jupiter is the fifth planet from the Sun and the largest in the Solar System. It is a gas giant with a mass one-thousandth that of the Sun, but two-and-a-half times that of all the other planets combined.",
    discoverer: "Known since antiquity", discoveryDate: "Ancient times", bodyType: "Planet",
    semimajor: 778340821, radius: 69911, massV: 1.89819, massE: 27, density: 1.33,
    orbit: 4332.59, rotation: 9.93, moons: 95, gravity: 24.79, volV: 1.4313, volE: 15,
    perihelion: 740595000, aphelion: 816363000, ecc: 0.0489, incl: 1.3, tilt: 3.13, tempC: -108, escape: 59.5,
  },
  saturn: {
    name: "Saturn", color: "#facc15", type: "Gas Giant", wiki: "Saturn",
    desc: "Saturn is the sixth planet from the Sun and the second-largest in the Solar System, after Jupiter. It is a gas giant with an average radius about nine times that of Earth, and is best known for its extensive ring system.",
    discoverer: "Known since antiquity", discoveryDate: "Ancient times", bodyType: "Planet",
    semimajor: 1426725413, radius: 58232, massV: 5.6834, massE: 26, density: 0.69,
    orbit: 10759.22, rotation: 10.66, moons: 146, gravity: 10.44, volV: 8.2713, volE: 14,
    perihelion: 1349823615, aphelion: 1503509229, ecc: 0.0565, incl: 2.49, tilt: 26.73, tempC: -139, escape: 35.5,
  },
  uranus: {
    name: "Uranus", color: "#22d3ee", type: "Ice Giant", wiki: "Uranus",
    desc: "Uranus is the seventh planet from the Sun. It has the third-largest planetary radius and fourth-largest planetary mass in the Solar System. Uranus is unique in that it rotates on its side.",
    discoverer: "William Herschel", discoveryDate: "13/03/1781", bodyType: "Planet",
    semimajor: 2870972222, radius: 25362, massV: 8.681, massE: 25, density: 1.27,
    orbit: 30685.4, rotation: -17.24, moons: 28, gravity: 8.87, volV: 6.833, volE: 13,
    perihelion: 2734998229, aphelion: 3006318143, ecc: 0.0457, incl: 0.77, tilt: 97.77, tempC: -197, escape: 21.38,
  },
  neptune: {
    name: "Neptune", color: "#8b5cf6", type: "Ice Giant", wiki: "Neptune",
    desc: "Neptune is the eighth and farthest known planet from the Sun. It is the fourth-largest planet by diameter and the third-most-massive planet, and is denser than any other giant planet.",
    discoverer: "Urbain Le Verrier, John Couch Adams, Johann Galle", discoveryDate: "23/09/1846", bodyType: "Planet",
    semimajor: 4498396441, radius: 24622, massV: 1.02413, massE: 26, density: 1.64,
    orbit: 60189, rotation: 16.11, moons: 16, gravity: 11.15, volV: 6.254, volE: 13,
    perihelion: 4459631496, aphelion: 4537039826, ecc: 0.0113, incl: 1.77, tilt: 28.32, tempC: -201, escape: 23.5,
  },
};
const TYPE_BADGE = { Terrestrial: "bg-warning-subtle text-warning-emphasis", "Gas Giant": "bg-info-subtle text-info-emphasis", "Ice Giant": "bg-primary-subtle text-primary-emphasis" };
const AU = 149597870.7;
const mkm = (km) => (km ? `${fmt(km / 1e6, 1)}M km` : "N/A");

// نسخة قابلة للتعديل من البيانات المحلية (الـ API بيكتب فوقها)
const planets = JSON.parse(JSON.stringify(PLANET_DATA));
let currentPlanet = DEFAULT_PLANET;

/* ---- دمج بيانات الـ API فوق المحلية (بس لو القيمة موجودة) ---- */
function mergeApi(b) {
  const k = (b.englishName || "").toLowerCase();
  const p = planets[k];
  if (!p) return;
  const set = (key, v) => { if (v != null && v !== "" && !(typeof v === "number" && isNaN(v))) p[key] = v; };
  set("semimajor", b.semimajorAxis);
  set("radius", b.meanRadius);
  if (b.mass) { set("massV", b.mass.massValue); set("massE", b.mass.massExponent); }
  set("density", b.density);
  set("orbit", b.sideralOrbit);
  set("rotation", b.sideralRotation);
  if (Array.isArray(b.moons)) p.moons = b.moons.length;
  set("gravity", b.gravity);
  if (b.vol) { set("volV", b.vol.volValue); set("volE", b.vol.volExponent); }
  set("perihelion", b.perihelion);
  set("aphelion", b.aphelion);
  set("ecc", b.eccentricity);
  set("incl", b.inclination);
  set("tilt", b.axialTilt);
  if (b.avgTemp) p.tempC = b.avgTemp - 273.15;
  if (b.escape) p.escape = b.escape / 1000;
  set("discoverer", b.discoveredBy);
  set("discoveryDate", b.discoveryDate);
}

/* >>> IMAGE SLOT: صور الكواكب في assets/images/<planet>.png <<< */
const planetImg = (key) =>
  `<img src="${IMG.planet(key)}" alt="${planets[key].name}" class="planet-thumb" loading="lazy"
    onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'planet-dot',style:'background:${planets[key].color}'}))">`;

/* ---- الكروت اللي فوق ---- */
function renderPlanetCards() {
  $("planets-grid").innerHTML = ORDER.map((k) => `
    <div class="col">
      <div class="card-c planet-card" data-planet-id="${k}" role="button" tabindex="0">
        <div class="mb-2 d-flex align-items-center justify-content-center" style="height:90px">${planetImg(k)}</div>
        <h4 class="h6 fw-semibold mb-0">${planets[k].name}</h4>
        <small class="text-secondary planet-au">${fmt(planets[k].semimajor / AU)} AU</small>
      </div>
    </div>`).join("");
  document.querySelectorAll(".planet-card").forEach((c) => {
    const go = () => { showPlanet(c.dataset.planetId); $("planet-detail").scrollIntoView({ behavior: "smooth", block: "start" }); };
    c.addEventListener("click", go);
    c.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  });
}

/* ---- تفاصيل الكوكب المختار ---- */
function showPlanet(key) {
  const p = planets[key];
  if (!p) return;
  currentPlanet = key;
  document.querySelectorAll(".planet-card").forEach((c) => c.classList.toggle("active", c.dataset.planetId === key));

  const img = $("planet-detail-image");
  img.onerror = () => { img.onerror = null; img.src = "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='45' fill='${p.color}'/></svg>`); };
  img.src = IMG.planet(key);
  img.alt = p.name;

  setText("planet-detail-name", p.name);
  setText("planet-detail-description", p.desc);
  setText("planet-distance", mkm(p.semimajor));
  setText("planet-radius", `${fmt(p.radius, 1)} km`);
  setText("planet-mass", `${fmt(p.massV, 5)} × 10^${p.massE} kg`);
  setText("planet-density", `${fmt(p.density)} g/cm³`);
  setText("planet-orbital-period", `${fmt(p.orbit, 2)} days`);
  setText("planet-rotation", `${fmt(p.rotation, 2)} hours`);
  setText("planet-moons", p.moons);
  setText("planet-gravity", `${fmt(p.gravity)} m/s²`);

  setText("planet-discoverer", p.discoverer);
  setText("planet-discovery-date", p.discoveryDate);
  setText("planet-body-type", p.bodyType);
  setText("planet-volume", `${fmt(p.volV, 4)} × 10^${p.volE} km³`);

  setText("planet-perihelion", mkm(p.perihelion));
  setText("planet-aphelion", mkm(p.aphelion));
  setText("planet-eccentricity", fmt(p.ecc, 4));
  setText("planet-inclination", `${fmt(p.incl)}°`);
  setText("planet-axial-tilt", `${fmt(p.tilt)}°`);
  setText("planet-temp", `${fmt(p.tempC, 0)}°C`);
  setText("planet-escape", `${fmt(p.escape)} km/s`);

  $("planet-learn-more").href = `https://en.wikipedia.org/wiki/${p.wiki}`;
  const facts = [
    `Mass: ${fmt(p.massV, 5)} × 10^${p.massE} kg`,
    `Surface gravity: ${fmt(p.gravity)} m/s²`,
    `Density: ${fmt(p.density, 4)} g/cm³`,
    `Axial tilt: ${fmt(p.tilt)}°`,
  ];
  $("planet-facts").innerHTML = facts
    .map((f) => `<li class="d-flex gap-2"><i class="fas fa-check text-success mt-1"></i><span class="text-body-secondary">${f}</span></li>`)
    .join("");
}

/* ---- جدول المقارنة ---- */
function renderComparison() {
  const earthMass = planets.earth.massV * 10 ** planets.earth.massE;
  $("planet-comparison-tbody").innerHTML = ORDER.map((k) => {
    const p = planets[k];
    const mass = (p.massV * 10 ** p.massE) / earthMass;
    const period = p.orbit >= 365 ? `${fmt(p.orbit / 365.25, 1)} years` : `${fmt(p.orbit, 0)} days`;
    return `<tr class="planet-row" data-planet-id="${k}" style="cursor:pointer">
      <td><span class="dot" style="background:${p.color}"></span><span class="fw-semibold">${p.name}</span></td>
      <td>${fmt(p.semimajor / AU)}</td>
      <td>${fmt(p.radius * 2, 0)}</td>
      <td>${fmt(mass, 3)}</td>
      <td>${period}</td>
      <td>${p.moons}</td>
      <td><span class="badge ${TYPE_BADGE[p.type]}">${p.type}</span></td>
    </tr>`;
  }).join("");
  document.querySelectorAll(".planet-row").forEach((r) =>
    r.addEventListener("click", () => { showPlanet(r.dataset.planetId); $("planets-grid").scrollIntoView({ behavior: "smooth" }); })
  );
}

function renderPlanets() {
  renderPlanetCards();
  renderComparison();
  showPlanet(currentPlanet);
}

async function loadPlanets() {
  planetsLoaded = true;
  renderPlanets(); // يظهر فورًا من البيانات المحلية (مفيش انتظار ولا شاشة فاضية)
  try {
    const data = await fetchWithFallback(PLANETS_SOURCES, { cacheKey: "cosmos:planets", ttl: 24 * 3600e3 });
    (data.bodies || []).forEach(mergeApi); // تحديث الأرقام من الـ API
    renderPlanets();
  } catch (err) {
    console.warn("Planets API failed, using built-in data:", err);
  }
}

/* ================= INIT ================= */
loadAPOD(todayISO(), true);   // لو صورة النهاردة لسه ماتنشرتش، بيجيب امبارح تلقائيًا
loadPlanets();                // الكواكب جاهزة من أول لحظة
fetchLaunches().then((d) => setText("launches-count", (d.results || []).length)).catch(() => {});