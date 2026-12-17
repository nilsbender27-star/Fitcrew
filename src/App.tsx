import { useEffect, useState } from "react";
import { useLoad } from "./util";
import Home from "./tabs/Home";
import Feed from "./tabs/Feed";
import Challenges from "./tabs/Challenges";
import Plan from "./tabs/Plan";
import Calendar from "./tabs/Calendar";
import Health from "./tabs/Health";
import Friends from "./tabs/Friends";
import Profile from "./tabs/Profile";
import { isIos, isStandalone } from "./pwa";

export type Me = { id: number; email: string; name: string; inviteCode: string; garmin: { connected: boolean; lastSync: string | null; lastError: string | null };
  strava: { available: boolean; connected: boolean; lastSync: string | null; lastError: string | null };
  healthHook: { active: boolean; last: string | null };
};

const TABS = [
  ["home", "Heute", "Heute"],
  ["feed", "Feed", "Crew-Feed"],
  ["chall", "Duelle", "Challenges"],
  ["plan", "Plan", "Training"],
  ["cal", "Kalender", "Kalender"],
  ["health", "Garmin", "Garmin"],
  ["friends", "Freunde", "Freunde"],
  ["profile", "Profil", "Mein Profil"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function App() {
  const initial = (location.hash.slice(1) as Tab) || "home";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t[0] === initial) ? initial : "home");
  const [toast, setToast] = useState<string | null>(null);
  const me = useLoad<Me>("/me");
  const [offline, setOffline] = useState(!navigator.onLine);
  const [installHint, setInstallHint] = useState(() => isIos() && !isStandalone() && !localStorage.getItem("fitcrew-install-hint"));

  useEffect(() => {
    const fromCache = (e: Event) => setOffline((e as CustomEvent<boolean>).detail);
    const off = () => setOffline(true);
    const on = () => setOffline(false);
    // Tipp auf eine Mitteilung, während die App schon offen ist
    const open = (e: MessageEvent) => {
      if (e.data?.type !== "open") return;
      const t = new URL(e.data.url).hash.slice(1) as Tab;
      if (TABS.some((x) => x[0] === t)) setTab(t);
      me.reload();
    };
    window.addEventListener("fitcrew-offline", fromCache);
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    navigator.serviceWorker?.addEventListener("message", open);
    return () => {
      window.removeEventListener("fitcrew-offline", fromCache);
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
      navigator.serviceWorker?.removeEventListener("message", open);
    };
  }, [me.reload]);

  useEffect(() => {
    history.replaceState(null, "", "#" + tab);
    window.scrollTo(0, 0);
  }, [tab]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  if (me.error) return <div className="empty" style={{ paddingTop: 80 }}><span className="err">{me.error}</span></div>;
  if (!me.data) return <div className="empty" style={{ paddingTop: 80 }}>Lädt …</div>;
  const props = { me: me.data, notify: setToast, reloadMe: me.reload, go: setTab };

  return (
    <div className="app">
      <header className="top">
        <h1>{TABS.find((t) => t[0] === tab)![2]}</h1>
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
          {TABS.filter(([id]) => id !== "profile").map(([id, label]) => (
            <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}>
              <span className="pip" />
              {label}
            </button>
          ))}
        </div>
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

export type TabProps = { me: Me; notify: (msg: string) => void; reloadMe: () => void; go: (t: Tab) => void };
