import type { ApiKeyEntry } from "../types";
import { uid } from "./units";

export type AiTask = "rewrite" | "continue" | "summarize" | "fix" | "formal" | "friendly" | "shorter" | "longer" | "english" | "custom" | "suggest";

export const AI_TASKS: { id: AiTask; label: string }[] = [
  { id: "suggest", label: "Metin önerisi" },
  { id: "continue", label: "Devamını getir" },
  { id: "rewrite", label: "Yeniden yaz" },
  { id: "summarize", label: "Özetle" },
  { id: "fix", label: "İmla ve dil bilgisi düzelt" },
  { id: "formal", label: "Resmi ton" },
  { id: "friendly", label: "Samimi ton" },
  { id: "shorter", label: "Kısalt" },
  { id: "longer", label: "Genişlet" },
  { id: "english", label: "İngilizceye çevir" },
];

const SYSTEM =
  "Sen profesyonel bir Türkçe yazı asistanısın. Yalnızca istenen sonuç metnini ver; açıklama, giriş cümlesi, tırnak veya markdown işareti ekleme. " +
  "Tablo istenirse yalnızca Markdown boru (|) tablosu yaz (başlık satırı + |---| ayırıcı satırı); uygulama bunu gerçek tabloya çevirir. Aksi istenmedikçe metnin diliyle yaz, paragraf yapısını (boş satırla ayrılmış paragraflar) koru, olgusal bilgileri değiştirme veya uydurma.";

export function buildPrompt(task: AiTask, text: string, instruction?: string, context?: string): string {
  const t = text.trim();
  switch (task) {
    case "rewrite":
      return `Aşağıdaki metni anlamını koruyarak daha akıcı ve açık biçimde yeniden yaz:\n\n${t}`;
    case "continue":
      return `Aşağıdaki metnin devamını aynı üslup ve konuda, 1-3 paragraf olarak yaz. Yalnızca devam kısmını ver:\n\n${t}`;
    case "summarize":
      return `Aşağıdaki metni başlıca noktaları koruyarak kısa ve net biçimde özetle:\n\n${t}`;
    case "fix":
      return `Aşağıdaki metindeki imla, noktalama ve dil bilgisi hatalarını düzelt. Anlamı ve üslubu değiştirme:\n\n${t}`;
    case "formal":
      return `Aşağıdaki metni resmi, kurumsal ve saygılı bir tonda yeniden yaz:\n\n${t}`;
    case "friendly":
      return `Aşağıdaki metni samimi ve sıcak bir tonda yeniden yaz:\n\n${t}`;
    case "shorter":
      return `Aşağıdaki metni anlam kaybı olmadan belirgin şekilde kısalt:\n\n${t}`;
    case "longer":
      return `Aşağıdaki metni ayrıntılandırarak ve açıklayarak genişlet:\n\n${t}`;
    case "english":
      return `Aşağıdaki metni akıcı ve doğru İngilizceye çevir:\n\n${t}`;
    case "suggest":
      return `Belgenin şu ana kadarki bağlamı:\n${context || t}\n\nİmlecin bulunduğu yerden devam edecek en uygun 1-2 cümlelik metin önerisini yaz.`;
    case "custom":
    default:
      return `Aşağıdaki metne şu talimatı uygula: "${instruction || ""}"\n\nMetin:\n${t}`;
  }
}

// ---------- anahtar içe aktarma ----------

export function guessProvider(key: string): ApiKeyEntry["provider"] {
  if (/^AIza/.test(key)) return "gemini";
  if (/^sk-ant-/.test(key)) return "anthropic";
  if (/^gsk_/.test(key)) return "groq";
  if (/^sk-or-/.test(key)) return "openrouter";
  if (/^sk-/.test(key)) return "openai";
  return "gemini";
}

/** Satır satır: `anahtar`, `sağlayıcı:anahtar` veya `custom=https://uç-nokta,anahtar,model`. # ile başlayan satırlar yoksayılır. */
export function parseKeyFile(text: string): ApiKeyEntry[] {
  const out: ApiKeyEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    let m = line.match(/^custom\s*=\s*([^,\s]+)\s*,\s*([^,\s]+)(?:\s*,\s*(\S+))?$/i);
    if (m) {
      out.push({ id: uid("k"), provider: "custom", key: m[2], endpoint: m[1], model: m[3], active: true, errorCount: 0 });
      continue;
    }
    m = line.match(/^(gemini|openai|groq|anthropic|claude|openrouter)\s*[:=]\s*(\S+)$/i);
    if (m) {
      const p = m[1].toLowerCase() === "claude" ? "anthropic" : (m[1].toLowerCase() as ApiKeyEntry["provider"]);
      out.push({ id: uid("k"), provider: p, key: m[2], active: true, errorCount: 0 });
      continue;
    }
    const token = line.split(/\s+/)[0];
    if (token.length >= 16) out.push({ id: uid("k"), provider: guessProvider(token), key: token, active: true, errorCount: 0 });
  }
  return out;
}

// ---------- çağrı ----------

class RateLimitError extends Error {}
class AuthError extends Error {}

async function readError(res: Response): Promise<string> {
  try {
    const j = await res.json();
    return j?.error?.message || j?.message || JSON.stringify(j).slice(0, 200);
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function callOne(k: ApiKeyEntry, models: Record<string, string>, system: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const model = k.model || models[k.provider] || "";
  let res: Response;
  if (k.provider === "gemini") {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": k.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7 } }),
      signal,
    });
  } else if (k.provider === "anthropic") {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": k.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ model, max_tokens: 2048, system, messages: [{ role: "user", content: prompt }] }),
      signal,
    });
  } else {
    const url =
      k.provider === "openai"
        ? "https://api.openai.com/v1/chat/completions"
        : k.provider === "groq"
          ? "https://api.groq.com/openai/v1/chat/completions"
          : k.provider === "openrouter"
            ? "https://openrouter.ai/api/v1/chat/completions"
            : k.endpoint || "";
    if (!url) throw new Error("Özel uç nokta tanımlı değil");
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${k.key}` },
      body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: prompt }], temperature: 0.7 }),
      signal,
    });
  }
  if (res.status === 429 || res.status === 402 || res.status === 503) throw new RateLimitError(await readError(res));
  if (res.status === 401 || res.status === 403) {
    const msg = await readError(res);
    if (/quota|rate|limit|exceed|resource/i.test(msg)) throw new RateLimitError(msg);
    throw new AuthError(msg);
  }
  if (!res.ok) throw new Error(await readError(res));
  const j = await res.json();
  if (k.provider === "gemini") {
    const parts = j?.candidates?.[0]?.content?.parts;
    const t = Array.isArray(parts) ? parts.map((p: any) => p.text || "").join("") : "";
    if (!t) throw new Error(j?.promptFeedback?.blockReason ? "İçerik engellendi: " + j.promptFeedback.blockReason : "Boş yanıt");
    return t;
  }
  if (k.provider === "anthropic") {
    const t = (j?.content || []).map((c: any) => c.text || "").join("");
    if (!t) throw new Error("Boş yanıt");
    return t;
  }
  const t = j?.choices?.[0]?.message?.content;
  if (!t) throw new Error("Boş yanıt");
  return String(t);
}

let rotation = 0;

/** Anahtarları sırayla dener; kota/hız sınırında bir sonrakine geçer. */
export async function callAi(
  keys: ApiKeyEntry[],
  models: Record<string, string>,
  prompt: string,
  opts: { system?: string; signal?: AbortSignal; onKeyState?: (id: string, patch: Partial<ApiKeyEntry>) => void } = {}
): Promise<string> {
  const active = keys.filter((k) => k.active && k.key);
  if (!active.length) throw new Error("Etkin API anahtarı yok. Ayarlar → Yapay Zeka bölümünden anahtar ekleyin.");
  let lastErr = "";
  for (let i = 0; i < active.length; i++) {
    const k = active[(rotation + i) % active.length];
    try {
      const out = await callOne(k, models, opts.system || SYSTEM, prompt, opts.signal);
      rotation = (rotation + i) % active.length;
      return out.trim();
    } catch (e: any) {
      if (e?.name === "AbortError") throw e;
      lastErr = e?.message || String(e);
      if (e instanceof RateLimitError) {
        opts.onKeyState?.(k.id, { errorCount: k.errorCount + 1 });
        continue; // sıradaki anahtara geç
      }
      if (e instanceof AuthError) {
        opts.onKeyState?.(k.id, { active: false, errorCount: k.errorCount + 1 });
        continue;
      }
      opts.onKeyState?.(k.id, { errorCount: k.errorCount + 1 });
    }
  }
  rotation = (rotation + 1) % Math.max(1, active.length);
  throw new Error("Tüm anahtarlar denendi: " + lastErr);
}

/** Ses → metin (Gemini). WAV (16 kHz mono) kabul eder. */
export async function transcribeWithGemini(keys: ApiKeyEntry[], models: Record<string, string>, wavBase64: string, lang: string): Promise<string> {
  const gem = keys.filter((k) => k.active && k.provider === "gemini");
  if (!gem.length) throw new Error("Gemini anahtarı gerekli (Ayarlar → Yapay Zeka).");
  let last = "";
  for (let i = 0; i < gem.length; i++) {
    const k = gem[(rotation + i) % gem.length];
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${k.model || models.gemini || "gemini-2.5-flash"}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": k.key },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: `Bu ses kaydını (${lang}) olduğu gibi, eklemeden ve yorum yapmadan yazıya dök. Konuşmada yoksa noktalama ekleme; "virgül", "nokta" gibi komutları kelime olarak yaz. Sessizse boş döndür. Yalnızca metni ver.` },
                { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
              ],
            },
          ],
        }),
      });
      if (res.status === 429) {
        last = "Kota";
        continue;
      }
      if (!res.ok) throw new Error(await readError(res));
      const j = await res.json();
      return (j?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || "").join("").trim();
    } catch (e: any) {
      last = e?.message || String(e);
    }
  }
  throw new Error(last || "Ses çözümlenemedi");
}
