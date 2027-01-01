// Service Worker von FitCrew: Offline-Modus und Push-Mitteilungen.
// Neue Version ausrollen: VERSION erhöhen (alte Caches werden dann gelöscht).
const VERSION = "v2";
const SHELL = `fitcrew-shell-${VERSION}`;
const DATA = `fitcrew-data-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon.svg", "/apple-touch-icon.png"]).catch(() => {})),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== DATA) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/cdn-cgi/")) return;

  // Login und öffentliche Seiten nie zwischenspeichern, sonst landen sie als Startseite im Offline-Speicher
  if (url.pathname.startsWith("/api/auth/") || url.pathname === "/datenschutz" || url.pathname === "/support") return;

  // Seite: immer erst das Netz (damit neue Versionen und der Access-Login sofort greifen), offline die gespeicherte.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === "basic") caches.open(SHELL).then((c) => c.put("/", res.clone()));
          return res;
        })
        .catch(async () => (await caches.match("/")) ?? Response.error()),
    );
    return;
  }

  // API: erst das Netz, offline der letzte Stand. Umleitungen (abgelaufener Access-Login) nicht folgen,
  // sondern an die Seite durchreichen: Die lädt dann neu und zeigt das Login.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(new Request(req, { redirect: "manual" }))
        .then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(DATA).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req, { cacheName: DATA });
          if (!hit) return Response.error();
          const headers = new Headers(hit.headers);
          headers.set("X-FitCrew-Offline", "1");
          return new Response(hit.body, { status: hit.status, headers });
        }),
    );
    return;
  }

  // Dateien mit Hash im Namen (/assets/…) und Bilder ändern sich nie: aus dem Cache, sonst laden und merken.
  if (url.pathname.startsWith("/assets/") || /\.(png|svg|webmanifest)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok && res.type === "basic") {
              const copy = res.clone();
              caches.open(SHELL).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

// ---------- Push ----------

self.addEventListener("push", (event) => {
  let msg = { title: "FitCrew", body: "" };
  try {
    msg = { ...msg, ...event.data.json() };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(msg.title, {
      body: msg.body,
      tag: msg.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: msg.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const win = wins.find((w) => new URL(w.url).origin === location.origin);
      if (win) {
        await win.focus();
        win.postMessage({ type: "open", url: target });
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
