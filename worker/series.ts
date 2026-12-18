// Wiederkehrende Termine (z. B. jeden Dienstag Training mit Alma).
// Jeder Termin einer Reihe ist eine eigene Zeile in meetups mit derselben series_id. Angelegt werden
// Termine bis SERIES_HORIZON_DAYS im Voraus, der stündliche Cron legt bei Reihen ohne Ende nach.
// Vorlage für neue Termine ist immer der letzte Termin der Reihe: Änderungen an „diesem und allen
// folgenden“ wirken also auch auf später angelegte Termine.

import { addDays } from "../shared/logic";
import { SERIES_HORIZON_DAYS, SERIES_MAX_BATCH, seriesDates, type SeriesFreq } from "../shared/series";

export type SeriesRow = { id: number; creator_id: number; freq: SeriesFreq; first_date: string; until: string | null; generated_until: string };
export type OccurrenceTemplate = {
  time: string | null; end_time: string | null; kind: string; title: string; place: string | null; note: string | null; calendar_id: number | null;
};

/** Legt Termine der Reihe an den angegebenen Tagen an, mit denselben Teilnehmern. */
export async function addOccurrences(
  db: D1Database, s: Pick<SeriesRow, "id" | "creator_id">, t: OccurrenceTemplate, parts: { user_id: number; status: string }[], dates: string[],
) {
  const stmts: D1PreparedStatement[] = [];
  for (const d of dates) {
    stmts.push(db.prepare(
      "INSERT INTO meetups (creator_id, date, time, end_time, kind, title, place, note, visibility, calendar_id, series_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'private', ?, ?)",
    ).bind(s.creator_id, d, t.time, t.end_time, t.kind, t.title, t.place, t.note, t.calendar_id, s.id));
    for (const p of parts) {
      stmts.push(db.prepare(
        "INSERT OR IGNORE INTO meetup_participants (meetup_id, user_id, status) SELECT id, ?, ? FROM meetups WHERE series_id = ? AND date = ?",
      ).bind(p.user_id, p.status, s.id, d));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
}

/** Neue Reihe anlegen, mit allen Terminen bis zum Horizont. Gibt die ID des ersten Termins zurück. */
export async function createSeries(
  db: D1Database, creatorId: number, first: string, freq: SeriesFreq, until: string | null, t: OccurrenceTemplate, invite: number[], today: string,
): Promise<{ seriesId: number; firstId: number; count: number }> {
  const horizon = addDays(today > first ? today : first, SERIES_HORIZON_DAYS);
  const dates = seriesDates(first, freq, { to: horizon, until });
  const generated = dates.length >= SERIES_MAX_BATCH ? dates[dates.length - 1] : until && until < horizon ? until : horizon;
  const s = await db.prepare("INSERT INTO meetup_series (creator_id, freq, first_date, until, generated_until) VALUES (?, ?, ?, ?, ?) RETURNING id")
    .bind(creatorId, freq, first, until, generated).first<{ id: number }>();
  await addOccurrences(db, { id: s!.id, creator_id: creatorId }, t, invite.map((user_id) => ({ user_id, status: "invited" })), dates);
  const f = await db.prepare("SELECT id FROM meetups WHERE series_id = ? ORDER BY date LIMIT 1").bind(s!.id).first<{ id: number }>();
  return { seriesId: s!.id, firstId: f!.id, count: dates.length };
}

/** Legt bei laufenden Reihen Termine nach, damit immer SERIES_HORIZON_DAYS im Voraus etwas steht. */
export async function extendSeries(db: D1Database, today: string): Promise<number> {
  const horizon = addDays(today, SERIES_HORIZON_DAYS);
  const { results } = await db.prepare(
    "SELECT * FROM meetup_series WHERE generated_until < ? AND (until IS NULL OR until > generated_until) LIMIT 50",
  ).bind(addDays(horizon, -7)).all<SeriesRow>();
  let added = 0;
  for (const s of results) {
    const last = await db.prepare("SELECT * FROM meetups WHERE series_id = ? ORDER BY date DESC LIMIT 1").bind(s.id).first<OccurrenceTemplate & { id: number; date: string }>();
    if (!last) {
      // Alle Termine gelöscht: Reihe ist vorbei
      await db.prepare("DELETE FROM meetup_series WHERE id = ?").bind(s.id).run();
      continue;
    }
    const after = last.date > s.generated_until ? last.date : s.generated_until;
    const dates = seriesDates(s.first_date, s.freq, { after, to: horizon, until: s.until });
    if (dates.length) {
      const { results: parts } = await db.prepare("SELECT user_id, status FROM meetup_participants WHERE meetup_id = ?").bind(last.id).all<{ user_id: number; status: string }>();
      // Wer zuletzt abgesagt hat, ist bei neuen Terminen wieder eingeladen
      await addOccurrences(db, s, last, parts.map((p) => ({ user_id: p.user_id, status: p.status === "no" ? "invited" : p.status })), dates);
      added += dates.length;
    }
    const done = dates.length >= SERIES_MAX_BATCH ? dates[dates.length - 1] : s.until && s.until < horizon ? s.until : horizon;
    await db.prepare("UPDATE meetup_series SET generated_until = ? WHERE id = ?").bind(done, s.id).run();
  }
  return added;
}
