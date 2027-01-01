import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "./api";

export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState(0);
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setStatus(e instanceof ApiError ? e.status : 0);
    }
  }, [path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, status, reload, setData };
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

export const TYPE_LABEL: Record<string, string> = {
  run: "Lauf", ride: "Rad", swim: "Schwimmen", strength: "Kraft", walk: "Gehen", hike: "Wandern", other: "Sport",
  mobility: "Mobility", rest: "Ruhetag", appointment: "Termin", work: "Arbeit/Uni", social: "Treffen",
};

export function relTime(iso: string): string {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 3600) return `vor ${Math.max(1, Math.round(diff / 60))} Min.`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std.`;
  if (diff < 2 * 86400) return "gestern";
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
}

export const km = (m?: number | null) => (m ? (m / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " km" : "–");
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function Loading({ error }: { error?: string | null }) {
  return <div className="empty">{error ? <span className="err">{error}</span> : "Lädt …"}</div>;
}

export function Bar({ pct, me }: { pct: number; me?: boolean }) {
  return (
    <div className="bar">
      <div className={me ? "me" : ""} style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
    </div>
  );
}
