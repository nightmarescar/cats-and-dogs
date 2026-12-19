// --- Settings ---
const DEFAULT_LAT = 0;
const DEFAULT_LON = 0;
const DEFAULT_NAME = "Null Island, Atlantic Ocean";

const MODELS = ["ecmwf_ifs025", "icon_seamless", "gfs_seamless", "ukmo_seamless"];

const STORAGE_KEY = "catsAndDogsCoords";
const LOC_NAME_KEY = "catsAndDogsLocationName";
const HIDE_LOC_KEY = "catsAndDogsHideLocation";
const UNIT_KEY = "catsAndDogsUseImperial";

let currentLocationName = localStorage.getItem(LOC_NAME_KEY) || DEFAULT_NAME;
let isLocationHidden = localStorage.getItem(HIDE_LOC_KEY) === "true";
let useImperial = localStorage.getItem(UNIT_KEY) === "true";

let latestWeather = {
  wind: 12,
  humidity: 65,
  temp: 10,
  summary: "Cloudy",
  rainChance: 20,
  uvMax: 0,
  snowfallCm: 0,
  high: 13,
  low: 6,
  forecast: [
    { day: "Today", condition: "Cloudy", rainChance: 20, high: 13, low: 6 },
    { day: "Sun", condition: "Showers", rainChance: 60, high: 11, low: 5 },
    { day: "Mon", condition: "Clear", rainChance: 10, high: 14, low: 6 },
    { day: "Tue", condition: "Cloudy", rainChance: 25, high: 12, low: 7 },
    { day: "Wed", condition: "Rain", rainChance: 80, high: 10, low: 6 },
    { day: "Thu", condition: "Clear", rainChance: 5, high: 13, low: 5 },
    { day: "Fri", condition: "Cloudy", rainChance: 15, high: 12, low: 6 }
  ]
};

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

// --- Weather & Unit Helpers ---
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

function getDailyArrayValue(daily, field, dayIndex = 0) {
  const values = [];
  for (const m of MODELS) {
    const v = daily[`${field}_${m}`]?.[dayIndex];
    if (typeof v === "number" && !Number.isNaN(v)) values.push(v);
  }
  const direct = daily[field]?.[dayIndex];
  if (typeof direct === "number" && !Number.isNaN(direct)) values.push(direct);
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

function getDayLabel(dateStr, index) {
  if (index === 0) return "Today";
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-GB", { weekday: "short" });
}

function cToF(c) {
  return Math.round((c * 9) / 5 + 32);
}

function kmhToMph(kmh) {
  return Math.round(kmh * 0.621371);
}

function formatTemp(val) {
  if (typeof val !== "number" || Number.isNaN(val)) return "--";
  return String(useImperial ? cToF(val) : Math.round(val));
}

function formatWind(val) {
  if (typeof val !== "number" || Number.isNaN(val)) return "--";
  return String(useImperial ? kmhToMph(val) : Math.round(val));
}

function getHourlyRainByDay(hourly) {
  const byDay = {};
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const probs = Array.isArray(hourly?.precipitation_probability) ? hourly.precipitation_probability : [];
  const precips = Array.isArray(hourly?.precipitation) ? hourly.precipitation : [];

  for (let idx = 0; idx < times.length; idx++) {
    const dayKey = String(times[idx]).slice(0, 10);
    if (!byDay[dayKey]) {
      byDay[dayKey] = { maxProb: null, precipSum: 0 };
    }

    const p = probs[idx];
    if (typeof p === "number" && !Number.isNaN(p)) {
      byDay[dayKey].maxProb = byDay[dayKey].maxProb === null ? p : Math.max(byDay[dayKey].maxProb, p);
    }

    const mm = precips[idx];
    if (typeof mm === "number" && !Number.isNaN(mm) && mm > 0) {
      byDay[dayKey].precipSum += mm;
    }
  }

  return byDay;
}

function getDailyRainChance(daily, hourlyByDay, dateStr, dayIndex, code) {
  const dailyProb = daily?.precipitation_probability_max?.[dayIndex];
  const hourlyInfo = hourlyByDay?.[dateStr] || { maxProb: null, precipSum: 0 };

  let bestProb = null;
  if (typeof dailyProb === "number" && !Number.isNaN(dailyProb)) {
    bestProb = dailyProb;
  }
  if (typeof hourlyInfo.maxProb === "number" && !Number.isNaN(hourlyInfo.maxProb)) {
    bestProb = bestProb === null ? hourlyInfo.maxProb : Math.max(bestProb, hourlyInfo.maxProb);
  }

  if (typeof bestProb === "number" && bestProb > 0) {
    return Math.max(0, Math.min(100, Math.round(bestProb)));
  }

  const dailyPrecip = daily?.precipitation_sum?.[dayIndex] ?? 0;
  const wetMm = Math.max(
    typeof dailyPrecip === "number" && !Number.isNaN(dailyPrecip) ? dailyPrecip : 0,
    hourlyInfo.precipSum
  );

  if (wetMm > 0) {
    return Math.min(100, Math.max(25, Math.round(wetMm * 22)));
  }

  if (code >= 95) return 85;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 65;

  return typeof bestProb === "number" ? Math.max(0, Math.min(100, Math.round(bestProb))) : 0;
}

function calculateBrollyScore({ tempC, windKmh, rainChance = 0, condition = "" }) {
  let score = 0;
  const cond = String(condition).toLowerCase();
  const rain = Math.max(0, Math.min(100, Number(rainChance) || 0));

  score += Math.min(75, Math.round(rain * 0.75));
  if (cond.includes("rain") || cond.includes("shower") || cond.includes("storm")) {
    score += 20;
  }

  if (typeof tempC === "number" && !Number.isNaN(tempC) && tempC >= 28) {
    score += Math.min(35, (tempC - 27) * 5);
  }

  if (
    typeof tempC === "number" &&
    !Number.isNaN(tempC) &&
    tempC >= 15 &&
    tempC <= 24 &&
    rain < 25
  ) {
    score -= 10;
  }

  if (typeof windKmh === "number" && !Number.isNaN(windKmh) && windKmh >= 25) {
    const windPenalty = Math.min(45, Math.round((windKmh - 20) * 1.5));
    score -= windPenalty;
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));

  let note = "No brolly";
  if (typeof windKmh === "number" && windKmh >= 30 && rain >= 40) {
    note = "Too windy";
  } else if (finalScore >= 70) {
    note = rain >= 40 ? "Grab brolly" : "Sun shade";
  } else if (finalScore >= 35) {
    note = "Maybe";
  }

  return { score: finalScore, note };
}

function calculateSunscreamScore(uvMax) {
  if (typeof uvMax !== "number" || Number.isNaN(uvMax) || uvMax <= 0) {
    return { score: 0, note: "UV 0 · Low" };
  }

  const score = Math.max(0, Math.min(100, Math.round((uvMax / 11) * 100)));
  let note = `UV ${uvMax.toFixed(1)}`;

  if (uvMax >= 8) note = `UV ${uvMax.toFixed(1)} · High`;
  else if (uvMax >= 3) note = `UV ${uvMax.toFixed(1)} · SPF`;
  else note = `UV ${uvMax.toFixed(1)} · Mild`;

  return { score, note };
}

function calculateSnowChance({ tempC, condition = "", snowfallCm = 0, rainChance = 0 }) {
  const cond = String(condition).toLowerCase();
  const snowAmount = typeof snowfallCm === "number" && !Number.isNaN(snowfallCm) ? snowfallCm : 0;
  const isSnowCond = cond.includes("snow");

  if (snowAmount <= 0 && !isSnowCond) {
    return { chance: 0, note: "No snow" };
  }

  let chance = 0;
  if (snowAmount > 0) {
    chance = Math.min(95, Math.max(25, Math.round(snowAmount * 20)));
  }
  if (isSnowCond) {
    chance = Math.max(chance, Math.max(40, Math.round((Number(rainChance) || 0) * 0.85)));
  }

  if (typeof tempC === "number" && !Number.isNaN(tempC) && tempC > 4) {
    chance = Math.round(chance * 0.35);
  }

  const finalChance = Math.max(0, Math.min(100, chance));
  const note = finalChance >= 50 ? `${snowAmount.toFixed(1)} cm` : "Low chance";
  return { chance: finalChance, note };
}

// --- UI & Location ---
function renderScoreCubes(current) {
  const todayRain = current?.rainChance ?? current?.forecast?.[0]?.rainChance ?? 0;
  const condition = current?.summary || current?.forecast?.[0]?.condition || "";

  const brollyVal = document.getElementById("BrollyValue");
  const brollyNote = document.getElementById("BrollyNote");
  const brolly = calculateBrollyScore({
    tempC: current?.temp,
    windKmh: current?.wind,
    rainChance: todayRain,
    condition
  });
  if (brollyVal) brollyVal.textContent = `${brolly.score}/100`;
  if (brollyNote) brollyNote.textContent = brolly.note;

  const sunVal = document.getElementById("SunscreamValue");
  const sunNote = document.getElementById("SunscreamNote");
  const sun = calculateSunscreamScore(current?.uvMax);
  if (sunVal) sunVal.textContent = `${sun.score}/100`;
  if (sunNote) sunNote.textContent = sun.note;

  const snowVal = document.getElementById("SnowValue");
  const snowNote = document.getElementById("SnowNote");
  const snow = calculateSnowChance({
    tempC: current?.temp,
    condition,
    snowfallCm: current?.snowfallCm,
    rainChance: todayRain
  });
  if (snowVal) snowVal.textContent = `${snow.chance}%`;
  if (snowNote) snowNote.textContent = snow.note;
}

function renderForecast() {
  const container = document.getElementById("ForecastList");
  if (!container || !Array.isArray(latestWeather?.forecast)) return;

  const tempUnit = useImperial ? "°F" : "°C";
  container.innerHTML = latestWeather.forecast
    .map(
      (day) => `
      <div class="ForecastRow">
        <span class="ForecastDay">${day.day}</span>
        <span class="ForecastCond">${day.condition}</span>
        <span class="ForecastRain">${day.rainChance}%</span>
        <span class="ForecastTemps">${formatTemp(day.high)}${tempUnit} / ${formatTemp(day.low)}${tempUnit}</span>
      </div>`
    )
    .join("");
}

function updateUI(newData = {}) {
  if (Object.keys(newData).length > 0) {
    latestWeather = { ...latestWeather, ...newData };
  }

  const current = latestWeather || {};
  const tempUnit = useImperial ? "°F" : "°C";
  const windUnit = useImperial ? "mph" : "km/h";

  const tempDisplay = document.getElementById("TempDisplay");
  if (tempDisplay) {
    tempDisplay.innerHTML = `<span id="TempVal">${formatTemp(current.temp)}</span>${tempUnit}`;
  }

  const windLabel = document.getElementById("TopL-text");
  if (windLabel) {
    windLabel.innerHTML = `Wind: <span id="WindVal">${formatWind(current.wind)}</span> ${windUnit}`;
  }

  const highLabel = document.getElementById("TopR-text");
  if (highLabel) {
    highLabel.innerHTML = `High: <span id="High-TempVal">${formatTemp(current.high)}</span>${tempUnit}`;
  }

  const lowLabel = document.getElementById("BottomR-text");
  if (lowLabel) {
    lowLabel.innerHTML = `Low: <span id="Low-TempVal">${formatTemp(current.low)}</span>${tempUnit}`;
  }

  const humEl = document.getElementById("HumidityVal");
  if (humEl && typeof current.humidity === "number" && !Number.isNaN(current.humidity)) {
    humEl.textContent = String(Math.round(current.humidity));
  }

  const sumEl = document.getElementById("circle-bottom-text");
  if (sumEl && current.summary) {
    sumEl.textContent = current.summary;
  }

  renderScoreCubes(current);
  renderForecast();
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
  const dailyVars = [
    "temperature_2m_max",
    "temperature_2m_min",
    "weather_code",
    "precipitation_probability_max",
    "precipitation_sum",
    "uv_index_max",
    "snowfall_sum"
  ].join(",");

  const blendedUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code` +
    `&hourly=precipitation_probability,precipitation` +
    `&daily=${dailyVars}&timezone=auto`;

  const modelsUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m` +
    `&daily=temperature_2m_max,temperature_2m_min,uv_index_max,snowfall_sum` +
    `&models=${MODELS.join(",")}&timezone=auto`;

  try {
    const [blendedRes, modelsRes] = await Promise.allSettled([fetch(blendedUrl), fetch(modelsUrl)]);
    if (blendedRes.status !== "fulfilled" || !blendedRes.value.ok) {
      throw new Error("Blended forecast request failed");
    }

    const data = await blendedRes.value.json();
    const extraData =
      modelsRes.status === "fulfilled" && modelsRes.value.ok ? await modelsRes.value.json() : {};

    const current = data.current || {};
    const extraCurrent = extraData.current || {};
    const daily = data.daily || {};
    const mergedDaily = { ...daily, ...(extraData.daily || {}) };
    const hourlyByDay = getHourlyRainByDay(data.hourly);

    const modelTemps = MODELS.map((m) => extraCurrent[`temperature_2m_${m}`]);
    if (typeof current.temperature_2m === "number") modelTemps.push(current.temperature_2m);
    const avgTemp = averageWithoutOutliers(modelTemps) ?? current.temperature_2m;

    const days = Array.isArray(daily.time) ? daily.time.slice(0, 7) : [];
    const forecast = days.map((dateStr, i) => {
      const code = daily.weather_code?.[i] ?? current.weather_code;
      return {
        day: getDayLabel(dateStr, i),
        condition: getWeatherLabel(code),
        rainChance: getDailyRainChance(daily, hourlyByDay, dateStr, i, code),
        high: getDailyArrayValue(mergedDaily, "temperature_2m_max", i),
        low: getDailyArrayValue(mergedDaily, "temperature_2m_min", i)
      };
    });

    updateUI({
      wind: current.wind_speed_10m,
      humidity: current.relative_humidity_2m,
      temp: avgTemp,
      summary: getWeatherLabel(current.weather_code),
      rainChance: forecast[0]?.rainChance ?? 0,
      uvMax: getDailyArrayValue(mergedDaily, "uv_index_max", 0) ?? 0,
      snowfallCm: getDailyArrayValue(mergedDaily, "snowfall_sum", 0) ?? 0,
      high: getDailyArrayValue(mergedDaily, "temperature_2m_max", 0),
      low: getDailyArrayValue(mergedDaily, "temperature_2m_min", 0),
      forecast: forecast.length ? forecast : latestWeather.forecast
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

document.querySelector(".Temperature")?.addEventListener("click", () => {
  useImperial = !useImperial;
  localStorage.setItem(UNIT_KEY, String(useImperial));
  updateUI({});
});

renderLocationBar();
updateUI({});
const saved = getSavedCoords();
loadWeather(saved ? saved.lat : DEFAULT_LAT, saved ? saved.lon : DEFAULT_LON);
