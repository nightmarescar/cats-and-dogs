const topic = process.env.NTFY_TOPIC;
if (!topic) {
  throw new Error("Missing NTFY_TOPIC");
}

const lat = 53.5;
const lon = -2.38;

const url =
  `https://api.open-meteo.com/v1/forecast` +
  `?latitude=${lat}&longitude=${lon}` +
  `&hourly=temperature_2m,precipitation_probability` +
  `&models=ecmwf_ifs025,icon_seamless,gfs_seamless,ukmo_seamless` +
  `&timezone=auto&forecast_days=1`;

function median(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function cleanHourTemp(vals, maxDiff = 5.5) {
  const valid = vals.filter((v) => typeof v === "number" && !Number.isNaN(v));
  if (!valid.length) return null;
  const med = median(valid);
  const kept = valid.filter((v) => Math.abs(v - med) <= maxDiff);
  const pool = kept.length ? kept : [med];
  return pool.reduce((a, b) => a + b, 0) / pool.length;
}

async function main() {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather fetch failed: ${res.status}`);
  const data = await res.json();
  const hourly = data.hourly || {};

  const models = Object.entries(hourly)
    .filter(([k, v]) => k.startsWith("temperature_2m") && Array.isArray(v))
    .map(([, v]) => v);

  if (!models.length) throw new Error("No temperature series returned");

  const hourTemps = [];
  for (let i = 0; i < models[0].length; i++) {
    const avg = cleanHourTemp(models.map((m) => m[i]));
    if (avg !== null) hourTemps.push(avg);
  }

  const high = Math.max(...hourTemps).toFixed(1);
  const low = Math.min(...hourTemps).toFixed(1);
  const rainList = (hourly.precipitation_probability || []).filter(
    (p) => typeof p === "number" && !Number.isNaN(p)
  );
  const maxRain = rainList.length ? Math.max(...rainList) : 0;

  const text = `Cats&Dogs Today: High ${high}C / Low ${low}C | Peak rain ${maxRain}%`;

  const push = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: "POST",
    body: text,
    headers: {
      Title: "Cats&Dogs Weather",
      Tags: "partly_sunny",
    },
  });

  if (!push.ok) throw new Error(`ntfy failed: ${push.status}`);
  console.log("Sent:", text);
}

main();
