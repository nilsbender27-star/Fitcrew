// Einfacher Filter für Texte, die andere sehen (Namen, Kommentare, Titel). Fängt klare Beleidigungen und Hetze ab.
// Den Rest decken Melden und Blockieren ab. Alltagswörter wie „scheiße“ sind absichtlich erlaubt.

/** Treffer auch als Teil eines Wortes, nur für eindeutige Stämme. */
const STEMS = ["hurensohn", "hurensöhn", "arschloch", "arschlöch", "wichser", "missgeburt", "nigger", "motherfuck", "schwuchtel", "kanacke", "untermensch", "heilhitler", "siegheil", "vergasen"];
/** Nur als ganzes Wort, weil sie in harmlosen Wörtern stecken. */
const WORDS = ["hure", "huren", "fotze", "fotzen", "nutte", "nutten", "spast", "spasti", "neger", "nigga", "kanake", "kanaken", "faggot", "cunt", "whore", "slut", "retard", "kys"];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "@": "a", $: "s", "!": "i" };

export function isOffensive(text: string): boolean {
  const plain = text.toLowerCase().normalize("NFC");
  // Zahlen mitten im Wort wie in „w1chser“ auflösen, „5 km“ oder „10k“ bleiben harmlos
  const words = plain.split(/[^\p{L}\p{N}@$!]+/u).map((w) => (/\p{L}/u.test(w) ? w.replace(/[013457@$!]/g, (c) => LEET[c] ?? c) : w).replace(/(.)\1{2,}/g, "$1"));
  if (words.some((w) => WORDS.includes(w) || STEMS.some((s) => w.includes(s)))) return true;
  // „h u r e n s o h n“ und „heil hitler“
  const spelled = plain.replace(/(?<=^|[^\p{L}])(\p{L})[\s._-]+(?=\p{L}(?:[^\p{L}]|$))/gu, "$1").split(/[^\p{L}]+/u);
  return spelled.some((w) => STEMS.some((s) => w.includes(s))) || /\b(heil\s+hitler|sieg\s+heil)\b/.test(plain);
}
