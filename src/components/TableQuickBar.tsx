import * as I from "./icons";
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { currentTable, setAllCells } from "../editor/tables";

/** Tablo içindeyken tablonun sağ üstünde beliren hızlı + / − çubuğu (satır, sütun ekle/çıkar). */
export default function TableQuickBar({ ed }: { ed: any }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!ed) return;
    const upd = () => {
      try {
        const info = ed.isDestroyed ? null : currentTable(ed.state);
        if (!info || !ed.isFocused) { setPos(null); return; }
        const dom = ed.view.nodeDOM(info.pos) as HTMLElement | null;
        const el = dom && (dom as any).querySelector ? ((dom.tagName === "TABLE" ? dom : dom.querySelector("table")) as HTMLElement | null) : null;
        if (!el) { setPos(null); return; }
        const r = el.getBoundingClientRect();
        if (r.bottom < 40 || r.top > window.innerHeight - 20) { setPos(null); return; }
        setPos({ top: r.top >= 44 ? r.top - 30 : Math.min(r.bottom + 4, window.innerHeight - 34), left: Math.min(window.innerWidth - 8, Math.max(260, r.right)) });
      } catch { setPos(null); }
    };
    upd();
    ed.on("selectionUpdate", upd); ed.on("transaction", upd); ed.on("focus", upd); ed.on("blur", () => setTimeout(upd, 150));
    window.addEventListener("scroll", upd, true); window.addEventListener("resize", upd);
    return () => { ed.off("selectionUpdate", upd); ed.off("transaction", upd); ed.off("focus", upd); window.removeEventListener("scroll", upd, true); window.removeEventListener("resize", upd); };
  }, [ed]);
  if (!ed || !pos) return null;
  const run = (fn: (c: any) => any) => (e: React.MouseEvent) => { e.preventDefault(); fn(ed.chain().focus()).run(); };
  const B = (label: React.ReactNode, title: string, fn: (c: any) => any, cls = "") => (
    <button className={"aw-tqb " + cls} title={title} onMouseDown={(e) => e.preventDefault()} onClick={run(fn)}>{label}</button>
  );
  return createPortal(
    <div className="aw-tqbar" style={{ top: pos.top, left: pos.left }} onMouseDown={(e) => e.preventDefault()}>
      <span>Satır</span>{B(<I.RowUpS />, "Üste satır ekle", (c) => c.addRowBefore())}{B(<I.RowDownS />, "Alta satır ekle", (c) => c.addRowAfter())}{B(<I.MinusS />, "Satırı sil", (c) => c.deleteRow(), "del")}
      <span className="sp">Sütun</span>{B(<I.ColLS />, "Sola sütun ekle", (c) => c.addColumnBefore())}{B(<I.ColRS />, "Sağa sütun ekle", (c) => c.addColumnAfter())}{B(<I.MinusS />, "Sütunu sil", (c) => c.deleteColumn(), "del")}
      <button className="aw-tqb sp" title="Tablo çizgilerini göster / gizle" onMouseDown={(e) => e.preventDefault()} onClick={() => { const a = ed.getAttributes("tableCell").borderWidth ?? ed.getAttributes("tableHeader").borderWidth ?? 1; setAllCells(ed, { borderWidth: Number(a) === 0 ? 1 : 0, borders: null }); }}><I.Grid /></button>
    </div>,
    document.body
  );
}
