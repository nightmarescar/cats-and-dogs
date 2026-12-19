const topic = process.env.NTFY_TOPIC;
if (!topic) {
  throw new Error("Missing NTFY_TOPIC");
}

const DEFAULT_ICON =
  "https://raw.githubusercontent.com/nightmarescar/cats-and-dogs/86a1846c6798739fe90f5c63102121eac332c3eb/assets/Cloud.png";

const lat = 53.5;
const lon = -2.38;

const url =
  `https://api.open-meteo.com/v1/forecast` +
  `?latitude=${lat}&longitude=${lon}` +
  `&current=temperature_2m,wind_speed_10m,weather_code` +
  `&hourly=temperature_2m,weather_code,precipitation_probability` +
  `&models=ecmwf_ifs025,icon_seamless,gfs_seamless,ukmo_seamless` +
  `&timezone=auto&forecast_days=1`;

function median(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function cleanTemp(vals, maxDiff = 5.5) {
  const valid = vals.filter((v) => typeof v === "number" && !Number.isNaN(v));
  if (!valid.length) return null;
  const med = median(valid);
  const kept = valid.filter((v) => Math.abs(v - med) <= maxDiff);
  const pool = kept.length ? kept : [med];
  return pool.reduce((a, b) => a + b, 0) / pool.length;
}

function findStopTime(times, codes, isMatch) {
  const now = new Date();
  let started = false;

  for (let i = 0; i < times.length; i++) {
    const t = new Date(times[i]);
    if (t < now) continue;

    if (isMatch(codes[i])) {
      started = true;
    } else if (started) {
      return t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    }
  }
  return started ? "later today" : "soon";
}

async function sendAlert(title, message, priority = 3, icon = DEFAULT_ICON) {
  const payload = {
    topic,
    title,
    message,
    priority, // 5 = Urgent, 4 = High, 3 = Default, 2 = Low
    markdown: true,
  };

  if (icon) {
    payload.icon = icon;
  }

  const push = await fetch("https://ntfy.sh/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!push.ok) throw new Error(`ntfy failed: ${push.status}`);
  console.log("Sent:", { title, priority, message });
}

async function main() {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather fetch failed: ${res.status}`);
  const data = await res.json();

  const current = data.current || {};
  const hourly = data.hourly || {};
  const times = hourly.time || [];
  const codes = hourly.weather_code || hourly.weather_code_ecmwf_ifs025 || [];

  const modelSeries = Object.entries(hourly)
    .filter(([k, v]) => k.startsWith("temperature_2m") && Array.isArray(v))
    .map(([, v]) => v);

  const hourTemps = [];
  if (modelSeries.length) {
    for (let i = 0; i < modelSeries[0].length; i++) {
      const avg = cleanTemp(modelSeries.map((m) => m[i]));
      if (avg !== null) hourTemps.push(avg);
    }
  }

  const high = hourTemps.length ? Math.max(...hourTemps).toFixed(1) : "--";
  const low = hourTemps.length ? Math.min(...hourTemps).toFixed(1) : "--";
  const currentTemp =
    typeof current.temperature_2m === "number"
      ? `${Math.round(current.temperature_2m)}°C`
      : "--";
  const code = current.weather_code;
  const wind = current.wind_speed_10m;

  const isStorm = (c) => c >= 95;
  const isSnow = (c) => (c >= 71 && c <= 77) || c === 85 || c === 86;
  const isFog = (c) => c === 45 || c === 48;
  const isRain = (c) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82);

  if (isStorm(code)) {
    const stop = findStopTime(times, codes, isStorm);
    await sendAlert(
      "🚨 | It is storming in your area.",
      `⛈️🚨 C&Ds | It is thunder-storming in your area. Get to cover and refrain from going outside unless in emergencies.\n\nIt is expected to stop at **${stop}**.`,
      5
    );
  } else if (isSnow(code)) {
    const stop = findStopTime(times, codes, isSnow);
    await sendAlert(
      "❄️ | Snowing",
      `❄️ C&Ds | It's currently snowing in your area (${currentTemp}). High ${high}°C / Low ${low}°C.\n\nExpected to stop at **${stop}**.`,
      4
    );
  } else if (isFog(code)) {
    const stop = findStopTime(times, codes, isFog);
    await sendAlert(
      "🌫️ | Foggy",
      `🌫️ C&Ds | Visibility is low due to fog. Expected to clear at **${stop}**.`,
      4
    );
  } else if (isRain(code)) {
    const stop = findStopTime(times, codes, isRain);
    await sendAlert(
      "🌧️ | Raining",
      `🌧️ C&Ds | It's currently raining in your local area. It's expected to stop at **${stop}**.`,
      3
    );
  } else if (code >= 1 && code <= 3) {
    await sendAlert(
      "☁️ | Cloudy",
      `☁️ C&Ds | It's currently cloudy in your area (${currentTemp}). High ${high}°C / Low ${low}°C.`,
      2
    );
  } else if (code === 0) {
    await sendAlert(
      "☀️ | Clear Skies",
      `☀️ C&Ds | It's currently clear in your area (${currentTemp}). High ${high}°C / Low ${low}°C.`,
      2
    );
  }

  if (typeof wind === "number" && wind >= 50) {
    await sendAlert(
      "⚠️ | High Wind Warning",
      `💨 C&Ds | Strong winds (**${Math.round(wind)} km/h**) in your area. Secure loose items.`,
      4
    );
  }
}

main();
