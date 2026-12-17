import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { TYPE_LABEL, todayIso, useLoad } from "../util";
import { GOALS, type GeneratedPlan, type Goal } from "../../shared/library";
import { Sheet, beep, fmtDate, mmss, useTick } from "../ui";

type Notify = (m: string) => void;

// ---------- Pausen-Timer ----------

const REST_KEY = "fitcrew-rest-s";
export const restDefault = () => Number(localStorage.getItem(REST_KEY) ?? 90);

/** Leiste unten mit Countdown. Startet nach jedem abgehakten Satz, piept und vibriert am Ende. */
export function RestTimer({ endAt, onChange }: { endAt: number | null; onChange: (endAt: number | null) => void }) {
  useTick(endAt != null);
  const fired = useRef<number | null>(null);
  const left = endAt != null ? Math.ceil((endAt - Date.now()) / 1000) : 0;
  useEffect(() => {
    if (endAt != null && left <= 0 && fired.current !== endAt) {
      fired.current = endAt;
      beep();
      setTimeout(() => onChange(null), 1500);
    }
  }, [left, endAt, onChange]);
  if (endAt == null) return null;
  const setDefault = (s: number) => (localStorage.setItem(REST_KEY, String(s)), onChange(Date.now() + s * 1000));
  return (
    <div className="rest-bar" role="timer" aria-live="off">
      <div className="grow">
        <div className="small muted">Pause</div>
        <div className="t" style={{ color: left <= 0 ? "var(--accent)" : undefined }}>{left <= 0 ? "Los!" : mmss(left)}</div>
      </div>
      <select className="input" style={{ width: 82, minHeight: 36 }} aria-label="Standard-Pause" value={restDefault()} onChange={(e) => setDefault(Number(e.target.value))}>
        {[45, 60, 90, 120, 150, 180, 240].map((s) => <option key={s} value={s}>{mmss(s)}</option>)}
      </select>
      <button className="btn ghost small" onClick={() => onChange((endAt ?? Date.now()) + 15_000)}>+15 s</button>
      <button className="btn small" onClick={() => onChange(null)}>Weiter</button>
    </div>
  );
}

// ---------- Sprachsteuerung ----------

const WORDS: Record<string, number> = { eins: 1, ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, fünfzehn: 15, zwanzig: 20 };

/** Liest z. B. „Bankdrücken 80 Kilo 10 Wiederholungen 3 Sätze“. Fehlende Teile bleiben leer. */
export function parseSpoken(text: string): { name?: string; kg?: number; reps?: number; sets?: number } {
  let t = " " + text.toLowerCase().replace(/(\d),(\d)/g, "$1.$2") + " ";
  for (const [w, n] of Object.entries(WORDS)) t = t.replace(new RegExp(`\\s${w}\\s`, "g"), ` ${n} `);
  const grab = (re: RegExp) => {
    const m = t.match(re);
    return m ? Number(m[1]) : undefined;
  };
  const kg = grab(/(\d+(?:\.\d+)?)\s*(?:kilo|kilogramm|kg)/);
  const reps = grab(/(\d+)\s*(?:wiederholungen|wiederholung|wdh|mal|reps)/);
  const sets = grab(/(\d+)\s*(?:sätze|satz|sets)/);
  const name = text.split(/\s\d|\s(?:eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf|zwanzig)\s/i)[0].trim();
  return { name: name && !/^\d/.test(name) ? name.charAt(0).toUpperCase() + name.slice(1) : undefined, kg, reps, sets };
}

type SR = { lang: string; interimResults: boolean; maxAlternatives: number; start(): void; stop(): void; onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null };
const Recognition = (): (new () => SR) | null => (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null;
export const voiceSupported = () => !!Recognition();

/** Mikrofon-Knopf: hört einmal zu und gibt den erkannten Text zurück. */
export function VoiceButton({ onText, notify }: { onText: (t: string) => void; notify: Notify }) {
  const [on, setOn] = useState(false);
  const rec = useRef<SR | null>(null);
  if (!voiceSupported()) return null;
  const start = () => {
    const R = Recognition()!;
    const r = new R();
    r.lang = "de-DE";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => onText(e.results[0][0].transcript as string);
    r.onerror = (e) => notify(e.error === "not-allowed" ? "Mikrofon nicht freigegeben" : "Nicht verstanden, bitte noch mal");
    r.onend = () => setOn(false);
    rec.current = r;
    setOn(true);
    r.start();
  };
  return (
    <button type="button" className={"btn ghost small mic" + (on ? " on" : "")} aria-label={on ? "Zuhören beenden" : "Per Sprache eintragen"} onClick={() => (on ? rec.current?.stop() : start())}>
      {on ? "● hört zu" : "🎤"}
    </button>
  );
}

// ---------- Einheit im Detail: Uhrzeit, Notiz, Fotos, Freunde einladen, im Feed teilen ----------

export type SessionFull = { id: number; date: string; kind: string; title: string; detail: string | null; done: number; time?: string | null; duration_min?: number | null; note?: string | null };

export function SessionSheet({ s, onClose, notify, onChanged }: { s: SessionFull; onClose: () => void; notify: Notify; onChanged: () => void }) {
  const [f, setF] = useState({ time: s.time ?? "", duration: s.duration_min ? String(s.duration_min) : "", note: s.note ?? "" });
  const photos = useLoad<{ photos: { id: number; data: string }[] }>(`/sessions/${s.id}/photos`);
  const friends = useLoad<{ friends: { id: number; name: string }[] }>("/friends");
  const [invite, setInvite] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, msg?: string, close = false) => {
    setBusy(true);
    try {
      await fn();
      if (msg) notify(msg);
      onChanged();
      if (close) onClose();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const addPhoto = async (file: File) => {
    const data = await shrink(file);
    await run(() => api(`/sessions/${s.id}/photos`, { body: { data } }), "Foto gespeichert");
    photos.reload();
  };
  return (
    <Sheet title={s.title} onClose={onClose}>
      <div className="small muted">{[fmtDate(s.date, { weekday: "long", day: "numeric", month: "long" }), TYPE_LABEL[s.kind] ?? s.kind, s.detail].filter(Boolean).join(" · ")}</div>
      <div className="grid2">
        <label className="field">Uhrzeit<input className="input" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
        <label className="field">Dauer (min)<input className="input" inputMode="numeric" value={f.duration} placeholder="60" onChange={(e) => setF({ ...f, duration: e.target.value })} /></label>
      </div>
      <label className="field">Notiz zum Training<textarea className="input" maxLength={2000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Wie lief's? Gefühl, Wetter, was du nächstes Mal anders machst" /></label>
      <button className="btn" disabled={busy} onClick={() => run(() => api(`/sessions/${s.id}`, { method: "PATCH", body: { time: f.time || null, durationMin: f.duration ? Number(f.duration) : null, note: f.note } }), "Gespeichert")}>Speichern</button>

      <div className="label">Fotos</div>
      {photos.data && photos.data.photos.length > 0 && (
        <div className="photos">
          {photos.data.photos.map((p) => (
            <div key={p.id} style={{ position: "relative" }}>
              <img src={p.data} alt="Foto zum Training" />
              <button className="btn danger small" style={{ position: "absolute", top: 4, right: 4, minHeight: 28, padding: "0 8px", background: "var(--card)" }} aria-label="Foto löschen"
                onClick={() => confirm("Foto löschen?") && api(`/photos/${p.id}`, { method: "DELETE" }).then(photos.reload)}>×</button>
            </div>
          ))}
        </div>
      )}
      <label className="btn ghost small" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
        + Foto
        <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && addPhoto(e.target.files[0]).finally(() => (e.target.value = ""))} />
      </label>
      <div className="small muted">Fotos und Notizen siehst nur du.</div>

      {!!friends.data?.friends.length && s.date >= todayIso() && (
        <>
          <div className="label">Gemeinsam trainieren</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {friends.data.friends.map((fr) => (
              <button key={fr.id} className={"pill" + (invite.includes(fr.id) ? " on" : "")} onClick={() => setInvite(invite.includes(fr.id) ? invite.filter((x) => x !== fr.id) : [...invite, fr.id])}>{fr.name}</button>
            ))}
          </div>
          <button className="btn ghost" disabled={busy || !invite.length} onClick={() => run(() => api(`/sessions/${s.id}/invite`, { body: { friendIds: invite, time: f.time || null } }), "Einladung verschickt, steht im Kalender", true)}>
            Einladen{f.time ? ` für ${f.time} Uhr` : ""}
          </button>
        </>
      )}
      {!!s.done && <button className="btn ghost" disabled={busy} onClick={() => run(() => api(`/sessions/${s.id}/share`, { body: {} }), "Im Feed geteilt")}>Im Feed teilen</button>}
      <button className="btn ghost" disabled={busy} onClick={() => run(() => api(`/sessions/${s.id}`, { method: "PATCH", body: { done: !s.done } }), s.done ? "Wieder offen" : "Erledigt 💪", true)}>
        {s.done ? "Als offen markieren" : "Als erledigt markieren"}
      </button>
    </Sheet>
  );
}

/** Verkleinert ein Foto auf höchstens 1080 px und speichert es als JPEG, damit es in die Datenbank passt. */
async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1080 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.8, 0.65, 0.5, 0.35]) {
    const url = c.toDataURL("image/jpeg", q);
    if (url.length < 420_000) return url;
  }
  throw new Error("Foto ist zu groß");
}

// ---------- Plan-Generator ----------

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export function GeneratorSheet({ onClose, notify, onDone }: { onClose: () => void; notify: Notify; onDone: () => void }) {
  const [f, setF] = useState<{ goal: Goal; weekdays: number[]; weeks: number; beginner: boolean }>({ goal: "muscle", weekdays: [0, 2, 4], weeks: 4, beginner: true });
  const [preview, setPreview] = useState<GeneratedPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const show = async () => {
    try {
      setPreview(await api<GeneratedPlan>("/generator/preview", { body: f }));
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const apply = async () => {
    setBusy(true);
    try {
      const r = await api<{ sessions: number }>("/generator/apply", { body: f });
      notify(`${r.sessions} Einheiten eingeplant`);
      onDone();
      onClose();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const set = (patch: Partial<typeof f>) => (setF({ ...f, ...patch }), setPreview(null));
  return (
    <Sheet title="Plan erstellen lassen" onClose={onClose}>
      <label className="field">Dein Ziel
        <select className="input" value={f.goal} onChange={(e) => set({ goal: e.target.value as Goal })}>
          {Object.entries(GOALS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <div className="label">An welchen Tagen hast du Zeit?</div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {DAYS.map((d, i) => (
          <button key={d} className={"pill" + (f.weekdays.includes(i) ? " on" : "")} onClick={() => set({ weekdays: f.weekdays.includes(i) ? f.weekdays.filter((x) => x !== i) : [...f.weekdays, i].sort() })}>{d}</button>
        ))}
      </div>
      <div className="grid2">
        <label className="field">Wochen
          <select className="input" value={f.weeks} onChange={(e) => set({ weeks: Number(e.target.value) })}>
            {[2, 4, 6, 8, 10, 12].map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
        <label className="field">Stand
          <select className="input" value={f.beginner ? "1" : "0"} onChange={(e) => set({ beginner: e.target.value === "1" })}>
            <option value="1">Einstieg</option>
            <option value="0">Fortgeschritten</option>
          </select>
        </label>
      </div>
      {!preview ? (
        <button className="btn" disabled={!f.weekdays.length} onClick={show}>Vorschlag zeigen</button>
      ) : (
        <>
          <div className="card">
            <div className="title">{preview.title}</div>
            <div className="small" style={{ lineHeight: 1.45 }}>{preview.summary}</div>
            {preview.templates.map((t) => (
              <div key={t.key} className="tpl-list">
                <div style={{ fontWeight: 600 }}>{t.name}</div>
                {t.exercises.map((e) => <div key={e.name} className="between small"><span>{e.name}</span><span className="muted">{e.sets} × {e.reps}</span></div>)}
              </div>
            ))}
            <div className="label">Die ersten zwei Wochen</div>
            {preview.sessions.slice(0, f.weekdays.length * 2).map((s, i) => (
              <div key={i} className="between small"><span className="muted" style={{ width: 70 }}>{fmtDate(s.date)}</span><span className="grow">{s.title}</span><span className="muted">{s.detail}</span></div>
            ))}
          </div>
          <div className="small muted">Gewichte trägst du beim ersten Training ein, danach merkt sich der Plan sie. Vorhandene Pläne mit gleichem Namen werden weiterverwendet.</div>
          <button className="btn" disabled={busy} onClick={apply}>Übernehmen ({preview.sessions.length} Einheiten)</button>
        </>
      )}
    </Sheet>
  );
}

/** Kleine Liste der gemerkten Übungsnamen, falls eine Komponente sie braucht. */
export function useInjuries() {
  const r = useLoad<{ injuries: { area: string; exercises: string[]; active: boolean }[] }>("/injuries");
  return (r.data?.injuries ?? []).filter((i) => i.active);
}

