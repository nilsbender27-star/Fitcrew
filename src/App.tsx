import { useEffect, useState } from "react";
import { useLoad } from "./util";
import Feed from "./tabs/Feed";
import Challenges from "./tabs/Challenges";
import Plan from "./tabs/Plan";
import Calendar from "./tabs/Calendar";
import Health from "./tabs/Health";
import Friends from "./tabs/Friends";
import Profile from "./tabs/Profile";

export type Me = { id: number; email: string; name: string; inviteCode: string; garmin: { connected: boolean; lastSync: string | null; lastError: string | null } };

const TABS = [
  ["feed", "Feed", "Crew-Feed"],
  ["chall", "Duelle", "Challenges"],
  ["plan", "Plan", "Training"],
  ["cal", "Kalender", "Kalender"],
  ["health", "Garmin", "Garmin heute"],
  ["friends", "Freunde", "Freunde"],
  ["profile", "Profil", "Mein Profil"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function App() {
  const initial = (location.hash.slice(1) as Tab) || "feed";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t[0] === initial) ? initial : "feed");
  const [toast, setToast] = useState<string | null>(null);
  const me = useLoad<Me>("/me");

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
      <main className="main">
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
          {TABS.map(([id, label]) => (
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
