import React from "react";
import type { TextStylePreset } from "../types";
import { LIST_STYLES } from "../editor/basic";
import { HEAD_NUM_STYLES } from "../lib/headNum";
import { MenuItem, Sep } from "./ui";
import { applyPreset, setHeadNum } from "../editor/commands";

/** Stil satırı: yazı tipi, boyut, hizalama, numaralandırma ve alt başlık biçimini yansıtan önizleme. */
export function StyleRow({ p }: { p: TextStylePreset }) {
  const lvl = p.block === "h1" ? 1 : p.block === "h2" ? 2 : p.block === "h3" ? 3 : 0;
  const px = lvl ? [0, 19, 16, 14][lvl] : Math.min(18, Math.max(10, Math.round((parseFloat(p.fontSize || "11") || 11) * 1.15)));
  let prefix = "";
  if (lvl && p.headNum) prefix = HEAD_NUM_STYLES.find((h) => h.id === p.headNum)!.sample[lvl - 1] + " ";
  if ((p.block === "ordered" || p.block === "bullet") && p.listStyle) prefix = (LIST_STYLES.find((l) => l.id === p.listStyle)?.sample || "•") + " ";
  const indent = lvl >= 2 ? (lvl - 1) * 10 : 0;
  return (
    <span style={{ display: "block", width: "100%", textAlign: p.align || "left", paddingLeft: indent, fontFamily: p.fontFamily, fontSize: px, fontWeight: lvl || p.bold ? 700 : 400, fontStyle: p.italic ? "italic" : "normal", textDecoration: p.underline ? "underline" : undefined, color: p.color, lineHeight: p.lineHeight ? Math.max(1, p.lineHeight) : 1.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      {prefix}{p.name}
      {p.lineHeight && p.lineHeight !== 1 ? <small style={{ opacity: 0.5, fontWeight: 400, marginLeft: 6 }}>{p.lineHeight}×</small> : null}
    </span>
  );
}

const grouped = (all: TextStylePreset[]) => {
  const g: [string, TextStylePreset[]][] = [
    ["Metin", all.filter((p) => p.block === "paragraph" || !p.block)],
    ["Başlıklar ve alt başlıklar", all.filter((p) => p.block === "h1" || p.block === "h2" || p.block === "h3")],
    ["Numaralı / işaretli maddeler", all.filter((p) => p.block === "ordered" || p.block === "bullet")],
  ];
  return g.filter(([, l]) => l.length);
};

/** Stil galerisi içeriği (şerit menüsü ve sağ tık menüsü ortak kullanır). */
export function StyleGalleryBody({ e, presets, userIds, onDone, onSave, onManage }: {
  e: any; presets: TextStylePreset[]; userIds: Set<string>; onDone: () => void; onSave: () => void; onManage?: () => void;
}) {
  return (
    <div style={{ maxHeight: "60vh", overflowY: "auto", minWidth: 260 }}>
      {grouped(presets).map(([title, list]) => (
        <React.Fragment key={title}>
          <div className="aw-mh">{title}</div>
          {list.map((p) => <MenuItem key={p.id} label={<StyleRow p={p} />} onClick={() => { applyPreset(e, p); onDone(); }} k={userIds.has(p.id) ? "özel" : ""} />)}
        </React.Fragment>
      ))}
      <Sep />
      <div className="aw-mh">Başlık numaralandırma</div>
      {HEAD_NUM_STYLES.map((h) => <MenuItem key={h.id} label={"Tüm başlıklar: " + h.label} onClick={() => { setHeadNum(e, h.id, true); onDone(); }} />)}
      {HEAD_NUM_STYLES.map((h) => <MenuItem key={"o" + h.id} label={"Yalnız seçili başlık: " + h.label} onClick={() => { setHeadNum(e, h.id, false); onDone(); }} />)}
      <MenuItem label="Başlık numaralarını kaldır (tümü)" onClick={() => { setHeadNum(e, null, true); onDone(); }} />
      <MenuItem label="Seçili başlığın numarasını kaldır" onClick={() => { setHeadNum(e, null, false); onDone(); }} />
      <Sep />
      <MenuItem label="Seçimden yeni stil oluştur…" onClick={onSave} />
      {onManage && <MenuItem label="Özel stilleri yönet…" onClick={onManage} />}
    </div>
  );
}
