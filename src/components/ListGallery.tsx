import React from "react";
import { LIST_STYLES } from "../editor/basic";

const ALPHA = (n: number, up: boolean) => String.fromCharCode((up ? 64 : 96) + n);
const ROMAN = (n: number, up: boolean) => { const r = ["", "i", "ii", "iii", "iv", "v"][n] || String(n); return up ? r.toUpperCase() : r; };
function marker(style: string, n: number): string {
  const paren = style.endsWith("-paren"), base = style.replace("-paren", "");
  const sfx = paren ? ")" : ".";
  switch (base) {
    case "decimal": return n + sfx;
    case "lower-alpha": return ALPHA(n, false) + sfx;
    case "upper-alpha": return ALPHA(n, true) + sfx;
    case "lower-roman": return ROMAN(n, false) + sfx;
    case "upper-roman": return ROMAN(n, true) + sfx;
  }
  return n + ".";
}

/** Her stil için gerçek görünümü yansıtan küçük önizleme satırları: [işaret, girinti düzeyi, metin]. */
function rows(id: string, kind: "bullet" | "ordered"): [string, number, string][] {
  if (kind === "bullet") { const s = LIST_STYLES.find((l) => l.id === id)!.sample; return [[s, 0, "Birinci madde"], [s, 0, "İkinci madde"], [s, 1, "Alt madde"]]; }
  if (id === "legal") return [["1.", 0, "Başlık"], ["1.1", 1, "Alt madde"], ["1.2", 1, "Alt madde"], ["2.", 0, "Başlık"]];
  if (id === "outline") return [["1.", 0, "Başlık"], ["a.", 1, "Alt madde"], ["i.", 2, "Alt alt madde"], ["2.", 0, "Başlık"]];
  return [[marker(id, 1), 0, "Birinci madde"], [marker(id, 2), 0, "İkinci madde"], [marker(id, 3), 0, "Üçüncü madde"]];
}

/** Madde işareti / numaralandırma seçici: biçime uygun önizleme kartları. */
export default function ListGallery({ kind, current, onPick }: { kind: "bullet" | "ordered"; current?: string; onPick: (id: string) => void }) {
  return (
    <div className="aw-listgal">
      {LIST_STYLES.filter((s) => s.kind === kind).map((s) => (
        <button key={s.id} type="button" className={"aw-listcard" + (current === s.id ? " on" : "")} title={s.label} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(s.id)}>
          <div className="pv">
            {rows(s.id, kind).map(([m, lv, t], i) => (
              <div key={i} style={{ paddingLeft: lv * 12 }}><b>{m}</b> <span>{t}</span></div>
            ))}
          </div>
          <div className="nm">{s.label}</div>
        </button>
      ))}
    </div>
  );
}
