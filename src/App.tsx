import { useEffect, useState, type ReactNode } from "react";
import { useLoad } from "./util";
import Home from "./tabs/Home";
import Feed from "./tabs/Feed";
import Challenges from "./tabs/Challenges";
import Plan from "./tabs/Plan";
import Calendar from "./tabs/Calendar";
import Health from "./tabs/Health";
import Friends from "./tabs/Friends";
import Profile from "./tabs/Profile";
import Login, { takeLoginResult } from "./tabs/Login";
import { isIos, isStandalone } from "./pwa";
import { isNativeApp, startNative } from "./native";

export type Me = { id: number; email: string; name: string; inviteCode: string; via: "access" | "session"; apple: { available: boolean; linked: boolean }; garmin: { available: boolean; connected: boolean; lastSync: string | null; lastError: string | null };
  strava: { available: boolean; connected: boolean; lastSync: string | null; lastError: string | null };
  healthHook: { active: boolean; last: string | null };
  admin?: boolean;
};

// Jede Ansicht mit ihrer Überschrift. Die Adressen (#feed, #chall, …) bleiben gleich, damit Links aus Mitteilungen weiter passen.
const TABS = [
  ["home", "Heute"],
  ["feed", "Crew"],
  ["chall", "Crew"],
  ["friends", "Crew"],
  ["plan", "Training"],
  ["cal", "Kalender"],
  ["health", "Gesundheit"],
  ["profile", "Mein Profil"],
] as const;
type Tab = (typeof TABS)[number][0];

// Die untere Leiste: fünf Bereiche. Feed, Duelle und Freunde liegen gemeinsam unter „Crew“.
const CREW: [Tab, string][] = [["feed", "Feed"], ["chall", "Duelle"], ["friends", "Freunde"]];
const NAV: { id: Tab; label: string; icon: ReactNode; group?: Tab[] }[] = [
  { id: "home", label: "Heute", icon: <path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1z" /> },
  {
    id: "feed", label: "Crew", group: ["feed", "chall", "friends"],
    icon: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="16.5" cy="9.5" r="2.6" /><path d="M15.5 14.6c2.6-.3 4.6 1.3 5 4.4" /></>,
  },
  { id: "plan", label: "Training", icon: <path d="M6.5 7.5v9M3.5 10v4M17.5 7.5v9M20.5 10v4M6.5 12h11" /> },
  { id: "cal", label: "Kalender", icon: <><rect x="4" y="5.5" width="16" height="15" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></> },
  { id: "health", label: "Gesundheit", icon: <path d="M3 12.5h4l2-4.5 3.5 9 2.5-6 1.5 1.5H21" /> },
];
const navFor = (t: Tab) => NAV.find((n) => n.id === t || n.group?.includes(t));

export default function App() {
  const initial = (location.hash.slice(1) as Tab) || "home";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t[0] === initial) ? initial : "home");
  const [toast, setToast] = useState<string | null>(takeLoginResult);
  const me = useLoad<Me>("/me");
  const [offline, setOffline] = useState(!navigator.onLine);
  const [installHint, setInstallHint] = useState(() => isIos() && !isNativeApp() && !isStandalone() && !localStorage.getItem("fitcrew-install-hint"));

  useEffect(() => {
    const fromCache = (e: Event) => setOffline((e as CustomEvent<boolean>).detail);
    const off = () => setOffline(true);
    const on = () => setOffline(false);
    // Tipp auf eine Mitteilung, während die App schon offen ist
    const open = (e: MessageEvent) => {
      if (e.data?.type !== "open") return;
      openUrl(e.data.url);
    };
    const openUrl = (url: string) => {
      const t = new URL(url, location.origin).hash.slice(1) as Tab;
      if (TABS.some((x) => x[0] === t)) setTab(t);
      me.reload();
    };
    const stopNative = startNative(openUrl, me.reload);
    window.addEventListener("fitcrew-offline", fromCache);
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    navigator.serviceWorker?.addEventListener("message", open);
    return () => {
      stopNative();
      window.removeEventListener("fitcrew-offline", fromCache);
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
      navigator.serviceWorker?.removeEventListener("message", open);
    };
  }, [me.reload]);

  useEffect(() => {
    history.replaceState(null, "", "#" + tab);
    if (CREW.some(([id]) => id === tab)) sessionStorage.setItem("fitcrew-crew-view", tab);
    window.scrollTo(0, 0);
  }, [tab]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  if (me.error && me.status === 401) return <Login message={toast} />;
  if (me.error) return <div className="empty" style={{ paddingTop: 80 }}><span className="err">{me.error}</span></div>;
  if (!me.data) return <div className="empty" style={{ paddingTop: 80 }}>Lädt …</div>;
  const props = { me: me.data, notify: setToast, reloadMe: me.reload, go: setTab };

  return (
    <div className="app">
      <header className="top">
        <h1>{TABS.find((t) => t[0] === tab)![1]}</h1>
        <button className="me-avatar" onClick={() => setTab("profile")} aria-label="Mein Profil">
          {me.data.name.slice(0, 2).toUpperCase()}
        </button>
      </header>
      {offline && <div className="banner">Offline. Du siehst den letzten gespeicherten Stand.</div>}
      <main className="main">
        {installHint && (
          <div className="card hl">
            <div className="between">
              <div style={{ fontWeight: 600 }}>FitCrew als App</div>
              <button className="btn ghost small" onClick={() => (localStorage.setItem("fitcrew-install-hint", "1"), setInstallHint(false))}>Später</button>
            </div>
            <div className="small muted" style={{ lineHeight: 1.45 }}>
              In Safari unten auf <b>Teilen</b> tippen und dann <b>Zum Home-Bildschirm</b>. Danach startet FitCrew wie eine App, ohne Adressleiste, und kann dir Mitteilungen schicken.
            </div>
          </div>
        )}
        {CREW.some(([id]) => id === tab) && (
          <div className="subnav" role="tablist" aria-label="Crew">
            {CREW.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
        )}
        {tab === "home" && <Home {...props} />}
        {tab === "feed" && <Feed {...props} />}
        {tab === "chall" && <Challenges {...props} />}
        {tab === "plan" && <Plan {...props} />}
        {tab === "cal" && <Calendar {...props} />}
        {tab === "health" && <Health {...props} />}
        {tab === "friends" && <Friends {...props} />}
        {tab === "profile" && <Profile {...props} />}
      </main>
      <nav className="nav">
        <div className="nav-inner">
          {/* Das Profil erreichst du über den Kreis oben rechts */}
          {NAV.map((n) => {
            const on = navFor(tab) === n;
            // Crew öffnet die zuletzt genutzte Ansicht (Feed, Duelle oder Freunde)
            const target = n.group ? ((n.group.find((t) => t === sessionStorage.getItem("fitcrew-crew-view")) ?? n.id) as Tab) : n.id;
            return (
              <button key={n.id} className={on ? "on" : ""} onClick={() => setTab(on && n.group ? tab : target)} aria-current={on ? "page" : undefined}>
                <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true">{n.icon}</svg>
                {n.label}
              </button>
            );
          })}
        </div>
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

export type TabProps = { me: Me; notify: (msg: string) => void; reloadMe: () => void; go: (t: Tab) => void };
