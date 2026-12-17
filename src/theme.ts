// Darstellung: dunkel, hell oder wie das Gerät, dazu eine eigene Akzentfarbe. Gilt pro Gerät.

export type ThemeMode = "dark" | "light" | "auto";
export const ACCENTS: { id: string; name: string; dark: string; light: string }[] = [
  { id: "lime", name: "Limette", dark: "#c6f432", light: "#4d7c0f" },
  { id: "blue", name: "Blau", dark: "#4da3ff", light: "#1d5fd1" },
  { id: "orange", name: "Orange", dark: "#ff8a3d", light: "#c2410c" },
  { id: "pink", name: "Pink", dark: "#ff6fa8", light: "#be185d" },
  { id: "teal", name: "Türkis", dark: "#5ee0d0", light: "#0f766e" },
  { id: "violet", name: "Violett", dark: "#c58bff", light: "#6d28d9" },
];

export const getTheme = () => ({
  mode: (localStorage.getItem("fitcrew-theme") as ThemeMode) || "dark",
  accent: localStorage.getItem("fitcrew-accent") || "lime",
});

const media = () => window.matchMedia("(prefers-color-scheme: light)");

export function applyTheme() {
  const { mode, accent } = getTheme();
  const light = mode === "light" || (mode === "auto" && media().matches);
  const a = ACCENTS.find((x) => x.id === accent) ?? ACCENTS[0];
  const root = document.documentElement;
  root.dataset.theme = light ? "light" : "dark";
  root.style.setProperty("--accent", light ? a.light : a.dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#f4f5f7" : "#0F1115");
}

export function setTheme(mode: ThemeMode, accent: string) {
  localStorage.setItem("fitcrew-theme", mode);
  localStorage.setItem("fitcrew-accent", accent);
  applyTheme();
}

export function watchTheme() {
  applyTheme();
  media().addEventListener?.("change", applyTheme);
}
