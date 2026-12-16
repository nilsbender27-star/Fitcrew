// AES-GCM für Garmin-Schlüssel und -Tokens. ENCRYPTION_KEY = 32 Byte als Base64.

const b64 = {
  enc: (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))),
  dec: (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};

async function key(secret: string): Promise<CryptoKey> {
  const raw = b64.dec(secret);
  if (raw.length !== 32) throw new Error("ENCRYPTION_KEY muss 32 Byte (Base64) lang sein");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(secret: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret), new TextEncoder().encode(plain));
  return b64.enc(iv) + "." + b64.enc(ct);
}

export async function decrypt(secret: string, data: string): Promise<string> {
  const [iv, ct] = data.split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64.dec(iv) }, await key(secret), b64.dec(ct));
  return new TextDecoder().decode(pt);
}
