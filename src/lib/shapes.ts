/** Şekil kütüphanesi: hem editör (SVG) hem Word dışa aktarma (PNG'ye çevirme) için ortak. */

export type ShapeKind =
  | "rect"
  | "round"
  | "ellipse"
  | "triangle"
  | "diamond"
  | "arrow"
  | "arrow2"
  | "line"
  | "bubble"
  | "star"
  | "textbox";

export const SHAPE_LIST: { kind: ShapeKind; label: string }[] = [
  { kind: "rect", label: "Dörtgen" },
  { kind: "round", label: "Yuvarlak köşeli" },
  { kind: "ellipse", label: "Daire / Elips" },
  { kind: "triangle", label: "Üçgen" },
  { kind: "diamond", label: "Eşkenar dörtgen" },
  { kind: "arrow", label: "Ok" },
  { kind: "arrow2", label: "Çift yönlü ok" },
  { kind: "line", label: "Çizgi" },
  { kind: "bubble", label: "Konuşma balonu" },
  { kind: "star", label: "Yıldız" },
  { kind: "textbox", label: "Metin kutusu" },
];

export interface ShapeAttrs {
  kind: ShapeKind;
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  align: "left" | "center" | "right";
}

export const defaultShape = (kind: ShapeKind): ShapeAttrs => ({
  kind,
  width: kind === "line" || kind === "arrow" || kind === "arrow2" ? 220 : kind === "textbox" ? 260 : 180,
  height: kind === "line" ? 24 : kind === "arrow" || kind === "arrow2" ? 48 : kind === "textbox" ? 90 : 110,
  fill: kind === "line" || kind === "arrow" || kind === "arrow2" ? "none" : kind === "textbox" ? "#ffffff" : "#eaf1fb",
  stroke: "#1f4e9c",
  strokeWidth: 2,
  align: "left",
});

/** Şeklin iç SVG çizimi (width x height kutusu içinde). */
export function shapeInnerSvg(a: ShapeAttrs): string {
  const { width: w, height: h, fill, stroke, strokeWidth: sw } = a;
  const common = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"`;
  const p = sw / 2 + 1;
  switch (a.kind) {
    case "rect":
    case "textbox":
      return `<rect x="${p}" y="${p}" width="${w - 2 * p}" height="${h - 2 * p}" ${common}/>`;
    case "round":
      return `<rect x="${p}" y="${p}" width="${w - 2 * p}" height="${h - 2 * p}" rx="${Math.min(w, h) * 0.18}" ${common}/>`;
    case "ellipse":
      return `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2 - p}" ry="${h / 2 - p}" ${common}/>`;
    case "triangle":
      return `<polygon points="${w / 2},${p} ${w - p},${h - p} ${p},${h - p}" ${common}/>`;
    case "diamond":
      return `<polygon points="${w / 2},${p} ${w - p},${h / 2} ${w / 2},${h - p} ${p},${h / 2}" ${common}/>`;
    case "line":
      return `<line x1="${p}" y1="${h / 2}" x2="${w - p}" y2="${h / 2}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>`;
    case "arrow": {
      const hd = Math.min(h * 0.6, 22);
      return (
        `<line x1="${p}" y1="${h / 2}" x2="${w - p - 2}" y2="${h / 2}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>` +
        `<polyline points="${w - p - hd},${h / 2 - hd / 1.4} ${w - p},${h / 2} ${w - p - hd},${h / 2 + hd / 1.4}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    }
    case "arrow2": {
      const hd = Math.min(h * 0.6, 22);
      return (
        `<line x1="${p + 2}" y1="${h / 2}" x2="${w - p - 2}" y2="${h / 2}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>` +
        `<polyline points="${w - p - hd},${h / 2 - hd / 1.4} ${w - p},${h / 2} ${w - p - hd},${h / 2 + hd / 1.4}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<polyline points="${p + hd},${h / 2 - hd / 1.4} ${p},${h / 2} ${p + hd},${h / 2 + hd / 1.4}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    }
    case "bubble": {
      const bh = h * 0.8;
      const r = Math.min(w, bh) * 0.16;
      const tx = w * 0.22;
      return `<path d="M ${p + r} ${p} H ${w - p - r} Q ${w - p} ${p} ${w - p} ${p + r} V ${bh - r} Q ${w - p} ${bh} ${w - p - r} ${bh} H ${tx + 26} L ${tx} ${h - p} L ${tx + 6} ${bh} H ${p + r} Q ${p} ${bh} ${p} ${bh - r} V ${p + r} Q ${p} ${p} ${p + r} ${p} Z" ${common}/>`;
    }
    case "star": {
      const cx = w / 2;
      const cy = h / 2 + 2;
      const R = Math.min(w, h) / 2 - p;
      const r = R * 0.42;
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? R : r;
        pts.push(`${(cx + Math.cos(ang) * rad).toFixed(1)},${(cy + Math.sin(ang) * rad).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(" ")}" ${common}/>`;
    }
  }
  return "";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Bağımsız SVG belgesi (metinli). Dışa aktarmada PNG'ye çevrilir. */
export function shapeToSvgString(a: ShapeAttrs, text: string, scale = 1): string {
  const lines = (text || "").split("\n").filter((l) => l.length);
  const fs = 14;
  const startY = a.height / 2 - ((lines.length - 1) * (fs * 1.25)) / 2 + fs * 0.35;
  const tspans = lines
    .map((l, i) => `<text x="${a.width / 2}" y="${startY + i * fs * 1.25}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${fs}" fill="#111">${esc(l)}</text>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${a.width * scale}" height="${a.height * scale}" viewBox="0 0 ${a.width} ${a.height}">${shapeInnerSvg(a)}${tspans}</svg>`;
}
