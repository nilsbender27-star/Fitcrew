// Dateien werden im Browser gelesen, damit der Worker (10 ms CPU im Free-Plan) nichts parsen muss.

export type ParsedActivity = {
  type: string;
  title: string;
  startTime: string;
  durationS: number | null;
  distanceM: number | null;
  elevationM: number | null;
  avgHr: number | null;
  device: string | null;
  route: [number, number][];
};

const R = 6371000;
function dist([la1, lo1]: [number, number], [la2, lo2]: [number, number]) {
  const toR = Math.PI / 180;
  const dLa = (la2 - la1) * toR, dLo = (lo2 - lo1) * toR;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * toR) * Math.cos(la2 * toR) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function parseGpx(xml: string): ParsedActivity {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Die GPX-Datei ist kaputt");
  const pts = [...doc.getElementsByTagName("trkpt")];
  if (pts.length < 2) throw new Error("In der GPX-Datei ist keine Strecke");
  const route: [number, number][] = pts.map((p) => [Number(p.getAttribute("lat")), Number(p.getAttribute("lon"))]);
  const times = pts.map((p) => p.getElementsByTagName("time")[0]?.textContent).filter(Boolean) as string[];
  const eles = pts.map((p) => Number(p.getElementsByTagName("ele")[0]?.textContent)).filter((v) => Number.isFinite(v));
  const hrs = pts
    .map((p) => Number([...p.getElementsByTagName("*")].find((e) => e.localName === "hr")?.textContent))
    .filter((v) => Number.isFinite(v) && v > 0);
  let d = 0;
  for (let i = 1; i < route.length; i++) d += dist(route[i - 1], route[i]);
  let gain = 0;
  for (let i = 1; i < eles.length; i++) if (eles[i] > eles[i - 1]) gain += eles[i] - eles[i - 1];
  const typeText = (doc.getElementsByTagName("type")[0]?.textContent ?? "").toLowerCase();
  const start = times[0] ?? new Date().toISOString();
  return {
    type: /bik|cycl|ride/.test(typeText) ? "ride" : /hik/.test(typeText) ? "hike" : /walk/.test(typeText) ? "walk" : "run",
    title: doc.getElementsByTagName("name")[0]?.textContent?.trim() || "Hochgeladene Aktivität",
    startTime: new Date(start).toISOString(),
    durationS: times.length > 1 ? Math.round((new Date(times[times.length - 1]).getTime() - new Date(start).getTime()) / 1000) : null,
    distanceM: Math.round(d),
    elevationM: eles.length ? Math.round(gain) : null,
    avgHr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    device: doc.documentElement.getAttribute("creator"),
    route,
  };
}

const SPORT: Record<string, string> = { running: "run", cycling: "ride", swimming: "swim", training: "strength", walking: "walk", hiking: "hike" };
const SEMI = 180 / 2 ** 31;

export async function parseFit(buf: ArrayBuffer): Promise<ParsedActivity> {
  const { Decoder, Stream } = await import("@garmin/fitsdk");
  const decoder = new Decoder(Stream.fromArrayBuffer(buf));
  if (!decoder.isFIT()) throw new Error("Das ist keine FIT-Datei");
  const { messages, errors } = decoder.read();
  if (errors.length && !messages.sessionMesgs?.length) throw new Error("Die FIT-Datei konnte nicht gelesen werden");
  const s: any = messages.sessionMesgs?.[0] ?? {};
  const route: [number, number][] = (messages.recordMesgs ?? [])
    .filter((r: any) => r.positionLat != null && r.positionLong != null)
    .map((r: any) => [r.positionLat * SEMI, r.positionLong * SEMI]);
  const sport = String(s.sport ?? "");
  const device: any = messages.deviceInfoMesgs?.find((d: any) => d.deviceIndex === "creator") ?? messages.fileIdMesgs?.[0];
  return {
    type: SPORT[sport] ?? "other",
    title: s.sportProfileName || (SPORT[sport] === "run" ? "Lauf" : SPORT[sport] === "ride" ? "Radfahrt" : "Aktivität"),
    startTime: new Date(s.startTime ?? messages.recordMesgs?.[0]?.timestamp ?? Date.now()).toISOString(),
    durationS: s.totalTimerTime != null ? Math.round(s.totalTimerTime) : null,
    distanceM: s.totalDistance != null ? Math.round(s.totalDistance) : null,
    elevationM: s.totalAscent ?? null,
    avgHr: s.avgHeartRate ?? null,
    device: device?.manufacturer ? String(device.manufacturer) : null,
    route,
  };
}

export async function parseFile(file: File): Promise<ParsedActivity> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".gpx")) return parseGpx(await file.text());
  if (name.endsWith(".fit")) return parseFit(await file.arrayBuffer());
  throw new Error("Bitte eine .fit- oder .gpx-Datei wählen");
}
