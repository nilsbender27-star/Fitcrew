// Apple-Health-Import. Auf dem iPhone: Health-App → Profilbild → „Alle Gesundheitsdaten exportieren“.
// Das ergibt export.zip. Die Datei wird komplett im Browser gelesen (auch große Exporte, Stück für Stück),
// an den Server gehen nur Tageswerte und Trainings. Daten, die schon von Garmin kommen, werden übersprungen.

import { api } from "./api";

type Workout = { start: string; type: string; title: string; durationS: number | null; distanceM: number | null; kcal: number | null; elevationM: number | null };
type Day = { date: string; steps?: number; restingHr?: number; sleepS?: number };
type BodyRow = { date: string; weightKg?: number; bodyFatPct?: number };

const TYPE: Record<string, [string, string]> = {
  Running: ["run", "Lauf"], Walking: ["walk", "Gehen"], Hiking: ["hike", "Wanderung"], Cycling: ["ride", "Radfahrt"], Swimming: ["swim", "Schwimmen"],
  TraditionalStrengthTraining: ["strength", "Krafttraining"], FunctionalStrengthTraining: ["strength", "Funktionelles Training"], HighIntensityIntervalTraining: ["other", "HIIT"],
  Yoga: ["other", "Yoga"], Rowing: ["other", "Rudern"], Elliptical: ["other", "Crosstrainer"], CrossTraining: ["other", "Cross-Training"],
};

/** "2026-12-01 07:00:00 +0100" → Date */
const hkDate = (s: string) => new Date(s.replace(" ", "T").replace(/ ([+-]\d\d)(\d\d)$/, "$1:$2"));
const localDay = (s: string) => s.slice(0, 10);
const attr = (line: string, name: string) => {
  const m = line.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : null;
};

/** Sucht export.xml im ZIP und liefert sie entpackt als Text-Stream. Ohne Bibliothek, mit DecompressionStream. */
async function xmlStream(file: File): Promise<ReadableStream<Uint8Array>> {
  if (!/\.zip$/i.test(file.name)) return file.stream();
  if (typeof DecompressionStream === "undefined") throw new Error("Dieser Browser kann ZIP nicht entpacken. Bitte export.xml aus dem ZIP wählen.");
  const tail = new DataView(await file.slice(Math.max(0, file.size - 66_000)).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("ZIP-Datei nicht lesbar");
  const cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  if (cdOff === 0xffffffff) throw new Error("Der Export ist zu groß für den Import im Browser. Bitte export.xml aus dem ZIP wählen.");
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  for (let p = 0; p < cd.byteLength;) {
    const method = cd.getUint16(p + 10, true), csize = cd.getUint32(p + 20, true), nlen = cd.getUint16(p + 28, true);
    const elen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true), local = cd.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
    if (/(^|\/)export\.xml$/.test(name)) {
      const lh = new DataView(await file.slice(local, local + 30).arrayBuffer());
      const start = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      const body = file.slice(start, start + csize).stream();
      if (method === 0) return body;
      if (method !== 8) throw new Error("Unbekannte ZIP-Kompression");
      return body.pipeThrough(new DecompressionStream("deflate-raw" as CompressionFormat));
    }
    p += 46 + nlen + elen + clen;
  }
  throw new Error("export.xml nicht im ZIP gefunden");
}

export async function importAppleHealth(file: File, sinceYears: number, progress: (msg: string) => void): Promise<{ workouts: number; days: number; body: number }> {
  const since = new Date(Date.now() - sinceYears * 365 * 864e5).toISOString().slice(0, 10);
  const steps = new Map<string, Map<string, number>>(); // Tag → Quelle → Summe (pro Tag die größte Quelle, sonst zählen iPhone und Uhr doppelt)
  const sleep = new Map<string, Map<string, number>>();
  const rhr = new Map<string, number>();
  const body = new Map<string, BodyRow>();
  const workouts: Workout[] = [];
  let cur: Workout | null = null;
  const skipSource = (l: string) => /garmin|connect/i.test(attr(l, "sourceName") ?? "");

  const handle = (l: string) => {
    if (l.includes("<Record ")) {
      const type = attr(l, "type");
      const start = attr(l, "startDate");
      if (!type || !start || localDay(start) < since || skipSource(l)) return;
      const v = Number(attr(l, "value"));
      const src = attr(l, "sourceName") ?? "";
      if (type === "HKQuantityTypeIdentifierStepCount") {
        const m = steps.get(localDay(start)) ?? new Map();
        m.set(src, (m.get(src) ?? 0) + v);
        steps.set(localDay(start), m);
      } else if (type === "HKQuantityTypeIdentifierRestingHeartRate") {
        rhr.set(localDay(start), Math.round(v));
      } else if (type === "HKQuantityTypeIdentifierBodyMass") {
        const kg = attr(l, "unit") === "lb" ? v * 0.4536 : v;
        body.set(localDay(start), { ...body.get(localDay(start)), date: localDay(start), weightKg: Math.round(kg * 10) / 10 });
      } else if (type === "HKQuantityTypeIdentifierBodyFatPercentage") {
        body.set(localDay(start), { ...body.get(localDay(start)), date: localDay(start), bodyFatPct: Math.round(v * 1000) / 10 });
      } else if (type === "HKCategoryTypeIdentifierSleepAnalysis" && /Asleep/.test(attr(l, "value") ?? "")) {
        const end = attr(l, "endDate");
        if (!end) return;
        const s = (hkDate(end).getTime() - hkDate(start).getTime()) / 1000;
        const m = sleep.get(localDay(end)) ?? new Map();
        m.set(src, (m.get(src) ?? 0) + s);
        sleep.set(localDay(end), m);
      }
    } else if (l.includes("<Workout ")) {
      const start = attr(l, "startDate");
      if (!start || localDay(start) < since || skipSource(l)) return;
      const kind = (attr(l, "workoutActivityType") ?? "").replace("HKWorkoutActivityType", "");
      const [type, title] = TYPE[kind] ?? ["other", "Training"];
      const dur = Number(attr(l, "duration"));
      const unit = attr(l, "durationUnit");
      const dist = attr(l, "totalDistance");
      const kcal = attr(l, "totalEnergyBurned");
      cur = {
        start: hkDate(start).toISOString(), type, title, durationS: dur ? Math.round(unit === "min" ? dur * 60 : unit === "hr" ? dur * 3600 : dur) : null,
        distanceM: dist ? Number(dist) * (attr(l, "totalDistanceUnit") === "mi" ? 1609.34 : attr(l, "totalDistanceUnit") === "m" ? 1 : 1000) : null,
        kcal: kcal ? Math.round(Number(kcal)) : null, elevationM: null,
      };
      if (l.trimEnd().endsWith("/>")) (workouts.push(cur), (cur = null));
    } else if (cur && l.includes("<WorkoutStatistics ")) {
      const t = attr(l, "type") ?? "";
      const sum = Number(attr(l, "sum"));
      if (/Distance/.test(t) && !cur.distanceM && sum) cur.distanceM = sum * (attr(l, "unit") === "mi" ? 1609.34 : attr(l, "unit") === "m" ? 1 : 1000);
      if (/ActiveEnergyBurned/.test(t) && !cur.kcal && sum) cur.kcal = Math.round(sum);
    } else if (cur && l.includes("HKElevationAscended")) {
      const m = l.match(/value="([\d.]+) ?(cm|m)?"/);
      if (m) cur.elevationM = Math.round(Number(m[1]) / (m[2] === "cm" ? 100 : 1));
    } else if (cur && l.includes("</Workout>")) {
      workouts.push(cur);
      cur = null;
    }
  };

  const reader = (await xmlStream(file)).pipeThrough(new TextDecoderStream() as unknown as TransformStream<Uint8Array, string>).getReader();
  let rest = "";
  let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    const lines = (rest + value).split("\n");
    rest = lines.pop() ?? "";
    for (const l of lines) handle(l);
    progress(`Lese Export … ${Math.round(bytes / 1e6)} MB`);
  }
  handle(rest);

  const maxOf = (m: Map<string, number>) => Math.max(...m.values());
  const days = new Map<string, Day>();
  for (const [d, m] of steps) days.set(d, { ...days.get(d), date: d, steps: Math.round(maxOf(m)) });
  for (const [d, v] of rhr) days.set(d, { ...days.get(d), date: d, restingHr: v });
  for (const [d, m] of sleep) days.set(d, { ...days.get(d), date: d, sleepS: Math.round(Math.min(maxOf(m), 86400)) });
  const w = workouts.filter((x) => !x.distanceM || x.distanceM < 2_000_000);
  await uploadHealth({ workouts: w, days: [...days.values()], body: [...body.values()] }, { progress });
  return { workouts: w.length, days: days.size, body: body.size };
}

export type HealthRows = { workouts: Workout[]; days: Day[]; body: BodyRow[] };

/** Schickt Trainings und Tageswerte in Paketen an den Server. live = laufender Abgleich aus der iPhone-App. */
export async function uploadHealth(rows: HealthRows, { progress, live = false }: { progress?: (msg: string) => void; live?: boolean } = {}) {
  const items: { kind: keyof HealthRows; row: unknown }[] = [
    ...rows.workouts.map((row) => ({ kind: "workouts" as const, row })),
    ...rows.days.map((row) => ({ kind: "days" as const, row })),
    ...rows.body.map((row) => ({ kind: "body" as const, row })),
  ];
  for (let i = 0; i < items.length; i += 400) {
    const chunk = items.slice(i, i + 400);
    const of = (kind: keyof HealthRows) => chunk.filter((x) => x.kind === kind).map((x) => x.row);
    progress?.(`Speichere … ${Math.min(items.length, i + 400)} von ${items.length}`);
    await api("/import/apple-health", { body: { workouts: of("workouts"), days: of("days"), body: of("body"), live, last: i + 400 >= items.length } });
  }
}
