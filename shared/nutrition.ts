// Bedarfsrechner und Kalorienrechner. Ohne Datenbank, damit es im Worker, in der App und in Tests läuft.

export const ACTIVITY = {
  sit: { label: "Meist sitzend", hint: "Büro, Uni, Auto", pal: 1.4 },
  mixed: { label: "Sitzend und gehend", hint: "öfter unterwegs", pal: 1.6 },
  stand: { label: "Viel auf den Beinen", hint: "Verkauf, Service, Handwerk", pal: 1.8 },
  heavy: { label: "Körperlich schwer", hint: "Bau, Landwirtschaft", pal: 2.0 },
} as const;
export type Activity = keyof typeof ACTIVITY;

/** kcal pro Tag gegenüber dem Bedarf. 1 kg Körperfett entspricht grob 7.700 kcal. */
export const NUTRITION_GOALS = {
  lose: { label: "Abnehmen", hint: "etwa 0,5 kg pro Woche", delta: -550, protein: 2.0 },
  lose_slow: { label: "Langsam abnehmen", hint: "etwa 0,25 kg pro Woche", delta: -275, protein: 1.8 },
  keep: { label: "Gewicht halten", hint: "so viel essen, wie du verbrauchst", delta: 0, protein: 1.6 },
  gain: { label: "Aufbauen", hint: "etwa 0,25 kg pro Woche zunehmen", delta: 275, protein: 1.8 },
} as const;
export type NutritionGoal = keyof typeof NUTRITION_GOALS;

export const SEX = { m: "Männlich", f: "Weiblich", x: "Keine Angabe" } as const;
export type Sex = keyof typeof SEX;

export const MEALS = { breakfast: "Frühstück", lunch: "Mittag", dinner: "Abend", snack: "Snacks" } as const;
export type Meal = keyof typeof MEALS;

/** Alter in vollen Jahren an einem Tag (beides YYYY-MM-DD). */
export function ageOn(birth: string, day: string): number {
  return Number(day.slice(0, 4)) - Number(birth.slice(0, 4)) - (day.slice(5) < birth.slice(5) ? 1 : 0);
}

/** Grundumsatz in kcal nach Mifflin-St Jeor. Ohne Angabe zum Geschlecht der Mittelwert beider Formeln. */
export function basalRate(sex: Sex, kg: number, cm: number, age: number): number {
  return 10 * kg + 6.25 * cm - 5 * age + { m: 5, f: -161, x: -78 }[sex];
}

// Grobe MET-Werte, falls eine Aktivität keine Kalorien mitbringt
const MET: Record<string, number> = { run: 9, ride: 7, swim: 7, hike: 6, walk: 3.5, strength: 5, mobility: 2.5 };

/** Was eine Einheit zusätzlich verbrannt hat, also ohne den Grundumsatz, der in der Zeit sowieso anfällt. */
export function trainingKcal(a: { type: string; duration_s: number | null; calories?: number | null }, kg: number, bmr: number): number {
  const h = (a.duration_s ?? 0) / 3600;
  if (a.calories) return Math.max(0, a.calories - (bmr / 24) * h);
  return ((MET[a.type] ?? 5) - 1) * kg * h;
}

export type Need = {
  bmr: number; daily: number; training: number; total: number; target: number;
  goal: NutritionGoal; note: string | null;
  protein: number; carbs: number; fat: number;
};

/** Bedarf pro Tag: Grundumsatz, Alltag, Training im Schnitt und daraus das Ziel mit Nährstoffen. */
export function dailyNeed(p: { sex: Sex; age: number; heightCm: number; weightKg: number; activity: Activity; goal: NutritionGoal; trainingPerDay: number }): Need {
  const r10 = (v: number) => Math.round(v / 10) * 10;
  const bmr = r10(basalRate(p.sex, p.weightKg, p.heightCm, p.age));
  const daily = r10(bmr * (ACTIVITY[p.activity].pal - 1));
  const training = r10(p.trainingPerDay);
  const total = bmr + daily + training;
  const m2 = (p.heightCm / 100) ** 2;
  let goal = p.goal;
  let note: string | null = null;
  if (goal.startsWith("lose") && p.age < 18) {
    goal = "keep";
    note = "Unter 18 rechnet FitCrew kein Abnehmziel aus, weil dein Körper noch wächst. Sprich dafür am besten mit deiner Ärztin oder deinem Arzt.";
  } else if (goal.startsWith("lose") && p.weightKg / m2 < 18.5) {
    goal = "keep";
    note = "Dein Gewicht liegt schon unter dem Normalbereich. Deshalb zeigt FitCrew hier deinen Bedarf zum Halten.";
  }
  let target = r10(total + NUTRITION_GOALS[goal].delta);
  if (target < bmr) {
    target = bmr;
    note = "Weniger als dein Grundumsatz ist auf Dauer nicht sinnvoll. Deshalb ist das Ziel hier begrenzt, und du nimmst etwas langsamer ab.";
  }
  // Bei hohem Gewicht zählt für Eiweiß nicht jedes Kilo mit
  const protein = Math.round(Math.min(p.weightKg, 27.5 * m2) * NUTRITION_GOALS[goal].protein);
  const fat = Math.round((target * 0.3) / 9);
  const carbs = Math.max(0, Math.round((target - protein * 4 - fat * 9) / 4));
  return { bmr, daily, training, total, target, goal, note, protein, carbs, fat };
}

export type Food = { name: string; kcal: number; protein: number; carbs: number; fat: number; portion: number; unit?: string };

/** Werte pro 100 g auf eine Menge umrechnen. */
export function portionOf(f: Pick<Food, "kcal" | "protein" | "carbs" | "fat">, grams: number) {
  const r = (v: number) => Math.round((v * grams) / 10) / 10;
  return { kcal: Math.round((f.kcal * grams) / 100), protein: r(f.protein), carbs: r(f.carbs), fat: r(f.fat) };
}

// Name | kcal | Eiweiß | Kohlenhydrate | Fett (je 100 g) | übliche Portion in g | was die Portion ist. Gerundete Richtwerte.
const RAW = `
Haferflocken|370|13|59|7|60|
Müsli ohne Zucker|360|11|60|7|60|
Cornflakes|378|7|84|1|40|
Vollkornbrot|215|7|40|1.5|50|1 Scheibe
Mischbrot|230|7|46|1.2|50|1 Scheibe
Toastbrot|265|8|48|4|25|1 Scheibe
Brötchen|275|9|55|1.5|60|1 Stück
Laugenbrezel|290|9|56|3|85|1 Stück
Croissant|410|8|44|22|60|1 Stück
Reis, gekocht|130|2.7|28|0.3|200|
Nudeln, gekocht|155|5.5|30|1|250|
Vollkornnudeln, gekocht|140|6|26|1.2|250|
Kartoffeln, gekocht|75|2|16|0.1|250|
Süßkartoffel, gekocht|80|1.6|18|0.1|200|
Pommes|300|3.5|38|14|150|
Couscous, gekocht|112|3.8|23|0.2|200|
Quinoa, gekocht|120|4.4|21|1.9|200|
Wrap / Tortilla|305|8|50|8|60|1 Stück
Hähnchenbrust, gebraten|165|31|0|3.6|150|
Putenbrust, gebraten|150|30|0|3|150|
Rinderhack, gebraten|250|26|0|16|125|
Rindersteak, gebraten|200|29|0|9|200|
Schweineschnitzel, paniert|230|20|13|11|180|1 Stück
Bratwurst|290|13|1|26|120|1 Stück
Kochschinken|110|20|1|3|30|1 Scheibe
Salami|370|21|1|31|20|2 Scheiben
Lachs, gebraten|205|22|0|13|150|
Thunfisch im eigenen Saft|110|25|0|1|130|1 Dose
Fischstäbchen, gebraten|225|13|19|11|150|5 Stück
Garnelen|95|21|0.5|1|120|
Ei|140|12.5|0.7|10|60|1 Stück
Tofu|125|13|2|7.5|150|
Linsen, gekocht|115|9|20|0.4|200|
Kichererbsen, Dose|125|7|17|2.5|150|
Kidneybohnen, Dose|105|7|15|0.6|150|
Hummus|250|7|13|18|50|
Magerquark|67|12|4|0.2|250|
Skyr|63|11|4|0.2|200|
Naturjoghurt 3,5 %|65|3.8|4.5|3.5|150|
Griechischer Joghurt 10 %|125|6|4|10|150|
Fruchtjoghurt|95|3.5|14|2.7|150|
Hüttenkäse|98|12|3|4.3|200|
Gouda|355|25|0|29|30|1 Scheibe
Mozzarella|250|18|1|19|125|1 Kugel
Feta|270|15|1|23|50|
Frischkäse|250|6|4|24|30|
Butter|745|0.7|0.7|82|10|
Olivenöl|885|0|0|100|10|1 EL
Mayonnaise|710|1|2|78|15|1 EL
Ketchup|105|1.2|24|0.1|20|1 EL
Milch 3,5 %|65|3.4|4.8|3.5|200|1 Glas
Milch 1,5 %|47|3.5|4.9|1.5|200|1 Glas
Haferdrink|45|0.8|7|1.5|200|1 Glas
Banane|90|1.1|20|0.3|120|1 Stück
Apfel|54|0.3|12|0.2|150|1 Stück
Birne|57|0.4|13|0.2|160|1 Stück
Orange|47|0.9|9|0.1|150|1 Stück
Weintrauben|69|0.7|16|0.2|150|
Erdbeeren|33|0.7|6|0.3|150|
Heidelbeeren|50|0.7|10|0.5|125|
Avocado|170|2|4|16|100|
Tomate|19|0.9|3|0.2|100|
Gurke|14|0.6|2|0.1|150|
Paprika|35|1.1|6|0.3|150|1 Stück
Karotte|38|0.9|7|0.2|80|1 Stück
Brokkoli|33|3|3.5|0.4|200|
Blattsalat|15|1.3|1.5|0.2|80|
Spinat|22|2.8|0.8|0.4|150|
Erbsen|80|5.5|11|0.5|150|
Champignons|25|3|1|0.3|100|
Mandeln|600|21|6|52|30|1 Handvoll
Walnüsse|690|15|7|65|30|1 Handvoll
Erdnüsse, geröstet|600|26|12|49|30|1 Handvoll
Erdnussbutter|610|25|15|50|20|1 EL
Honig|325|0.4|80|0|20|1 EL
Marmelade|250|0.4|61|0.1|20|1 EL
Nuss-Nougat-Creme|540|6|57|31|20|1 EL
Schokolade, Vollmilch|540|7|57|31|25|
Schokolade, zartbitter|560|8|42|38|25|
Gummibärchen|340|6.5|78|0.2|30|
Kartoffelchips|535|6|51|33|40|
Kekse|480|6|66|21|30|
Eis, Vanille|205|3.5|23|11|100|
Proteinpulver (Whey)|390|78|7|6|30|1 Messlöffel
Proteinriegel|360|33|33|12|50|1 Stück
Pizza Margherita|240|10|31|8|350|1 Pizza
Pizza Salami|265|11|30|11|370|1 Pizza
Döner im Brot|215|11|21|9.5|400|1 Stück
Hamburger|250|13|26|10|200|1 Stück
Currywurst|230|9|8|18|200|
Lasagne|150|8|13|7|350|
Spaghetti Bolognese|135|7|17|4|400|
Linsensuppe|75|4.5|9|2|400|
Cola|42|0|10.6|0|330|1 Dose
Apfelschorle|26|0|6.2|0|300|1 Glas
Orangensaft|44|0.7|9.5|0.2|200|1 Glas
Energydrink|46|0|11|0|250|1 Dose
Bier|43|0.5|3|0|500|1 Halbe
Wein, trocken|75|0.1|1|0|200|1 Glas
Kaffee, schwarz|2|0.1|0.3|0|200|1 Tasse
Cappuccino|38|2|3|2|200|1 Tasse`;

export const FOODS: Food[] = RAW.trim().split("\n").map((l) => {
  const [name, kcal, protein, carbs, fat, portion, unit] = l.split("|");
  return { name, kcal: Number(kcal), protein: Number(protein), carbs: Number(carbs), fat: Number(fat), portion: Number(portion), unit: unit || undefined };
});

const fold = (s: string) => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");

/** Sucht nach allen Wörtern der Eingabe. Treffer am Anfang des Namens stehen vorn. */
export function searchFoods<T extends { name: string }>(list: T[], q: string, max = 12): T[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = list.filter((f) => words.every((w) => fold(f.name).includes(w)));
  const starts = (f: T) => (fold(f.name).startsWith(words[0]) ? 0 : 1);
  return hits.sort((a, b) => starts(a) - starts(b)).slice(0, max);
}

// ---------- Markenprodukte aus Open Food Facts ----------

export const isBarcode = (q: string) => /^\d{8,14}$/.test(q.replace(/\s/g, ""));

/** Nur Buchstaben und Ziffern, damit Sonderzeichen nicht als Suchbefehle gelten. */
export const cleanQuery = (q: string) => q.normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase().slice(0, 60);

const text = (v: unknown): string => {
  if (typeof v === "string") return v.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  if (Array.isArray(v)) return text(v[0]);
  // Namen kommen je nach Schnittstelle auch pro Sprache
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return text(o.de ?? o.main ?? o.en ?? Object.values(o)[0]);
  }
  return "";
};
const value = (v: unknown, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};

/** Ein Produkt von Open Food Facts als Lebensmittel pro 100 g, oder null ohne brauchbaren Namen oder Kalorien. */
export function offFood(p: Record<string, unknown>): Food | null {
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const kj = value(n["energy-kj_100g"], 3800);
  const kcal = value(n["energy-kcal_100g"], 905) ?? (kj == null ? null : kj / 4.184);
  const name = text(p.product_name_de) || text(p.product_name);
  if (!name || kcal == null) return null;
  // Die Suche liefert Marken als Kennung, z. B. "xx:dr-oetker"
  const raw = text(p.brands).split(",")[0].trim();
  const id = raw.replace(/^[a-z]{2}:/, "");
  const brand = id === id.toLowerCase() ? id.replace(/-/g, " ").replace(/(^| )\p{L}/gu, (x) => x.toUpperCase()) : id;
  const full = brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name;
  const g = (k: string) => Math.round((value(n[k], 100) ?? 0) * 10) / 10;
  const serving = value(p.serving_quantity, 1000);
  return { name: full.slice(0, 80), kcal: Math.round(kcal), protein: g("proteins_100g"), carbs: g("carbohydrates_100g"), fat: g("fat_100g"), portion: serving && serving >= 5 ? Math.round(serving) : 100 };
}

/** Trefferliste ohne unbrauchbare und doppelte Einträge. */
export function offFoods(hits: unknown, max = 15): Food[] {
  const seen = new Set<string>();
  return (Array.isArray(hits) ? hits : []).flatMap((h) => {
    const f = h && typeof h === "object" ? offFood(h as Record<string, unknown>) : null;
    const key = f?.name.toLowerCase() ?? "";
    if (!f || seen.has(key)) return [];
    seen.add(key);
    return [f];
  }).slice(0, max);
}
