// Erzeugt das VAPID-Schlüsselpaar für Push-Mitteilungen. Einmal ausführen und beide Werte
// als Secrets setzen (siehe README). Danach nicht mehr ändern, sonst müssen alle
// Mitteilungen auf jedem Gerät neu eingeschaltet werden.
const b64url = (b) => Buffer.from(b).toString("base64url");
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const pub = await crypto.subtle.exportKey("raw", publicKey);
const jwk = await crypto.subtle.exportKey("jwk", privateKey);
console.log(`VAPID_PUBLIC_KEY=${b64url(pub)}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
