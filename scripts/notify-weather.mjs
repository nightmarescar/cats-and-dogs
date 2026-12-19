const topic = process.env.NTFY_TOPIC;
if (!topic) throw new Error("Missing NTFY_TOPIC");

const mode = process.env.RUN_MODE || "storm"; // "morning" or "storm"
const lat = 53.5;
const lon = -2.38;

const url =
  `https://api.open-meteo.com/v1/forecast` +
  `?latitude=${lat}&longitude=${lon}` +
  `&current=temperature_2m,wind_speed_10m,weather_code` +
  `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
  `&timezone=auto&forecast_days=1`;

async function sendAlert(title, message, priority = 3) {
  const res = await fetch("https://ntfy.sh/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      topic,
      title,
      message,
      priority,
      markdown: true,
    }),
  });

  if (!res.ok) throw new Error(`ntfy failed: ${res.status}`);
}

async function main() {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather fetch failed: ${res.status}`);
  const data = await res.json();

  const current = data.current || {};
  const daily = data.daily || {};

  const nowTemp =
    typeof current.temperature_2m === "number"
      ? `${Math.round(current.temperature_2m)}°C`
      : "--";
  const wind =
    typeof current.wind_speed_10m === "number"
      ? `${Math.round(current.wind_speed_10m)} km/h`
      : "--";
  const high =
    typeof daily.temperature_2m_max?.[0] === "number"
      ? `${Math.round(daily.temperature_2m_max[0])}°C`
      : "--";
  const low =
    typeof daily.temperature_2m_min?.[0] === "number"
      ? `${Math.round(daily.temperature_2m_min[0])}°C`
      : "--";
  const rain =
    typeof daily.precipitation_probability_max?.[0] === "number"
      ? `${daily.precipitation_probability_max[0]}%`
      : "--";

  const isStorm = typeof current.weather_code === "number" && current.weather_code >= 95;

  if (isStorm) {
    await sendAlert(
      "🚨 | Storm Alert",
      `⛈️🚨 C&Ds | A storm is active in your area (${nowTemp}). Stay indoors and avoid unnecessary travel.`,
      5
    );
  }

  if (mode === "morning") {
    await sendAlert(
      "☀️ | Morning Weather",
      `C&Ds | Now: **${nowTemp}** | High: **${high}** / Low: **${low}**\nRain chance: **${rain}** | Wind: **${wind}**`,
      3
    );
  }
}

main();
