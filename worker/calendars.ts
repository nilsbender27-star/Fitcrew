// Eigene und gemeinsame Kalender.
//   "me":  mein eigener Kalender, Termine ohne gemeinsamen Kalender (nur ich und Eingeladene sehen sie)
//   <id>:  ein gemeinsamer Kalender, alle Mitglieder sehen alle Termine darin
//   "all": alles zusammen
// Mitglied in einem gemeinsamen Kalender wird man nur, wenn man eingeladen wurde und annimmt.

export type CalScope = {
  /** Gemeinsame Kalender, in denen ich Mitglied bin. */
  memberOf: number[];
  /** Gemeinsame Kalender, die gerade angezeigt werden. */
  shown: number[];
  /** Zeigt auch den eigenen Kalender. */
  personal: boolean;
  /** Mitglieder der angezeigten Kalender, ohne mich. */
  members: number[];
};

export async function memberCalendars(db: D1Database, me: number): Promise<number[]> {
  const { results } = await db.prepare("SELECT calendar_id FROM calendar_members WHERE user_id = ? AND status = 'member'").bind(me).all<{ calendar_id: number }>();
  return results.map((r) => r.calendar_id);
}

/** Welche Kalender `cal` meint ("all", "me" oder eine Kalender-ID). Unbekannte Werte zeigen alles. */
export async function calendarScope(db: D1Database, me: number, cal: string | undefined | null): Promise<CalScope> {
  const memberOf = await memberCalendars(db, me);
  const id = Number(cal);
  const one = !!cal && memberOf.includes(id);
  const personal = !one;
  const shown = cal === "me" ? [] : one ? [id] : memberOf;
  let members: number[] = [];
  if (shown.length) {
    const { results } = await db
      .prepare(`SELECT DISTINCT user_id FROM calendar_members WHERE status = 'member' AND user_id != ? AND calendar_id IN (${shown.map(() => "?").join(",")})`)
      .bind(me, ...shown)
      .all<{ user_id: number }>();
    members = results.map((r) => r.user_id);
  }
  return { memberOf, shown, personal, members };
}

/** SQL-Bedingung für Termine im Bereich: m ist der Alias der Tabelle meetups, Platzhalter ab `n`. */
export function scopeWhere(scope: CalScope, me: number, n: number): { sql: string; args: unknown[] } {
  const parts: string[] = [];
  if (scope.personal) {
    parts.push(`(m.calendar_id IS NULL AND (m.creator_id = ?${n} OR m.id IN (SELECT meetup_id FROM meetup_participants WHERE user_id = ?${n})))`);
    // Eingeladen zu einem Termin in einem fremden Kalender: steht trotzdem bei mir
    parts.push(`(m.calendar_id IS NOT NULL AND m.id IN (SELECT meetup_id FROM meetup_participants WHERE user_id = ?${n}))`);
  }
  if (scope.shown.length) {
    parts.push(`m.calendar_id IN (${scope.shown.map((_, i) => `?${n + 1 + i}`).join(",")})`);
  }
  return { sql: parts.length ? `(${parts.join(" OR ")})` : "0", args: [me, ...scope.shown] };
}
