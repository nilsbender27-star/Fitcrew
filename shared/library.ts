// Übungsbibliothek und Trainingsplan-Generator. Reine Daten und Logik, läuft im Worker und in der App.

import { addDays, weekStart } from "./logic";

export type LibExercise = { name: string; group: string; equipment: string; how: string; tips: string };

export const MUSCLE_GROUPS = ["Brust", "Rücken", "Beine", "Schultern", "Arme", "Rumpf", "Ganzkörper"] as const;

export const LIBRARY: LibExercise[] = [
  { name: "Bankdrücken", group: "Brust", equipment: "Langhantel", how: "Auf der Bank liegen, Füße fest am Boden, Schulterblätter zusammen. Stange kontrolliert zur unteren Brust senken und gerade nach oben drücken.", tips: "Handgelenke über den Ellbogen halten, Po bleibt auf der Bank." },
  { name: "Schrägbankdrücken Kurzhantel", group: "Brust", equipment: "Kurzhanteln", how: "Bank auf 30 bis 45 Grad. Hanteln neben der Brust starten und schräg über der Brust zusammenführen.", tips: "Unten kurz dehnen, nicht abfedern." },
  { name: "Liegestütze", group: "Brust", equipment: "ohne", how: "Hände etwas weiter als schulterbreit, Körper bildet eine Linie. Brust bis knapp über den Boden senken und hochdrücken.", tips: "Bauch und Po anspannen, Ellbogen etwa 45 Grad vom Körper." },
  { name: "Dips", group: "Brust", equipment: "Barren", how: "Am Barren stützen, Oberkörper leicht nach vorn. Bis die Oberarme waagerecht sind absenken, dann hochdrücken.", tips: "Schultern weg von den Ohren halten." },
  { name: "Klimmzüge", group: "Rücken", equipment: "Stange", how: "Aus dem Hang mit gestreckten Armen die Brust zur Stange ziehen, kontrolliert ablassen.", tips: "Erst die Schulterblätter nach unten ziehen, dann die Arme beugen. Mit Band erleichtern." },
  { name: "Latziehen", group: "Rücken", equipment: "Kabelzug", how: "Stange schulterbreit greifen und zur oberen Brust ziehen, Ellbogen zeigen nach unten.", tips: "Nicht mit dem Oberkörper nach hinten schwingen." },
  { name: "Langhantelrudern", group: "Rücken", equipment: "Langhantel", how: "Oberkörper etwa 45 Grad vorgebeugt, Rücken gerade. Stange zum Bauchnabel ziehen und ablassen.", tips: "Knie leicht gebeugt, Blick schräg nach unten." },
  { name: "Kurzhantelrudern einarmig", group: "Rücken", equipment: "Kurzhantel", how: "Hand und Knie auf der Bank abstützen. Hantel Richtung Hüfte ziehen.", tips: "Ellbogen nah am Körper, Rumpf nicht verdrehen." },
  { name: "Kreuzheben", group: "Rücken", equipment: "Langhantel", how: "Stange über der Fußmitte, hüftbreit stehen. Mit geradem Rücken die Stange am Körper entlang hochziehen, bis Hüfte und Knie gestreckt sind.", tips: "Stange nah am Bein, oben nicht ins Hohlkreuz gehen." },
  { name: "Kniebeuge", group: "Beine", equipment: "Langhantel", how: "Stange auf dem oberen Rücken, schulterbreit stehen. Hüfte nach hinten unten, bis die Oberschenkel mindestens waagerecht sind, dann hochdrücken.", tips: "Knie zeigen in Richtung Zehen, Fersen bleiben am Boden." },
  { name: "Goblet Squat", group: "Beine", equipment: "Kurzhantel", how: "Hantel vor der Brust halten und tief in die Hocke gehen, Oberkörper aufrecht.", tips: "Gut zum Lernen der Kniebeuge." },
  { name: "Beinpresse", group: "Beine", equipment: "Maschine", how: "Füße schulterbreit auf der Platte, Platte kontrolliert absenken bis etwa 90 Grad im Knie, dann wegdrücken.", tips: "Knie oben nicht ganz durchstrecken, unterer Rücken bleibt am Polster." },
  { name: "Ausfallschritte", group: "Beine", equipment: "Kurzhanteln", how: "Großer Schritt nach vorn, hinteres Knie bis knapp über den Boden senken, zurück in den Stand.", tips: "Vorderes Knie über dem Fuß, Oberkörper aufrecht." },
  { name: "Rumänisches Kreuzheben", group: "Beine", equipment: "Langhantel", how: "Mit leicht gebeugten Knien die Hüfte nach hinten schieben und die Stange bis unter die Knie senken, dann Hüfte nach vorn.", tips: "Dehnung hinten im Oberschenkel spüren, Rücken bleibt gerade." },
  { name: "Wadenheben", group: "Beine", equipment: "ohne", how: "Auf einer Stufe stehen, Fersen tief senken und auf die Zehenspitzen drücken.", tips: "Oben eine Sekunde halten." },
  { name: "Hip Thrust", group: "Beine", equipment: "Langhantel", how: "Schultern an der Bank, Stange auf der Hüfte. Hüfte hochdrücken, bis der Körper von Knie bis Schulter gerade ist.", tips: "Kinn leicht zur Brust, oben den Po fest anspannen." },
  { name: "Schulterdrücken", group: "Schultern", equipment: "Langhantel", how: "Im Stand die Stange von der oberen Brust gerade über den Kopf drücken.", tips: "Bauch und Po fest, nicht nach hinten lehnen." },
  { name: "Seitheben", group: "Schultern", equipment: "Kurzhanteln", how: "Hanteln seitlich bis auf Schulterhöhe heben, Ellbogen leicht gebeugt, langsam senken.", tips: "Leichtes Gewicht, kein Schwung." },
  { name: "Face Pulls", group: "Schultern", equipment: "Kabelzug", how: "Seil auf Kopfhöhe zum Gesicht ziehen und die Hände dabei nach außen drehen.", tips: "Gut für die Schultergesundheit, gern am Ende jeder Einheit." },
  { name: "Bizepscurls", group: "Arme", equipment: "Kurzhanteln", how: "Ellbogen am Körper, Hanteln nach oben beugen und langsam senken.", tips: "Oberkörper ruhig halten." },
  { name: "Hammercurls", group: "Arme", equipment: "Kurzhanteln", how: "Wie Bizepscurls, aber die Handflächen zeigen zueinander.", tips: "Trainiert auch den Unterarm." },
  { name: "Trizepsdrücken am Kabel", group: "Arme", equipment: "Kabelzug", how: "Ellbogen am Körper, Seil oder Stange nach unten strecken.", tips: "Nur der Unterarm bewegt sich." },
  { name: "French Press", group: "Arme", equipment: "SZ-Stange", how: "Auf der Bank liegend die Stange hinter die Stirn senken und wieder strecken.", tips: "Ellbogen zeigen zur Decke." },
  { name: "Plank", group: "Rumpf", equipment: "ohne", how: "Auf Unterarmen und Zehen stützen, Körper in einer Linie halten.", tips: "Nicht durchhängen, ruhig weiteratmen." },
  { name: "Seitstütz", group: "Rumpf", equipment: "ohne", how: "Seitlich auf einem Unterarm stützen, Hüfte oben halten.", tips: "Schulter über dem Ellbogen." },
  { name: "Hängendes Beinheben", group: "Rumpf", equipment: "Stange", how: "An der Stange hängen und die Beine kontrolliert nach vorn oben heben.", tips: "Nicht schwingen, Becken aktiv einrollen." },
  { name: "Dead Bug", group: "Rumpf", equipment: "ohne", how: "Auf dem Rücken, Arme und Beine nach oben. Gegengleich Arm und Bein strecken, unterer Rücken bleibt am Boden.", tips: "Langsam und mit Ausatmen." },
  { name: "Kettlebell Swing", group: "Ganzkörper", equipment: "Kettlebell", how: "Kettlebell zwischen den Beinen schwingen und mit einem kräftigen Hüftstoß auf Brusthöhe bringen.", tips: "Kraft kommt aus der Hüfte, nicht aus den Armen." },
  { name: "Burpees", group: "Ganzkörper", equipment: "ohne", how: "Aus dem Stand in die Hocke, Beine nach hinten in den Liegestütz, zurück und hochspringen.", tips: "Gleichmäßiges Tempo statt Vollgas am Anfang." },
  { name: "Farmers Walk", group: "Ganzkörper", equipment: "Kurzhanteln", how: "Schwere Hanteln seitlich halten und aufrecht eine Strecke gehen.", tips: "Schultern unten, kleine Schritte." },
];

export const findExercise = (name: string) => LIBRARY.find((e) => e.name.toLowerCase() === name.trim().toLowerCase()) ?? null;

// ---------- Trainingsplan-Generator ----------

export type Goal = "muscle" | "strength" | "fit" | "run5k" | "run10k" | "hm";
export const GOALS: Record<Goal, string> = {
  muscle: "Muskelaufbau",
  strength: "Maximalkraft",
  fit: "Fit werden (Kraft und Ausdauer)",
  run5k: "5 km laufen",
  run10k: "10 km laufen",
  hm: "Halbmarathon",
};

export type GenTemplate = { key: string; name: string; kind: string; note: string; exercises: { name: string; sets: number; reps: number; weightKg: number }[] };
export type GenSession = { date: string; kind: string; title: string; detail: string; templateKey?: string; durationMin: number };
export type GeneratedPlan = { title: string; goal: string; summary: string; templates: GenTemplate[]; sessions: GenSession[] };

const ex = (name: string, sets: number, reps: number) => ({ name, sets, reps, weightKg: 0 });

function strengthTemplates(goal: Goal, days: number, beginner: boolean): GenTemplate[] {
  const [sets, reps] = goal === "strength" ? [5, 5] : goal === "fit" ? [3, 12] : beginner ? [3, 10] : [4, 8];
  const note = goal === "strength" ? "3 min Pause bei den großen Übungen" : goal === "fit" ? "60 s Pause, zügig durch" : "90 s Pause zwischen den Sätzen";
  const full = (k: string, n: string, list: [string, number?][]) => ({ key: k, name: n, kind: "strength", note, exercises: list.map(([e, r]) => ex(e, sets, r ?? reps)) });
  if (days <= 2 || goal === "fit") {
    return [
      full("A", "Ganzkörper A", [["Kniebeuge"], ["Bankdrücken"], ["Langhantelrudern"], ["Schulterdrücken"], ["Plank", 1]]),
      full("B", "Ganzkörper B", [["Kreuzheben"], ["Klimmzüge"], ["Schrägbankdrücken Kurzhantel"], ["Ausfallschritte"], ["Hängendes Beinheben"]]),
    ].slice(0, Math.max(1, Math.min(2, days)));
  }
  if (days === 3) {
    return [
      full("push", "Push", [["Bankdrücken"], ["Schulterdrücken"], ["Schrägbankdrücken Kurzhantel"], ["Seitheben", 12], ["Trizepsdrücken am Kabel", 12]]),
      full("pull", "Pull", [["Kreuzheben"], ["Klimmzüge"], ["Langhantelrudern"], ["Face Pulls", 15], ["Bizepscurls", 12]]),
      full("legs", "Beine", [["Kniebeuge"], ["Rumänisches Kreuzheben"], ["Beinpresse"], ["Wadenheben", 15], ["Plank", 1]]),
    ];
  }
  return [
    full("upA", "Oberkörper A", [["Bankdrücken"], ["Langhantelrudern"], ["Schulterdrücken"], ["Latziehen"], ["Bizepscurls", 12]]),
    full("lowA", "Unterkörper A", [["Kniebeuge"], ["Rumänisches Kreuzheben"], ["Ausfallschritte"], ["Wadenheben", 15], ["Plank", 1]]),
    full("upB", "Oberkörper B", [["Schrägbankdrücken Kurzhantel"], ["Klimmzüge"], ["Dips"], ["Face Pulls", 15], ["Trizepsdrücken am Kabel", 12]]),
    full("lowB", "Unterkörper B", [["Kreuzheben"], ["Beinpresse"], ["Hip Thrust"], ["Goblet Squat"], ["Hängendes Beinheben"]]),
  ];
}

/** Lauf-Einheiten einer Woche, über die Wochen langsam länger. Woche 4 ist eine leichtere Erholungswoche. */
function runWeek(goal: Goal, week: number, runs: number, beginner: boolean): { title: string; detail: string; min: number }[] {
  const deload = week % 4 === 3;
  const step = deload ? Math.max(0, week - 2) : week;
  const longKm = { run5k: 4, run10k: 7, hm: 10, muscle: 5, strength: 5, fit: 5 }[goal] + step * (goal === "hm" ? 1.5 : 1) - (beginner ? 1 : 0);
  const easyMin = (beginner ? 25 : 35) + step * 5;
  const list = [
    { title: "Lockerer Lauf", detail: `${easyMin} min ruhig, Zone 2`, min: easyMin },
    { title: "Intervalle", detail: goal === "run5k" || beginner ? `${4 + step} × 400 m zügig, 2 min Trabpause` : `${4 + Math.min(step, 4)} × 800 m im 10-km-Tempo, 2 min Trabpause`, min: 45 },
    { title: "Langer Lauf", detail: `${Math.round(longKm)} km entspannt`, min: Math.round(longKm * 6.5) },
    { title: "Tempolauf", detail: `${15 + step * 3} min im Schwellentempo, davor und danach 10 min locker`, min: 40 + step * 3 },
    { title: "Lockerer Lauf", detail: `${easyMin - 5} min ruhig`, min: easyMin - 5 },
  ];
  // Reihenfolge nach Anzahl: 1 Lauf = lang, 2 = locker + lang, 3 = locker + Intervalle + lang, ...
  const pick = runs <= 1 ? [2] : runs === 2 ? [0, 2] : runs === 3 ? [0, 1, 2] : runs === 4 ? [0, 1, 4, 2] : [0, 1, 4, 3, 2];
  return pick.map((i) => list[i]);
}

/**
 * Baut aus Ziel, Wochentagen (0 = Montag) und Wochenzahl einen Plan.
 * Kraftziele: feste Trainingspläne (Vorlagen) im Wechsel. Laufziele: Laufeinheiten mit Steigerung.
 * "fit": Kraft und Laufen im Wechsel.
 */
export function generatePlan(opts: { goal: Goal; weekdays: number[]; weeks: number; start: string; beginner: boolean }): GeneratedPlan {
  const days = [...new Set(opts.weekdays)].filter((d) => d >= 0 && d <= 6).sort();
  if (!days.length) throw new Error("Mindestens einen Trainingstag wählen");
  const weeks = Math.max(1, Math.min(12, Math.round(opts.weeks)));
  const runGoal = opts.goal === "run5k" || opts.goal === "run10k" || opts.goal === "hm";
  const strengthDays = runGoal ? (days.length >= 4 ? 1 : 0) : opts.goal === "fit" ? Math.ceil(days.length / 2) : days.length;
  const runDays = days.length - strengthDays;
  const templates = strengthDays ? strengthTemplates(opts.goal, strengthDays, opts.beginner) : [];
  const first = weekStart(opts.start);
  const sessions: GenSession[] = [];
  let tplIdx = 0;
  for (let w = 0; w < weeks; w++) {
    const runs = runWeek(opts.goal, w, runDays, opts.beginner);
    // Kraft und Laufen verteilen, der lange Lauf liegt am letzten Lauftag der Woche
    const kinds = days.map((_, i): "run" | "strength" => {
      if (opts.goal === "fit") return i % 2 === 0 ? "strength" : "run";
      if (runGoal) return strengthDays && i === Math.floor(days.length / 2) ? "strength" : "run";
      return "strength";
    });
    let r = 0;
    days.forEach((d, i) => {
      const date = addDays(first, w * 7 + d);
      if (date < opts.start) return;
      if (kinds[i] === "strength" && templates.length) {
        const t = templates[tplIdx++ % templates.length];
        sessions.push({ date, kind: "strength", title: t.name, detail: `${t.exercises.length} Übungen`, templateKey: t.key, durationMin: opts.goal === "fit" ? 45 : 60 });
      } else {
        const run = runs[r++ % Math.max(1, runs.length)] ?? { title: "Lockerer Lauf", detail: "30 min ruhig", min: 30 };
        sessions.push({ date, kind: "run", title: run.title, detail: run.detail, durationMin: run.min });
      }
    });
  }
  const level = opts.beginner ? "Einstieg" : "Fortgeschritten";
  return {
    title: `${GOALS[opts.goal]} · ${weeks} Wochen`,
    goal: GOALS[opts.goal],
    summary: `${days.length} Trainingstage pro Woche, ${level}.` + (templates.length ? ` ${templates.length} feste Kraftpläne (${templates.map((t) => t.name).join(", ")}) im Wechsel.` : "") + (runDays ? " Laufumfang steigt langsam, jede 4. Woche ist leichter." : ""),
    templates,
    sessions,
  };
}

// ---------- CSV ----------

/** CSV mit Semikolon (öffnet in deutschem Excel direkt richtig), Felder bei Bedarf in Anführungszeichen. */
export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) => {
    if (v == null) return "";
    let s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
    if (/^[=+\-@]/.test(s) && typeof v !== "number") s = "'" + s; // keine Formeln in Excel ausführen
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [cols.join(";"), ...rows.map((r) => cols.map((c) => cell(r[c])).join(";"))].join("\r\n") + "\r\n";
}

// ---------- Verletzungs-Tagebuch ----------

/** Welche Übungen bei einer Verletzung erst einmal pausieren. Lässt sich pro Eintrag anpassen. */
export const INJURY_AREAS: Record<string, { exercises: string[]; running: boolean }> = {
  Schulter: { exercises: ["Bankdrücken", "Schrägbankdrücken Kurzhantel", "Liegestütze", "Dips", "Schulterdrücken", "Seitheben", "Klimmzüge", "Latziehen", "French Press", "Burpees"], running: false },
  Ellbogen: { exercises: ["Bizepscurls", "Hammercurls", "Trizepsdrücken am Kabel", "French Press", "Dips", "Klimmzüge"], running: false },
  Handgelenk: { exercises: ["Liegestütze", "Bankdrücken", "Burpees", "Bizepscurls", "Plank"], running: false },
  "Unterer Rücken": { exercises: ["Kreuzheben", "Rumänisches Kreuzheben", "Langhantelrudern", "Kniebeuge", "Kettlebell Swing", "Hängendes Beinheben"], running: false },
  Hüfte: { exercises: ["Kniebeuge", "Ausfallschritte", "Hip Thrust", "Kreuzheben", "Goblet Squat"], running: true },
  Knie: { exercises: ["Kniebeuge", "Goblet Squat", "Beinpresse", "Ausfallschritte", "Burpees"], running: true },
  Sprunggelenk: { exercises: ["Wadenheben", "Ausfallschritte", "Burpees", "Farmers Walk"], running: true },
};

/** Ob eine Übung wegen offener Verletzungen pausiert. Liefert den Bereich oder null. */
export function pausedBy(name: string, injuries: { area: string; exercises: string[] }[]): string | null {
  const n = name.trim().toLowerCase();
  return injuries.find((i) => i.exercises.some((e) => e.toLowerCase() === n))?.area ?? null;
}

// ---------- Aufwärm- und Dehnroutinen ----------

export type Routine = { id: string; name: string; note: string; steps: { name: string; seconds: number; how: string }[] };

export const ROUTINES: Routine[] = [
  {
    id: "warm-run", name: "Aufwärmen vor dem Laufen", note: "5 Minuten, danach locker loslaufen",
    steps: [
      { name: "Auf der Stelle gehen", seconds: 45, how: "Locker gehen, Arme mitschwingen." },
      { name: "Beinpendel vorn und hinten", seconds: 40, how: "An der Wand festhalten, Bein locker vor und zurück schwingen. Nach der Hälfte Seite wechseln." },
      { name: "Beinpendel seitlich", seconds: 40, how: "Bein vor dem Körper seitlich hin und her schwingen. Seite wechseln." },
      { name: "Kniehebelauf", seconds: 30, how: "Auf der Stelle, Knie zügig bis Hüfthöhe." },
      { name: "Anfersen", seconds: 30, how: "Fersen locker Richtung Po." },
      { name: "Ausfallschritt mit Drehung", seconds: 45, how: "Großer Schritt nach vorn, Oberkörper zur Seite des vorderen Beins drehen. Abwechselnd." },
      { name: "Hüftkreisen", seconds: 30, how: "Hände an die Hüfte, große Kreise in beide Richtungen." },
      { name: "Fußgelenke kreisen", seconds: 30, how: "Abwechselnd jeden Fuß kreisen." },
    ],
  },
  {
    id: "warm-strength", name: "Aufwärmen vor dem Krafttraining", note: "6 Minuten, danach 1 bis 2 leichte Sätze der ersten Übung",
    steps: [
      { name: "Hampelmann", seconds: 45, how: "Locker und gleichmäßig." },
      { name: "Armkreisen", seconds: 40, how: "Große Kreise vorwärts, dann rückwärts." },
      { name: "Katze und Kuh", seconds: 40, how: "Im Vierfüßlerstand Rücken abwechselnd rund und lang machen." },
      { name: "Goblet Squat ohne Gewicht", seconds: 45, how: "Tief in die Hocke, unten kurz halten, Ellbogen drücken die Knie leicht nach außen." },
      { name: "Weltbeste Dehnung", seconds: 60, how: "Ausfallschritt, Hand innen neben den Fuß, anderen Arm zur Decke drehen. Seite wechseln." },
      { name: "Liegestütze langsam", seconds: 40, how: "Ruhig und sauber, gern auf den Knien." },
      { name: "Band oder Besenstiel überkopf", seconds: 40, how: "Mit gestreckten Armen langsam vor und hinter den Körper führen." },
      { name: "Glute Bridge", seconds: 40, how: "Auf dem Rücken, Füße aufgestellt, Hüfte heben und senken." },
    ],
  },
  {
    id: "stretch", name: "Dehnen nach dem Training", note: "Etwa 8 Minuten, jede Position ruhig halten",
    steps: [
      { name: "Wade links", seconds: 30, how: "Hände an die Wand, linkes Bein gestreckt nach hinten, Ferse am Boden." },
      { name: "Wade rechts", seconds: 30, how: "Wie links." },
      { name: "Oberschenkel vorn links", seconds: 30, how: "Im Stand Ferse zum Po ziehen, Knie zeigt nach unten." },
      { name: "Oberschenkel vorn rechts", seconds: 30, how: "Wie links." },
      { name: "Oberschenkel hinten", seconds: 45, how: "Im Sitzen Beine gestreckt, mit geradem Rücken nach vorn neigen." },
      { name: "Hüftbeuger links", seconds: 30, how: "Tiefer Ausfallschritt, hinteres Knie am Boden, Hüfte nach vorn schieben." },
      { name: "Hüftbeuger rechts", seconds: 30, how: "Wie links." },
      { name: "Taube links", seconds: 45, how: "Vorderes Bein angewinkelt vor dem Körper, hinteres lang. Oberkörper sinken lassen." },
      { name: "Taube rechts", seconds: 45, how: "Wie links." },
      { name: "Brust an der Wand", seconds: 30, how: "Unterarm an die Wand, Körper langsam wegdrehen. Danach Seite wechseln." },
      { name: "Kindhaltung", seconds: 60, how: "Knien, Po auf die Fersen, Arme lang nach vorn, ruhig atmen." },
    ],
  },
  {
    id: "mobility", name: "Mobility für den Alltag", note: "10 Minuten, gut an Ruhetagen",
    steps: [
      { name: "Nacken lockern", seconds: 40, how: "Kopf langsam zur Seite neigen, dann sanft nach vorn rollen." },
      { name: "Brustwirbelsäule drehen", seconds: 60, how: "Seitlich liegen, Knie angewinkelt, oberen Arm weit nach hinten öffnen. Seite wechseln." },
      { name: "Katze und Kuh", seconds: 45, how: "Langsam im Rhythmus des Atems." },
      { name: "90/90 Hüfte", seconds: 60, how: "Im Sitzen beide Beine 90 Grad gebeugt, Knie abwechselnd zur anderen Seite kippen." },
      { name: "Tiefe Hocke halten", seconds: 60, how: "So tief es geht, Fersen am Boden, ruhig atmen." },
      { name: "Schulter-Durchzug", seconds: 45, how: "Band oder Handtuch mit weitem Griff über den Kopf nach hinten führen." },
      { name: "Fußgelenk-Mobilisation", seconds: 60, how: "Halbkniend Knie über die Zehen nach vorn schieben, Ferse bleibt am Boden. Seite wechseln." },
      { name: "Kindhaltung", seconds: 60, how: "Ruhig atmen und loslassen." },
    ],
  },
];
