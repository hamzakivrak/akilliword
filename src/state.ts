import type { DocTab } from "./types";
import type { FullConfig } from "./lib/config";
import { defaultPageSettings, uid } from "./lib/units";

/** Açık sekme adlarını veren sağlayıcı (App kurar). Yeni belge adı, kullanılmayan en küçük numarayı alır. */
export const openTitles = { get: (): string[] => [] as string[] };
export function lowestFreeNo(prefix = "Belge", extra: string[] = []): number {
  const used = new Set<number>();
  const re = new RegExp("^" + prefix + "\\s?(\\d+)\\.", "i");
  for (const t of [...openTitles.get(), ...extra]) { const m = re.exec(t); if (m) used.add(Number(m[1])); }
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

export function newTab(cfg: FullConfig, partial: Partial<DocTab> = {}): DocTab {
  const now = Date.now();
  return {
    id: uid("tab"),
    title: `Belge${lowestFreeNo()}.docx`,
    doc: { type: "doc", content: [{ type: "paragraph" }] },
    rev: 0,
    savedRev: 0,
    page: defaultPageSettings(),
    comments: [],
    rules: [],
    trackChanges: false,
    baseFont: cfg.defaultFont,
    baseSize: cfg.defaultSize,
    createdAt: now,
    updatedAt: now,
    format: "docx",
    imported: false,
    ...partial,
  };
}

export const isDirty = (t: DocTab) => t.rev !== t.savedRev;

export const PALETTE = [
  "#000000", "#434343", "#666666", "#999999", "#cccccc", "#ffffff",
  "#c00000", "#ff0000", "#ff9900", "#ffff00", "#92d050", "#00b050",
  "#00b0f0", "#0070c0", "#002060", "#7030a0", "#ff66cc", "#a52a2a",
  "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#cfe2f3",
  "#d9d2e9", "#ead1dc", "#e6b8af", "#b6d7a8", "#a2c4c9", "#9fc5e8",
];

export const SPECIAL_CHARS = ["©", "®", "™", "§", "°", "±", "×", "÷", "€", "₺", "£", "→", "←", "↑", "↓", "•", "…", "–", "—", "№", "½", "¼", "¾", "≤", "≥", "≠", "∑", "√", "µ", "α", "β", "Δ", "Ω"];

export interface PaneInfo {
  pages: number;
  words: number;
  chars: number;
}

export function countWords(text: string): number {
  const m = text.trim().match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
}

export function download(name: string, text: string, mime = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
