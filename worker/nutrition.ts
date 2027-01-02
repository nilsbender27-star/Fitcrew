import type { Hono } from "hono";
import { addDays } from "../shared/logic";
import { ACTIVITY, MEALS, NUTRITION_GOALS, SEX, ageOn, basalRate, cleanQuery, dailyNeed, isBarcode, offFoods, trainingKcal, type Activity, type Food, type NutritionGoal, type Sex } from "../shared/nutrition";
import type { AppEnv } from "./env";
import type { Helpers } from "./features";

// Bedarfs- und Kalorienrechner. Alles hier sieht nur die Person selbst, es gibt bewusst keine Freigabe für Freunde.

/**
 * Markenprodukte von Open Food Facts. Der Worker fragt an, nicht das Handy: So erfährt Open Food Facts nur den Suchbegriff.
 * Erlaubt sind 10 Suchen pro Minute, deshalb nur auf Knopfdruck und mit Zwischenspeicher.
 */
async function searchProducts(q: string): Promise<Food[] | null> {
  const fields = "code,product_name,product_name_de,brands,nutriments,serving_quantity";
  const barcode = isBarcode(q);
  const url = barcode
    ? `https://world.openfoodfacts.org/api/v2/product/${q.replace(/\s/g, "")}?${new URLSearchParams({ fields })}`
    : `https://search.openfoodfacts.org/search?${new URLSearchParams({ q: `${cleanQuery(q)} countries:"en:germany"`, langs: "de,en", page_size: "30", fields })}`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "FitCrew/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "404": 3600, "500-599": 0 } },
    });
    if (barcode && res.status === 404) return [];
    if (!res.ok) {
      console.error("Open Food Facts", res.status);
      return null;
    }
    const data = (await res.json()) as { hits?: unknown; product?: unknown };
    return offFoods(barcode ? [data.product] : data.hits);
  } catch (e) {
    console.error("Open Food Facts", e);
    return null;
  }
}

type ProfileRow = { sex: Sex; birth_date: string; height_cm: number; activity: Activity; training_h: number | null; goal: NutritionGoal };

/** Zusätzlicher Verbrauch durch Training, Schnitt pro Tag über die letzten 28 Tage (bei neuen Leuten ab dem ersten Training, mindestens 7). */
async function trainingPerDay(db: D1Database, me: number, day: string, kg: number, bmr: number): Promise<number> {
  const from = addDays(day, -27);
  const [{ results: acts }, { results: lifts }, first] = await Promise.all([
    db.prepare("SELECT type, substr(start_time, 1, 10) AS date, duration_s, calories FROM activities WHERE user_id = ? AND start_time >= ? AND start_time < ?")
      .bind(me, from, addDays(day, 1)).all<{ type: string; date: string; duration_s: number | null; calories: number | null }>(),
    db.prepare("SELECT DISTINCT date FROM exercises WHERE user_id = ? AND date >= ? AND date <= ? AND done_sets > 0").bind(me, from, day).all<{ date: string }>(),
    db.prepare("SELECT MIN(d) AS d FROM (SELECT MIN(substr(start_time, 1, 10)) AS d FROM activities WHERE user_id = ?1 UNION ALL SELECT MIN(date) FROM exercises WHERE user_id = ?1 AND done_sets > 0)")
      .bind(me).first<{ d: string | null }>(),
  ]);
  // Krafttraining nur im Kraft-Log, ohne Aktivität von der Uhr: zählt als 45 Minuten
  const logged = lifts.filter((l) => !acts.some((a) => a.type === "strength" && a.date === l.date)).map(() => ({ type: "strength", duration_s: 45 * 60, calories: null }));
  const sum = [...acts, ...logged].reduce((s, a) => s + trainingKcal(a, kg, bmr), 0);
  const since = first?.d ? Math.round((Date.parse(day) - Date.parse(first.d)) / 864e5) + 1 : 28;
  return sum / Math.min(28, Math.max(7, since));
}

export function registerNutrition(app: Hono<AppEnv, {}, "/api">, h: Pick<Helpers, "HttpError" | "body" | "str" | "date" | "numIn" | "today">) {
  const { HttpError, body, str, date, numIn, today } = h;
  const oneOf = <K extends string>(v: unknown, obj: Record<K, unknown>, field: string): K => {
    if (typeof v !== "string" || !Object.hasOwn(obj, v)) throw new HttpError(400, `${field} fehlt`);
    return v as K;
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const day = (v: unknown) => {
    const d = date(v);
    // Der Server rechnet in UTC, das Gerät kann schon einen Tag weiter sein
    if (isNaN(Date.parse(d)) || d > addDays(today(), 1)) throw new HttpError(400, "Datum ist ungültig");
    return d;
  };

  app.get("/nutrition", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const d = day(c.req.query("date") ?? today());
    const [p, w, { results: entries }, { results: recent }, { results: week }] = await Promise.all([
      db.prepare("SELECT sex, birth_date, height_cm, activity, training_h, goal FROM nutrition_profile WHERE user_id = ?").bind(me).first<ProfileRow>(),
      db.prepare("SELECT date, weight_kg FROM body_metrics WHERE user_id = ? AND weight_kg IS NOT NULL ORDER BY date DESC LIMIT 1").bind(me).first<{ date: string; weight_kg: number }>(),
      db.prepare("SELECT id, meal, name, grams, kcal, protein, carbs, fat FROM food_entries WHERE user_id = ? AND date = ? ORDER BY id").bind(me, d).all(),
      // Zuletzt Gegessenes zum schnellen Wiedereintragen, pro Name die neueste Portion
      db.prepare(
        `SELECT name, grams, kcal, protein, carbs, fat FROM food_entries WHERE id IN (SELECT MAX(id) FROM food_entries WHERE user_id = ? AND date >= ? GROUP BY name) ORDER BY id DESC LIMIT 60`,
      ).bind(me, addDays(d, -90)).all(),
      db.prepare("SELECT date, SUM(kcal) AS kcal FROM food_entries WHERE user_id = ? AND date > ? AND date <= ? GROUP BY date").bind(me, addDays(d, -7), d).all<{ date: string; kcal: number }>(),
    ]);
    let need = null;
    if (p && w) {
      const age = ageOn(p.birth_date, d);
      const bmr = basalRate(p.sex, w.weight_kg, p.height_cm, age);
      const perDay = p.training_h == null ? await trainingPerDay(db, me, d, w.weight_kg, bmr) : trainingKcal({ type: "other", duration_s: (p.training_h * 3600) / 7 }, w.weight_kg, bmr);
      need = dailyNeed({ sex: p.sex, age, heightCm: p.height_cm, weightKg: w.weight_kg, activity: p.activity, goal: p.goal, trainingPerDay: perDay });
    }
    return c.json({ date: d, profile: p, weight: w, need, entries, recent, week });
  });

  app.get("/nutrition/products", async (c) => {
    const q = str(c.req.query("q"), "Suchbegriff", 60)!;
    if (cleanQuery(q).length < 2) throw new HttpError(400, "Gib mindestens zwei Zeichen ein");
    const products = await searchProducts(q);
    if (!products) throw new HttpError(503, "Die Markensuche antwortet gerade nicht. Versuch es in einer Minute nochmal.");
    return c.json({ products });
  });

  app.put("/nutrition/profile", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const db = c.env.DB;
    const d = day(b.date ?? today());
    const sex = oneOf(b.sex, SEX, "Geschlecht");
    const activity = oneOf(b.activity, ACTIVITY, "Alltag");
    const goal = oneOf(b.goal, NUTRITION_GOALS, "Ziel");
    const birth = date(b.birthDate, "Geburtsdatum");
    const age = ageOn(birth, d);
    if (isNaN(Date.parse(birth)) || age < 16 || age > 110) throw new HttpError(400, "Geburtsdatum ist ungültig (ab 16 Jahren)");
    const height = r1(numIn(b.heightCm, "Größe", 120, 230));
    const weight = r1(numIn(b.weightKg, "Gewicht", 30, 300));
    const training = b.trainingH == null || b.trainingH === "" ? null : r1(numIn(b.trainingH, "Training pro Woche", 0, 40));
    const last = await db.prepare("SELECT weight_kg FROM body_metrics WHERE user_id = ? AND weight_kg IS NOT NULL ORDER BY date DESC LIMIT 1").bind(me).first<{ weight_kg: number }>();
    const stmts = [
      db.prepare(
        `INSERT INTO nutrition_profile (user_id, sex, birth_date, height_cm, activity, training_h, goal) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET sex = excluded.sex, birth_date = excluded.birth_date, height_cm = excluded.height_cm,
           activity = excluded.activity, training_h = excluded.training_h, goal = excluded.goal, updated_at = datetime('now')`,
      ).bind(me, sex, birth, height, activity, training, goal),
    ];
    // Das Gewicht liegt bei den Körperwerten, damit Check-in, Statistik und Bedarf denselben Wert nutzen
    if (last?.weight_kg !== weight) {
      stmts.push(db.prepare("INSERT INTO body_metrics (user_id, date, weight_kg) VALUES (?, ?, ?) ON CONFLICT (user_id, date) DO UPDATE SET weight_kg = excluded.weight_kg").bind(me, d, weight));
    }
    await db.batch(stmts);
    return c.json({ ok: true });
  });

  app.delete("/nutrition/profile", async (c) => {
    await c.env.DB.prepare("DELETE FROM nutrition_profile WHERE user_id = ?").bind(c.get("user").id).run();
    return c.json({ ok: true });
  });

  app.post("/nutrition/entries", async (c) => {
    const b = await body(c);
    const opt = (v: unknown, field: string, max: number) => (v == null || v === "" ? null : r1(numIn(v, field, 0, max)));
    await c.env.DB.prepare("INSERT INTO food_entries (user_id, date, meal, name, grams, kcal, protein, carbs, fat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(
        c.get("user").id, day(b.date), oneOf(b.meal, MEALS, "Mahlzeit"), str(b.name, "Name", 80), opt(b.grams, "Menge", 5000),
        Math.round(numIn(b.kcal, "Kalorien", 0, 10000)), opt(b.protein, "Eiweiß", 1000), opt(b.carbs, "Kohlenhydrate", 2000), opt(b.fat, "Fett", 1000),
      ).run();
    return c.json({ ok: true });
  });

  app.delete("/nutrition/entries/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM food_entries WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    return c.json({ ok: true });
  });
}
