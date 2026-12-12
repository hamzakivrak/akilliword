/** Sesli yazma: Web Speech (Chrome/Edge – Google sesi) veya Gemini ile kayıt → metin (Windows exe dahil her yerde çalışır). */

import type { ApiKeyEntry } from "../types";
import { transcribeWithGemini } from "./ai";

const CMDS: [RegExp, string][] = [
  [/\b(?:yeni paragraf|paragraf başı)\b/giu, "\n\n"],
  [/\b(?:yeni satır|alt satır|satır başı)\b/giu, "\n"],
  [/\bnoktalı virgül\b/giu, ";"],
  [/\biki nokta(?: üst üste)?\b/giu, ":"],
  [/\büç nokta\b/giu, "…"],
  [/\bsoru işareti\b/giu, "?"],
  [/\b(?:ünlem işareti|ünlem)\b/giu, "!"],
  [/\bvirgül\b/giu, ","],
  [/\bnokta\b/giu, "."],
  [/\b(?:açık parantez|parantez aç)\b/giu, "("],
  [/\b(?:kapalı parantez|parantez kapat)\b/giu, ")"],
  [/\b(?:tırnak aç|açılış tırnağı)\b/giu, "“"],
  [/\b(?:tırnak kapat|kapanış tırnağı)\b/giu, "”"],
  [/\b(?:tire|kısa çizgi)\b/giu, "-"],
  [/\bsol eğik çizgi\b/giu, "/"],
];

/** "merhaba virgül nasılsın soru işareti" → "merhaba, nasılsın?" */
export function applyPunctuationCommands(text: string, prevEndsSentence = false): string {
  let t = " " + text.trim() + " ";
  for (const [re, rep] of CMDS) t = t.replace(re, ` ${rep} `);
  t = t
    .replace(/\s+([,.;:!?…)”])/g, "$1")
    .replace(/([(“])\s+/g, "$1")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  // cümle başı büyük harf
  t = t.replace(/(^|[.!?…]\s+|\n)(\p{L})/gu, (_m, a: string, b: string) => a + b.toLocaleUpperCase("tr-TR"));
  if (prevEndsSentence) t = t.charAt(0).toLocaleUpperCase("tr-TR") + t.slice(1);
  return t;
}

export interface DictationHandlers {
  onText: (text: string) => void;
  onInterim?: (text: string) => void;
  onState: (s: "idle" | "listening" | "processing") => void;
  onError: (msg: string) => void;
}

export interface DictationOptions {
  lang: string;
  engine: "web" | "gemini";
  keys: ApiKeyEntry[];
  models: Record<string, string>;
  prevEndsSentence?: () => boolean;
}

export function webSpeechAvailable(): boolean {
  const w = window as any;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startDictation(opts: DictationOptions, h: DictationHandlers): () => void {
  return opts.engine === "web" && webSpeechAvailable() ? startWebSpeech(opts, h) : startGemini(opts, h);
}

function startWebSpeech(opts: DictationOptions, h: DictationHandlers): () => void {
  const w = window as any;
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = opts.lang;
  rec.continuous = true;
  rec.interimResults = true;
  let active = true;
  rec.onstart = () => h.onState("listening");
  rec.onresult = (e: any) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) h.onText(applyPunctuationCommands(r[0].transcript, opts.prevEndsSentence?.()));
      else interim += r[0].transcript;
    }
    h.onInterim?.(interim);
  };
  rec.onerror = (e: any) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      active = false;
      h.onError("Mikrofon izni verilmedi.");
    } else if (e.error === "network") {
      h.onError("Konuşma servisine ulaşılamadı (internet gerekli).");
    } else h.onError("Dikte hatası: " + e.error);
  };
  rec.onend = () => {
    if (active) {
      try {
        rec.start();
      } catch {
        /* zaten başlıyor */
      }
    } else h.onState("idle");
  };
  try {
    rec.start();
  } catch (e: any) {
    h.onError(e?.message || "Dikte başlatılamadı");
  }
  return () => {
    active = false;
    try {
      rec.stop();
    } catch {
      /* yok say */
    }
    h.onState("idle");
  };
}

// ---------- Gemini: ses yakalama + sessizlik algılama ----------

export function encodeWav(samples: Float32Array, rate: number): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const wr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  wr(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  wr(8, "WAVE");
  wr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  wr(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

export function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (to >= from) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

function startGemini(opts: DictationOptions, h: DictationHandlers): () => void {
  let stopped = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let proc: ScriptProcessorNode | null = null;
  let src: MediaStreamAudioSourceNode | null = null;
  let pending = 0;

  const cleanup = () => {
    try {
      proc?.disconnect();
      src?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close();
    } catch {
      /* yok say */
    }
  };

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      src = ctx.createMediaStreamSource(stream);
      proc = ctx.createScriptProcessor(4096, 1, 1);
      const rate = ctx.sampleRate;
      let chunks: Float32Array[] = [];
      let speaking = false;
      let silentMs = 0;
      let totalMs = 0;
      const THRESH = 0.012;
      const SILENCE_END = 900;
      const MAX_MS = 14000;

      const flush = async () => {
        const len = chunks.reduce((a, c) => a + c.length, 0);
        const all = new Float32Array(len);
        let o = 0;
        for (const c of chunks) {
          all.set(c, o);
          o += c.length;
        }
        chunks = [];
        speaking = false;
        silentMs = 0;
        totalMs = 0;
        if (len < rate * 0.4) return; // çok kısa: gürültü
        pending++;
        h.onState("processing");
        try {
          const wav = encodeWav(downsample(all, rate, 16000), Math.min(rate, 16000));
          const text = await transcribeWithGemini(opts.keys, opts.models, toBase64(wav), opts.lang);
          if (text) h.onText(applyPunctuationCommands(text, opts.prevEndsSentence?.()));
        } catch (e: any) {
          h.onError(e?.message || "Ses çözümlenemedi");
        } finally {
          pending--;
          if (!stopped) h.onState("listening");
          else if (pending === 0) h.onState("idle");
        }
      };

      proc.onaudioprocess = (e) => {
        if (stopped) return;
        const data = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        const ms = (data.length / rate) * 1000;
        if (rms > THRESH) {
          speaking = true;
          silentMs = 0;
        } else if (speaking) silentMs += ms;
        if (speaking) {
          chunks.push(new Float32Array(data));
          totalMs += ms;
          if (silentMs >= SILENCE_END || totalMs >= MAX_MS) void flush();
        }
      };
      src.connect(proc);
      proc.connect(ctx.destination);
      h.onState("listening");
    } catch (e: any) {
      h.onError(e?.name === "NotAllowedError" ? "Mikrofon izni verilmedi." : e?.message || "Mikrofon açılamadı");
      h.onState("idle");
    }
  })();

  return () => {
    stopped = true;
    cleanup();
    if (pending === 0) h.onState("idle");
  };
}
