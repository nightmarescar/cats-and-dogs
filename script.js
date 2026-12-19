// --- Settings ---
const DEFAULT_LAT = 0;
const DEFAULT_LON = 0;
const DEFAULT_NAME = "Null Island, Atlantic Ocean";

const MODELS = ["ecmwf_ifs025", "icon_seamless", "gfs_seamless", "ukmo_seamless"];

const STORAGE_KEY = "catsAndDogsCoords";
const LOC_NAME_KEY = "catsAndDogsLocationName";
const HIDE_LOC_KEY = "catsAndDogsHideLocation";

let currentLocationName = localStorage.getItem(LOC_NAME_KEY) || DEFAULT_NAME;
let isLocationHidden = localStorage.getItem(HIDE_LOC_KEY) === "true";

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

// --- Weather Helpers ---
function averageWithoutOutliers(nums, maxDiff = 5) {
  const valid = nums.filter((n) => typeof n === "number" && !Number.isNaN(n));
  if (!valid.length) return null;

  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  const close = valid.filter((n) => Math.abs(n - median) <= maxDiff);
  const pool = close.length ? close : [median];
  return Math.round(pool.reduce((a, b) => a + b, 0) / pool.length);
}

function getDailyTemp(daily, field) {
  const values = MODELS.map((m) => daily[`${field}_${m}`]?.[0]);
  values.push(daily[field]?.[0]);
  return averageWithoutOutliers(values, 6);
}

function getWeatherLabel(code) {
  if (code === 0) return "Clear";
  if (code >= 1 && code <= 3) return "Cloudy";
  if (code === 45 || code === 48) return "Foggy";
  if (code >= 51 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code >= 95) return "Stormy";
  return "Forecast";
}

// --- UI & Location ---
function updateUI({ wind, humidity, temp, summary, high, low }) {
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== null && val !== undefined) el.textContent = String(val);
  };

  set("WindVal", wind !== null && wind !== undefined ? Math.round(wind) : null);
  set("HumidityVal", humidity !== null && humidity !== undefined ? Math.round(humidity) : null);
  set("TempVal", temp);
  set("circle-bottom-text", summary);
  set("High-TempVal", high !== null ? Math.round(high) : "--");
  set("Low-TempVal", low !== null ? Math.round(low) : "--");
}

function renderLocationBar() {
  const locText = document.getElementById("LocationText");
  const toggleBtn = document.getElementById("ToggleLocationBtn");

  if (locText) {
    locText.textContent = isLocationHidden ? "Location Hidden" : currentLocationName;
  }
  if (toggleBtn) {
    toggleBtn.innerHTML = isLocationHidden ? EYE_OFF_SVG : EYE_OPEN_SVG;
    toggleBtn.title = isLocationHidden ? "Show location" : "Hide location";
    toggleBtn.setAttribute("aria-label", toggleBtn.title);
  }
}

async function fetchLocationName(lat, lon) {
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
    );
    if (!res.ok) return;
    const place = await res.json();
    const city = place.city || place.locality || place.principalSubdivision || "";
    const country = place.countryCode || "";
    if (city) {
      currentLocationName = country ? `${city}, ${country}` : city;
      localStorage.setItem(LOC_NAME_KEY, currentLocationName);
      renderLocationBar();
    }
  } catch (err) {
    console.warn("Location name lookup failed:", err);
  }
}

function getSavedCoords() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (typeof data?.lat === "number" && typeof data?.lon === "number") return data;
  } catch {}
  return null;
}

// --- Main Weather Loader ---
async function loadWeather(lat, lon) {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code` +
    `&daily=temperature_2m_max,temperature_2m_min` +
    `&models=${MODELS.join(",")}&timezone=auto`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    const current = data.current || {};
    const daily = data.daily || {};

    const modelTemps = MODELS.map((m) => current[`temperature_2m_${m}`]);
    const avgTemp = averageWithoutOutliers(
      modelTemps.some((v) => typeof v === "number") ? modelTemps : [current.temperature_2m]
    );

    updateUI({
      wind: current.wind_speed_10m,
      humidity: current.relative_humidity_2m,
      temp: avgTemp,
      summary: getWeatherLabel(current.weather_code),
      high: getDailyTemp(daily, "temperature_2m_max"),
      low: getDailyTemp(daily, "temperature_2m_min")
    });

    await fetchLocationName(lat, lon);
  } catch (err) {
    console.error("Weather load failed:", err);
  }
}

// --- Buttons & Startup ---
document.getElementById("UpdateLocationBtn")?.addEventListener("click", () => {
  if (!("geolocation" in navigator)) return alert("Geolocation not supported.");
  const btn = document.getElementById("UpdateLocationBtn");
  btn.disabled = true;

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude: lat, longitude: lon } = pos.coords;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ lat, lon }));
      await loadWeather(lat, lon);
      btn.disabled = false;
    },
    (err) => {
      alert(`Could not update location: ${err.message}`);
      btn.disabled = false;
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 }
  );
});

document.getElementById("ToggleLocationBtn")?.addEventListener("click", () => {
  isLocationHidden = !isLocationHidden;
  localStorage.setItem(HIDE_LOC_KEY, String(isLocationHidden));
  renderLocationBar();
});

renderLocationBar();
const saved = getSavedCoords();
loadWeather(saved ? saved.lat : DEFAULT_LAT, saved ? saved.lon : DEFAULT_LON);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  });
}
