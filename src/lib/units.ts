import { PageSettings, Region } from "../types";

export const PX_PER_CM = 96 / 2.54;
export const cmToPx = (cm: number) => cm * PX_PER_CM;
export const pxToCm = (px: number) => px / PX_PER_CM;
export const cmToTwip = (cm: number) => Math.round(cm * 567);
export const twipToCm = (t: number) => t / 567;

export const PAGE_SIZES: Record<PageSettings["size"], { w: number; h: number; label: string }> = {
  A4: { w: 21, h: 29.7, label: "A4 (21 × 29,7 cm)" },
  A3: { w: 29.7, h: 42, label: "A3 (29,7 × 42 cm)" },
  A5: { w: 14.8, h: 21, label: "A5 (14,8 × 21 cm)" },
  Letter: { w: 21.59, h: 27.94, label: "Letter (21,6 × 27,9 cm)" },
  Legal: { w: 21.59, h: 35.56, label: "Legal (21,6 × 35,6 cm)" },
};

export function pageDims(p: PageSettings): { w: number; h: number } {
  const s = PAGE_SIZES[p.size] || PAGE_SIZES.A4;
  return p.orientation === "landscape" ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}

export function emptyRegion(): Region {
  return {
    left: "",
    center: "",
    right: "",
    imageWidth: 120,
    imageAlign: "left",
    title: "",
    subtitle: "",
    titleAlign: "center",
    fontSize: 10,
  };
}

export function defaultPageSettings(): PageSettings {
  return {
    size: "A4",
    orientation: "portrait",
    margins: { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
    headerDistance: 1.25,
    footerDistance: 1.25,
    differentFirstPage: false,
    header: emptyRegion(),
    footer: emptyRegion(),
    firstHeader: { ...emptyRegion(), fontSize: 12 },
    numbering: {
      show: true,
      position: "footer-center",
      format: "Sayfa 1",
      excludeFirst: false,
      excludeRanges: "",
      startFromPage: 1,
    },
    pageColor: "#ffffff",
  };
}

/** "2-3, 7" -> [[2,3],[7,7]] */
export function parseRanges(s: string): [number, number][] {
  const out: [number, number][] = [];
  for (const part of (s || "").split(/[,;\s]+/)) {
    if (!part) continue;
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : a;
    out.push([Math.min(a, b), Math.max(a, b)]);
  }
  return out;
}

/** Sayfa (1 tabanlı) için gösterilecek numara; numara yoksa null. */
export function pageLabelFor(pageNo: number, total: number, p: PageSettings): string | null {
  const n = p.numbering;
  if (!n.show) return null;
  if (n.excludeFirst && pageNo === 1) return null;
  if (pageNo < Math.max(1, n.startFromPage || 1)) return null;
  for (const [a, b] of parseRanges(n.excludeRanges)) if (pageNo >= a && pageNo <= b) return null;
  const shown = pageNo - Math.max(1, n.startFromPage || 1) + 1;
  const shownTotal = Math.max(1, total - Math.max(1, n.startFromPage || 1) + 1);
  switch (n.format) {
    case "Sayfa 1":
      return `Sayfa ${shown}`;
    case "1 / N":
      return `${shown} / ${shownTotal}`;
    case "Sayfa 1 / N":
      return `Sayfa ${shown} / ${shownTotal}`;
    case "- 1 -":
      return `- ${shown} -`;
    default:
      return String(shown);
  }
}

export function expandTokens(text: string, pageNo: number, total: number, title: string): string {
  const d = new Date().toLocaleDateString("tr-TR");
  return text
    .replace(/\{sayfa\}/gi, String(pageNo))
    .replace(/\{toplam\}/gi, String(total))
    .replace(/\{tarih\}/gi, d)
    .replace(/\{baslik\}/gi, title.replace(/\.[^.]+$/, ""));
}

export function uid(prefix = "id"): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}
