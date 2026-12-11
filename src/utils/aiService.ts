import { ApiKeyEntry } from "../types";

const KEYS_STORAGE = "akilliword_ai_keys_v1";

export function loadApiKeys(): ApiKeyEntry[] {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveApiKeys(keys: ApiKeyEntry[]): void {
  localStorage.setItem(KEYS_STORAGE, JSON.stringify(keys));
}

/**
 * .txt dosyasından satır satır API anahtarlarını içe aktarır.
 * Desteklenen formatlar: "gemini:AIza...", "openai:sk-...", "groq:gsk_..." veya doğrudan anahtar.
 */
export function parseApiKeysTxt(content: string): ApiKeyEntry[] {
  return content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((line, idx) => {
      let provider: ApiKeyEntry["provider"] = "gemini";
      let key = line;
      if (line.includes(":")) {
        const [p, ...rest] = line.split(":");
        const pLower = p.trim().toLowerCase();
        if (pLower === "openai" || pLower === "groq" || pLower === "anthropic" || pLower === "gemini") {
          provider = pLower;
        }
        key = rest.join(":").trim();
      } else if (line.startsWith("sk-ant-")) {
        provider = "anthropic";
      } else if (line.startsWith("sk-")) {
        provider = "openai";
      } else if (line.startsWith("gsk_")) {
        provider = "groq";
      }
      return { id: `${Date.now()}_${idx}`, provider, key, active: true, errorCount: 0 };
    });
}

/**
 * Kota veya hata durumunda otomatik olarak sıradaki aktif API anahtarına geçer.
 */
export async function runAiTextAction(
  prompt: string,
  keys: ApiKeyEntry[],
  onKeysUpdate: (updated: ApiKeyEntry[]) => void
): Promise<string> {
  const activeKeys = keys.filter((k) => k.active);
  if (activeKeys.length === 0) {
    throw new Error("Aktif AI API anahtarı bulunamadı. Lütfen .txt dosyasından anahtar yükleyin.");
  }

  for (const entry of activeKeys) {
    try {
      if (entry.provider === "gemini") {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(entry.key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text.trim();
      } else if (entry.provider === "openai" || entry.provider === "groq") {
        const url =
          entry.provider === "groq"
            ? "https://api.groq.com/openai/v1/chat/completions"
            : "https://api.openai.com/v1/chat/completions";
        const model = entry.provider === "groq" ? "llama-3.3-70b-versatile" : "gpt-4o-mini";
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${entry.key}`,
          },
          body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }] }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text) return text.trim();
      }
    } catch {
      const next = keys.map((k) =>
        k.id === entry.id ? { ...k, errorCount: k.errorCount + 1, active: k.errorCount + 1 < 3 } : k
      );
      onKeysUpdate(next);
    }
  }
  throw new Error("Tüm API anahtarları denendi ancak yanıt alınamadı.");
}
