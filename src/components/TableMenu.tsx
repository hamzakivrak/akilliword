import React from "react";
import { MenuItem, Sep } from "./ui";

interface Op { id: string; label: string; run: () => void; danger?: boolean }

/** Sade tablo menüsü: gruplanmış simge düğmeleri (ipucu için fareyi üzerine getirin). */
export default function TableMenu({ ops, onDone, onProps }: { ops: Op[]; onDone: () => void; onProps: () => void }) {
  const get = (id: string) => ops.find((o) => o.id === id);
  const btn = (id: string, icon: string, title: string) => {
    const o = get(id);
    return (
      <button key={id} className="aw-tmb" title={title} disabled={!o} onMouseDown={(e) => e.preventDefault()} onClick={() => { onDone(); o?.run(); }}>{icon}</button>
    );
  };
  const grp = (label: string, items: React.ReactNode) => (
    <div className="aw-tmg"><span className="gl">{label}</span><div className="gb">{items}</div></div>
  );
  return (
    <div style={{ minWidth: 262, padding: 4 }}>
      {grp("Satır", <>{btn("rowAbove", "⬒＋", "Üstüne satır ekle")}{btn("rowBelow", "⬓＋", "Altına satır ekle")}{btn("delRow", "⬚−", "Satırı sil")}</>)}
      {grp("Sütun", <>{btn("colLeft", "◧＋", "Soluna sütun ekle")}{btn("colRight", "◨＋", "Sağına sütun ekle")}{btn("delCol", "▯−", "Sütunu sil")}</>)}
      {grp("Hücre", <>{btn("merge", "⊞", "Hücreleri birleştir")}{btn("split", "⊟", "Hücreyi böl")}{btn("header", "▭", "Başlık satırı aç/kapat")}{btn("bg", "🎨", "Hücre rengi…")}{btn("border", "▢", "Kenarlık…")}{btn("bordersOn", "▦", "Kenarlıkları göster")}{btn("bordersOff", "▫", "Kenarlıkları gizle")}</>)}
      {grp("Dikey", <>{btn("vtop", "⤒", "Dikey hizala: üst")}{btn("vmid", "↕", "Dikey hizala: orta")}{btn("vbot", "⤓", "Dikey hizala: alt")}</>)}
      {grp("Metin", <>{btn("tal", "⯇", "Tablodaki/seçili hücrelerdeki metin: sola")}{btn("tac", "≡", "Metin: ortala")}{btn("tar", "⯈", "Metin: sağa")}{btn("taj", "☰", "Metin: iki yana")}</>)}
      {grp("Konum", <>{btn("tpl", "⇤", "Tablo konumu: sola")}{btn("tpc", "⇔", "Tablo konumu: ortala")}{btn("tpr", "⇥", "Tablo konumu: sağa")}</>)}
      {grp("Boyut", <>{btn("fitWin", "⛶", "Pencereye sığdır")}{btn("fitCont", "↔", "İçeriğe sığdır")}{btn("eq", "⫴", "Sütunları eşitle")}</>)}
      {grp("Bağlantı", <>{btn("sepUp", "✂↑", "Üstündeki tablodan ayır / bağla")}{btn("sepDown", "✂↓", "Alttaki tablodan ayır / bağla")}{btn("selLinked", "▦▦", "Bağlı tabloların hepsini seç")}{btn("splitHere", "⇅", "Tabloyu buradan ikiye böl")}{btn("paraBefore", "¶↑", "Tablonun üstüne paragraf ekle")}{btn("paraAfter", "¶↓", "Tablonun altına paragraf ekle")}</>)}
      <Sep />
      <MenuItem label="Tablo özellikleri…" onClick={() => { onDone(); onProps(); }} />
      {get("formula") && <MenuItem label={get("formula")!.label} onClick={() => { onDone(); get("formula")!.run(); }} />}
      {get("keyword") && <MenuItem label="Anahtar kelime ata…" onClick={() => { onDone(); get("keyword")!.run(); }} />}
      {get("rules") && <MenuItem label="Koşullu kurallar…" onClick={() => { onDone(); get("rules")!.run(); }} />}
      <MenuItem label="Tabloyu sil" danger onClick={() => { onDone(); get("delTable")?.run(); }} />
    </div>
  );
}
