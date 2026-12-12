/** IndexedDB anahtar-değer deposu + yerel şifreleme (AES-GCM) + güvenli localStorage. */

const DB_NAME = "akilliword";
const STORE = "kv";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export async function kvGet<T = any>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise<T | undefined>((resolve, reject) => {
      const r = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result as T | undefined);
      r.onerror = () => reject(r.error);
    });
  } catch {
    return undefined;
  }
}

export async function kvSet(key: string, value: any): Promise<boolean> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function kvDel(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* yok say */
  }
}

export const ls = {
  get<T>(key: string, def: T): T {
    try {
      const v = localStorage.getItem(key);
      return v === null ? def : (JSON.parse(v) as T);
    } catch {
      return def;
    }
  },
  set(key: string, value: any) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* depolama dolu / kapalı */
    }
  },
  del(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* yok say */
    }
  },
};

// ---------- şifreli saklama ----------

const b64 = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deviceKey(): Promise<CryptoKey | null> {
  try {
    if (!crypto?.subtle) return null;
    let key = await kvGet<CryptoKey>("deviceKey");
    if (!key) {
      key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await kvSet("deviceKey", key);
    }
    return key;
  } catch {
    return null;
  }
}

/** Değeri cihaza özgü, dışa aktarılamayan bir anahtarla şifreleyip IndexedDB'ye yazar. */
export async function secureSet(name: string, value: string): Promise<boolean> {
  const key = await deviceKey();
  if (!key) return kvSet("secure:" + name, { plain: value });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return kvSet("secure:" + name, { iv: b64(iv), data: b64(data) });
}

export async function secureGet(name: string): Promise<string | null> {
  const rec = await kvGet<{ iv?: string; data?: string; plain?: string }>("secure:" + name);
  if (!rec) return null;
  if (rec.plain !== undefined) return rec.plain;
  const key = await deviceKey();
  if (!key || !rec.iv || !rec.data) return null;
  try {
    const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(rec.iv) }, key, unb64(rec.data));
    return new TextDecoder().decode(out);
  } catch {
    return null;
  }
}

export const isTauri = (): boolean => typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
