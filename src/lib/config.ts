import type { AppConfig, ThemeMode } from "../types";
import { ls } from "./storage";

/**
 * Yapılandırma motoru: tüm menü yerleşimi, kısayollar, yazı tipleri, stiller ve biçim ön ayarları
 * burada (JSON) tanımlıdır. Sıra: varsayılan ← yerel ayar ← uzak JSON (GitHub). Yeniden derleme gerekmez.
 */

export interface RibbonGroup {
  label: string;
  items: string[];
}
export interface RibbonTab {
  id: string;
  label: string;
  groups: RibbonGroup[];
}

export interface FullConfig extends AppConfig {
  ribbon: RibbonTab[];
  contextMenu: string[];
  floatingBar: string[];
}

export const DEFAULT_FONTS = [
  "Times New Roman",
  "Arial",
  "Arial Black",
  "Calibri",
  "Cambria",
  "Comic Sans MS",
  "Courier New",
  "Georgia",
  "Tahoma",
  "Verdana",
  "Trebuchet MS",
  "Segoe UI",
  "Garamond",
  "Palatino Linotype",
  "Century Gothic",
  "Impact",
  "Consolas",
  "Candara",
];

export const DEFAULT_SIZES = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 60, 72];

export const DEFAULT_CONFIG: FullConfig = {
  version: "2.0.0",
  defaultPasteMode: "adapt",
  defaultFont: "Times New Roman",
  defaultSize: 12,
  author: "Yazar",
  theme: "light",
  fonts: DEFAULT_FONTS,
  sizes: DEFAULT_SIZES,
  shortcuts: {
    bold: "Mod-b",
    italic: "Mod-i",
    underline: "Mod-u",
    strike: "Mod-Shift-x",
    save: "Mod-s",
    saveAs: "Mod-Shift-s",
    open: "Mod-o",
    newDoc: "Mod-Alt-n",
    print: "Mod-p",
    find: "Mod-f",
    pageBreak: "Mod-Enter",
    alignLeft: "Mod-l",
    alignCenter: "Mod-e",
    alignRight: "Mod-r",
    alignJustify: "Mod-j",
    bulletList: "Mod-Shift-8",
    orderedList: "Mod-Shift-7",
    aiPanel: "Mod-Alt-a",
    dictation: "Mod-Alt-d",
    comment: "Mod-Alt-m",
  },
  stylePresets: [
    { id: "s_normal", name: "Normal", block: "paragraph" },
    { id: "s_h1", name: "Başlık 1", block: "h1" },
    { id: "s_h2", name: "Başlık 2", block: "h2" },
    { id: "s_h3", name: "Başlık 3", block: "h3" },
    { id: "s_resmi", name: "Resmi Metin", block: "paragraph", fontFamily: "Times New Roman", fontSize: "12pt", align: "justify", lineHeight: 1.5, firstLine: 1.25 },
    { id: "s_alinti", name: "Alıntı", block: "paragraph", italic: true, align: "justify", color: "#444444", lineHeight: 1.15 },
    { id: "s_vurgu", name: "Vurgu", block: "paragraph", bold: true, color: "#1f4e9c" },
    { id: "s_madde1", name: "Madde 1. 2. 3.", block: "ordered", listStyle: "decimal" },
    { id: "s_madde11", name: "Madde 1.1 1.2", block: "ordered", listStyle: "legal" },
    { id: "s_maddea", name: "Madde a) b) c)", block: "ordered", listStyle: "lower-alpha-paren" },
    { id: "s_isaret", name: "İşaretli madde", block: "bullet", listStyle: "disc" },
    { id: "s_konu", name: "Konu Başlığı", block: "paragraph", fontFamily: "Times New Roman", fontSize: "14pt", bold: true, align: "center", lineHeight: 1.15 },
    { id: "s_alt", name: "Alt Başlık", block: "paragraph", fontFamily: "Times New Roman", fontSize: "12pt", bold: true, align: "left", lineHeight: 1.15 },
    { id: "s_rapor", name: "Rapor Gövdesi", block: "paragraph", fontFamily: "Times New Roman", fontSize: "12pt", align: "justify", lineHeight: 1.5, firstLine: 1.25 },
    { id: "s_tek", name: "Tek Aralık", block: "paragraph", fontSize: "11pt", align: "left", lineHeight: 1 },
    { id: "s_dipnot", name: "Dipnot Metni", block: "paragraph", fontSize: "9pt", align: "justify", lineHeight: 1 },
    { id: "s_tablom", name: "Tablo Metni", block: "paragraph", fontSize: "10pt", align: "left", lineHeight: 1 },
    { id: "s_onemli", name: "Önemli Not", block: "paragraph", bold: true, color: "#b91c1c", align: "justify" },
    { id: "s_kaynak", name: "Kaynakça", block: "paragraph", fontSize: "11pt", align: "left", lineHeight: 1.15 },
    { id: "s_romen", name: "Madde I. II. III.", block: "ordered", listStyle: "upper-roman" },
    { id: "s_harf", name: "Madde A. B. C.", block: "ordered", listStyle: "upper-alpha" },
    { id: "s_h1n", name: "1. Başlık (numaralı)", block: "h1", headNum: "legal" },
    { id: "s_h2n", name: "1.1 Alt başlık", block: "h2", headNum: "legal" },
    { id: "s_h3n", name: "1.1.1 Alt alt başlık", block: "h3", headNum: "legal" },
    { id: "s_h1r", name: "I. Başlık (Romen)", block: "h1", headNum: "outline" },
    { id: "s_h2r", name: "A. Alt başlık", block: "h2", headNum: "outline" },
    { id: "s_h3r", name: "1. Alt alt başlık", block: "h3", headNum: "outline" },
    { id: "s_h2a", name: "a) Alt başlık", block: "h2", headNum: "simple" },
    { id: "s_h3i", name: "i) Alt alt başlık", block: "h3", headNum: "simple" },
    { id: "s_madde_AP", name: "Madde A) B) C)", block: "ordered", listStyle: "upper-alpha-paren" },
    { id: "s_madde_ip", name: "Madde i) ii) iii)", block: "ordered", listStyle: "lower-roman-paren" },
    { id: "s_madde_1p", name: "Madde 1) 2) 3)", block: "ordered", listStyle: "decimal-paren" },
    { id: "s_madde_a", name: "Madde a. b. c.", block: "ordered", listStyle: "lower-alpha" },
    { id: "s_madde_out", name: "Madde 1. a. i. (anahat)", block: "ordered", listStyle: "outline" },
  ],
  letterheads: [],
  aiModels: {
    gemini: "gemini-2.5-flash",
    openai: "gpt-4o-mini",
    groq: "llama-3.3-70b-versatile",
    anthropic: "claude-haiku-5-5",
    openrouter: "meta-llama/llama-3.3-70b-instruct:free",
    custom: "",
  },
  remoteConfigUrl: "",
  showRuler: true,
  autoSaveSeconds: 20,
  dictationLang: "tr-TR",
  ribbon: [
    {
      id: "home",
      label: "Giriş",
      groups: [
        { label: "Pano", items: ["undo", "redo", "paste-mode", "paste-format"] },
        { label: "Yazı tipi", items: ["font-family", "font-size", "bold", "italic", "underline", "strike", "sup", "sub", "text-color", "highlight", "change-case", "format-painter", "clear-format"] },
        { label: "Paragraf", items: ["bullet-menu", "number-menu", "outdent", "indent", "align-left", "align-center", "align-right", "align-justify", "line-height"] },
        { label: "Stiller", items: ["styles"] },
        { label: "Düzenleme", items: ["find", "ai"] },
      ],
    },
    {
      id: "insert",
      label: "Ekle",
      groups: [
        { label: "Tablo", items: ["table-insert"] },
        { label: "Çizim", items: ["image-insert", "shape-gallery"] },
        { label: "Sayfa", items: ["header-edit", "footer-edit", "page-break", "page-number", "toc", "footnote", "var-highlight", "versions"] },
        { label: "Metin", items: ["link", "variables", "table-ref", "special-chars"] },
      ],
    },
    {
      id: "layout",
      label: "Düzen",
      groups: [
        { label: "Sayfa yapısı", items: ["page-setup", "orientation", "margins-preset", "ruler-toggle"] },
        { label: "Numaralandırma", items: ["page-number-settings"] },
        { label: "Görünüm", items: ["theme", "zoom", "split"] },
      ],
    },
    {
      id: "db",
      label: "Veritabanı",
      groups: [
        { label: "Veritabanı", items: ["db-load", "db-edit", "db-save"] },
        { label: "Kayıt", items: ["db-nav", "db-search"] },
        { label: "Analiz", items: ["db-stats"] },
        { label: "Değişkenler", items: ["variables", "var-highlight"] },
      ],
    },
    {
      id: "review",
      label: "İnceleme",
      groups: [
        { label: "Değişiklikler", items: ["track", "review-panel", "accept-all", "reject-all"] },
        { label: "Yorumlar", items: ["comment-add"] },
        { label: "Araçlar", items: ["dictation", "ai", "word-count"] },
      ],
    },
  ],
  contextMenu: ["clipboard", "format", "paragraph", "styles", "table", "toc", "variable", "comment", "ai"],
  floatingBar: ["bold", "italic", "underline", "text-color", "highlight", "comment-add", "variable-assign", "ai"],
};

function mergeKeys<T extends object>(a: T, b: Partial<T> | undefined): T {
  return { ...a, ...(b || {}) };
}

export function mergeConfig(base: FullConfig, patch: Partial<FullConfig> | null | undefined): FullConfig {
  if (!patch || typeof patch !== "object") return base;
  const out: FullConfig = { ...base, ...patch } as FullConfig;
  out.shortcuts = mergeKeys(base.shortcuts, patch.shortcuts);
  out.aiModels = mergeKeys(base.aiModels, patch.aiModels);
  // dizi alanları verilmişse tamamen yer değiştirir; verilmemişse varsayılan korunur
  // stil ön ayarları: kodla gelen yeni varsayılanlar kaybolmasın (kimliğe göre birleştir)
  if (Array.isArray((patch as any).stylePresets) && (patch as any).stylePresets.length) {
    const have = new Set((patch as any).stylePresets.map((x: any) => x.id));
    (out as any).stylePresets = [...(patch as any).stylePresets, ...(base as any).stylePresets.filter((x: any) => !have.has(x.id))];
  } else (out as any).stylePresets = base.stylePresets;
  // şerit: kodla gelen yeni sekmeler (ör. Veritabanı) eski kayıtlı yapılandırmada da görünsün
  if (Array.isArray((patch as any).ribbon) && (patch as any).ribbon.length) {
    const have = new Set((patch as any).ribbon.map((t: any) => t.id));
    (out as any).ribbon = [
      ...(patch as any).ribbon.map((t: any) => {
        const b = (base as any).ribbon.find((y: any) => y.id === t.id);
        if (!b || !Array.isArray(t.groups) || t.id !== "db") return t;
        const gl = new Set(t.groups.map((g: any) => g.label));
        const merged = t.groups.map((g: any) => {
          const bg = b.groups.find((y: any) => y.label === g.label);
          return bg ? { ...g, items: [...g.items, ...bg.items.filter((it: any) => !g.items.includes(it))] } : g;
        });
        return { ...t, groups: [...merged, ...b.groups.filter((g: any) => !gl.has(g.label))] };
      }),
      ...(base as any).ribbon.filter((t: any) => !have.has(t.id)),
    ];
  }
  for (const k of ["fonts", "sizes", "letterheads", "ribbon", "contextMenu", "floatingBar"] as const) {
    if (!Array.isArray((patch as any)[k]) || !(patch as any)[k].length) (out as any)[k] = (base as any)[k];
  }
  return out;
}

const LS_LOCAL = "aw.config.local";
const LS_REMOTE = "aw.config.remote";

export function loadConfig(): FullConfig {
  let cfg = DEFAULT_CONFIG;
  cfg = mergeConfig(cfg, ls.get<Partial<FullConfig> | null>(LS_REMOTE, null));
  cfg = mergeConfig(cfg, ls.get<Partial<FullConfig> | null>(LS_LOCAL, null));
  return cfg;
}

/** Yalnızca varsayılandan farklı olan kullanıcı ayarlarını saklar. */
export function saveLocalConfig(cfg: FullConfig) {
  const diff: Record<string, any> = {};
  for (const k of Object.keys(cfg) as (keyof FullConfig)[]) {
    if (k === "version") continue;
    if (JSON.stringify(cfg[k]) !== JSON.stringify(DEFAULT_CONFIG[k])) diff[k] = cfg[k];
  }
  ls.set(LS_LOCAL, diff);
}

export function resetLocalConfig() {
  ls.del(LS_LOCAL);
}

/** Uzak JSON'u (GitHub raw vb.) çeker ve önbelleğe yazar. Başarısız olursa sessizce eskisiyle devam eder. */
export async function fetchRemoteConfig(url: string): Promise<{ ok: boolean; changed: boolean; message: string }> {
  if (!url) return { ok: false, changed: false, message: "Adres tanımlı değil" };
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return { ok: false, changed: false, message: `HTTP ${res.status}` };
    const json = await res.json();
    if (!json || typeof json !== "object" || Array.isArray(json)) return { ok: false, changed: false, message: "Geçersiz yapılandırma" };
    // güvenlik: yalnızca veri alanları kabul edilir
    const allowed = ["version", "defaultPasteMode", "defaultFont", "defaultSize", "theme", "fonts", "sizes", "shortcuts", "stylePresets", "letterheads", "aiModels", "showRuler", "autoSaveSeconds", "dictationLang", "ribbon", "contextMenu", "floatingBar"];
    const clean: Record<string, any> = {};
    for (const k of allowed) if (k in json) clean[k] = json[k];
    const prev = JSON.stringify(ls.get(LS_REMOTE, null));
    ls.set(LS_REMOTE, clean);
    return { ok: true, changed: prev !== JSON.stringify(clean), message: `Sürüm ${clean.version ?? "?"} yüklendi` };
  } catch (e: any) {
    return { ok: false, changed: false, message: e?.message || "Ağ hatası" };
  }
}

export function applyTheme(theme: ThemeMode) {
  document.documentElement.setAttribute("data-theme", theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#1b1f27" : theme === "sepia" ? "#8a6a3b" : theme === "contrast" ? "#000000" : "#1f4e9c");
}
