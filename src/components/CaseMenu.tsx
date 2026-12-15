import React from "react";
import { MenuItem, Sep } from "./ui";
import { changeCase } from "../editor/commands";

/** Büyük/küçük harf menüsü (şerit ve sağ tık menüsü ortak): metni dönüştürür veya yalnızca görünümü değiştirir. */
export default function CaseMenuBody({ e, onDone }: { e: any; onDone: () => void }) {
  const go = (m: "sentence" | "lower" | "upper" | "title") => { changeCase(e, m); onDone(); };
  const vis = (v: string | null) => { e.chain().focus().setTextCase(v).run(); onDone(); };
  return (
    <div style={{ minWidth: 250 }}>
      <div className="aw-mh">Metni dönüştür</div>
      <MenuItem label="Cümle düzeni. (ilk harf büyük)" onClick={() => go("sentence")} />
      <MenuItem label="hepsi küçük harf" onClick={() => go("lower")} />
      <MenuItem label="HEPSİ BÜYÜK HARF" onClick={() => go("upper")} />
      <MenuItem label="Her Sözcüğün İlk Harfi Büyük" onClick={() => go("title")} />
      <Sep />
      <div className="aw-mh">Görünüm (metin değişmez)</div>
      <MenuItem label="Büyük harf görünümü" onClick={() => vis("upper")} />
      <MenuItem label="Küçük harf görünümü" onClick={() => vis("lower")} />
      <MenuItem label="Sözcük başları büyük görünümü" onClick={() => vis("title")} />
      <MenuItem label="Küçük büyük harf (small caps)" onClick={() => vis("small")} />
      <MenuItem label="Görünümü kaldır" onClick={() => vis(null)} />
      <div className="aw-note" style={{ padding: "2px 8px" }}>Kısayol: Shift+F3 (büyük → küçük → sözcük başları)</div>
    </div>
  );
}
