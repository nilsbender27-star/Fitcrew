// Wetter-Hinweis fürs Laufen. Die Vorhersage kommt direkt im Browser von Open-Meteo (kostenlos, ohne Schlüssel).
// Der Standort wird nur auf etwa 1 km gerundet weitergegeben und bleibt auf diesem Gerät gespeichert.

export type Hour = { time: string; hour: number; temp: number; feels: number; rain: number; wind: number; code: number };
export type RunWeather = { place: string | null; hours: Hour[]; best: (Hour & { why: string }) | null };

const KEY = "fitcrew-weather-loc";

export const savedLocation = (): { lat: number; lon: number; name: string | null } | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};

export function askLocation(): Promise<{ lat: number; lon: number; name: string | null }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Standort wird von diesem Gerät nicht unterstützt"));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const loc = { lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100, name: null };
        localStorage.setItem(KEY, JSON.stringify(loc));
        resolve(loc);
      },
      () => reject(new Error("Standort nicht freigegeben")),
      { maximumAge: 6 * 3600_000, timeout: 10_000 },
    );
  });
}

export async function searchPlace(q: string): Promise<{ lat: number; lon: number; name: string }> {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=de&name=${encodeURIComponent(q.trim())}`);
  const j: any = await r.json();
  const hit = j.results?.[0];
  if (!hit) throw new Error("Ort nicht gefunden");
  const loc = { lat: Math.round(hit.latitude * 100) / 100, lon: Math.round(hit.longitude * 100) / 100, name: hit.name as string };
  localStorage.setItem(KEY, JSON.stringify(loc));
  return loc;
}

export const forgetLocation = () => localStorage.removeItem(KEY);

const WMO: Record<number, string> = { 0: "klar", 1: "meist klar", 2: "wolkig", 3: "bedeckt", 45: "Nebel", 48: "Nebel", 51: "Niesel", 53: "Niesel", 55: "Niesel", 61: "Regen", 63: "Regen", 65: "starker Regen", 71: "Schnee", 73: "Schnee", 75: "starker Schnee", 80: "Schauer", 81: "Schauer", 82: "heftige Schauer", 95: "Gewitter", 96: "Gewitter", 99: "Gewitter" };
export const sky = (code: number) => WMO[code] ?? "";

/** Wie gut eine Stunde zum Laufen passt: angenehm um 8 bis 16 °C, trocken, wenig Wind, kein Gewitter. Höher ist besser. */
export function runScore(h: Hour): number {
  let s = 100;
  s -= Math.abs(h.feels - 12) * 2.2;
  s -= h.rain * 0.6;
  s -= Math.max(0, h.wind - 15) * 1.2;
  if (h.code >= 95) s -= 60;
  if (h.code >= 71 && h.code <= 77) s -= 15;
  return s;
}

/** Beste Laufstunde heute zwischen `fromHour` und `toHour`, nur in freien Zeiten (`isFree`). */
export async function runWeather(date: string, fromHour: number, toHour: number, isFree: (h: number) => boolean): Promise<RunWeather | null> {
  const loc = savedLocation();
  if (!loc) return null;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&hourly=temperature_2m,apparent_temperature,precipitation_probability,wind_speed_10m,weather_code&timezone=auto&start_date=${date}&end_date=${date}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error("Wetter gerade nicht abrufbar");
  const j: any = await r.json();
  const hh = j.hourly;
  const hours: Hour[] = (hh.time as string[]).map((t, i) => ({
    time: t.slice(11, 16), hour: Number(t.slice(11, 13)), temp: Math.round(hh.temperature_2m[i]), feels: Math.round(hh.apparent_temperature[i]),
    rain: hh.precipitation_probability[i] ?? 0, wind: Math.round(hh.wind_speed_10m[i]), code: hh.weather_code[i],
  }));
  const cands = hours.filter((h) => h.hour >= fromHour && h.hour < toHour && isFree(h.hour));
  const top = cands.slice().sort((a, b) => runScore(b) - runScore(a))[0];
  const why = top
    ? [`${top.temp} °C`, top.feels !== top.temp ? `gefühlt ${top.feels} °C` : null, top.rain <= 20 ? "trocken" : `${top.rain} % Regenrisiko`, top.wind > 25 ? `Wind ${top.wind} km/h` : null, sky(top.code)]
      .filter(Boolean).join(", ")
    : "";
  return { place: loc.name, hours, best: top ? { ...top, why } : null };
}
