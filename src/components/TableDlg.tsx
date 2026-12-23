import React, { useMemo, useState } from "react";
import type { DlgProps } from "./Dialogs";
import { ColorGrid, Field, Modal, Seg } from "./ui";
import { PX_PER_CM, cmToPx, pageDims } from "../lib/units";
import { BorderPreset, currentColumn, currentColWidthsPx, currentTable, equalColumns, fitToContent, fitToWindow, selectedRows, setBorderPreset, setOneColumnWidth, setRowHeights, setTablePosition, toggleSep, selectLinkedTables, linkedGroup } from "../editor/tables";

const cm = (px: number) => Math.round((px / PX_PER_CM) * 100) / 100;
const px = (c: number) => c * PX_PER_CM;

/** Tablo özellikleri: satır yüksekliği, sütun genişliği, tablo konumu/boyutu, kenarlıklar, hücre arka planı. */
export default function TableProps({ x, close }: DlgProps) {
  const e = x.ed;
  const contentW = x.tab ? cmToPx(pageDims(x.tab.page).w - x.tab.page.margins.left - x.tab.page.margins.right) : 600;
  const info = currentTable(e.state);
  const widths = useMemo(() => (info ? currentColWidthsPx(e) : null), []);
  const col = info ? currentColumn(e.state, info) : 0;
  const rows = info ? selectedRows(e.state, info) : [];
  const row0 = info && rows.length ? info.node.child(rows[0]) : null;
  const [tab, setTab] = useState<"row" | "col" | "table" | "border" | "cell">("row");
  const [rh, setRh] = useState<string>(row0?.attrs.height ? String(cm(row0.attrs.height)) : "");
  const [exact, setExact] = useState(!!row0?.attrs.exact);
  const [rscope, setRscope] = useState<"sel" | "all">("sel");
  const [cw, setCw] = useState<string>(widths ? String(cm(widths[col])) : "");
  const [cscope, setCscope] = useState<"one" | "all">("one");
  const [bw, setBw] = useState(1);
  const [bc, setBc] = useState("#000000");
  const [bscope, setBscope] = useState<"cells" | "table">("table");
  const [indent, setIndent] = useState<string>(info?.node.attrs.indent ? String(cm(info.node.attrs.indent)) : "0");
  const [msg, setMsg] = useState("");
  if (!info) return <Modal title="Tablo özellikleri" size="narrow" onClose={close}><div className="aw-note">İmleci bir tablonun içine koyun.</div></Modal>;
  const group = linkedGroup(e.state.doc, info.pos);
  const note = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  const B = (label: string, run: () => void, primary = false) => <button className={primary ? "aw-primary" : "aw-secondary"} onClick={run}>{label}</button>;

  return (
    <Modal title="Tablo özellikleri" size="wide" onClose={close} footer={<button className="aw-secondary" onClick={close}>Kapat</button>}>
      <Seg value={tab} onChange={setTab as any} options={[{ v: "row", l: "Satır" }, { v: "col", l: "Sütun" }, { v: "table", l: "Tablo" }, { v: "border", l: "Kenarlık" }, { v: "cell", l: "Hücre" }]} />
      {msg && <div className="aw-note" style={{ color: "var(--accent)" }}>{msg}</div>}
      {tab === "row" && (
        <div className="aw-col">
          <div className="aw-note">Seçili satır(lar): {rows.map((r) => r + 1).join(", ") || "—"}. Boş bırakırsanız yükseklik içeriğe göre ayarlanır.</div>
          <div className="aw-row">
            <Field label="Yükseklik (cm)"><input className="aw-in" inputMode="decimal" value={rh} onChange={(ev) => setRh(ev.target.value.replace(",", "."))} placeholder="otomatik" /></Field>
            <Field label="Kural"><Seg value={exact ? "e" : "a"} onChange={(v) => setExact(v === "e")} options={[{ v: "a", l: "En az" }, { v: "e", l: "Tam" }]} /></Field>
            <Field label="Uygulanacak"><Seg value={rscope} onChange={setRscope as any} options={[{ v: "sel", l: "Seçili satırlar" }, { v: "all", l: "Tüm satırlar" }]} /></Field>
          </div>
          {B("Uygula", () => { const v = parseFloat(rh); setRowHeights(e, v > 0 ? px(v) : null, exact, rscope === "all"); note("Satır yüksekliği uygulandı"); }, true)}
        </div>
      )}
      {tab === "col" && (
        <div className="aw-col">
          <div className="aw-note">Sütun {col + 1} / {info.map.width}{widths ? ` — şu an ${cm(widths[col])} cm; tablo toplamı ${cm(widths.reduce((a, b) => a + b, 0))} cm` : ""}.</div>
          <div className="aw-row">
            <Field label="Genişlik (cm)"><input className="aw-in" inputMode="decimal" value={cw} onChange={(ev) => setCw(ev.target.value.replace(",", "."))} /></Field>
            <Field label="Uygulanacak"><Seg value={cscope} onChange={setCscope as any} options={[{ v: "one", l: "Bu sütun" }, { v: "all", l: "Tüm sütunlar (eşit)" }]} /></Field>
          </div>
          <div className="aw-row">
            {B("Uygula", () => { const v = parseFloat(cw); if (!(v > 0)) return note("Geçerli bir genişlik girin"); if (cscope === "all") { const n = info.map.width; const w = Array.from({ length: n }, () => px(v)); import("../editor/tables").then((m) => m.applyColWidths(e, w)); } else setOneColumnWidth(e, col, px(v)); note("Sütun genişliği uygulandı"); }, true)}
            {B("Sütunları eşitle", () => { equalColumns(e); note("Sütunlar eşitlendi"); })}
          </div>
          <div className="aw-note">İpucu: Sütun çizgisini sürüklerken <b>Ctrl</b> basılıysa tüm sütunlar eşitlenir; basılı değilse yalnızca o sütun oynar.</div>
        </div>
      )}
      {tab === "table" && (
        <div className="aw-col">
          <div className="aw-row">
            <Field label="Konum"><Seg value={(info.node.attrs.align as any) || "left"} onChange={(v) => { setTablePosition(e, v === "left" ? "left" : v, v === "left" ? px(parseFloat(indent) || 0) : 0); note("Konum uygulandı"); }} options={[{ v: "left", l: "Sola" }, { v: "center", l: "Ortala" }, { v: "right", l: "Sağa" }]} /></Field>
            <Field label="Soldan girinti (cm, eksi olabilir)"><input className="aw-in" inputMode="decimal" value={indent} onChange={(ev) => setIndent(ev.target.value.replace(",", "."))} onBlur={() => setTablePosition(e, "left", px(parseFloat(indent) || 0))} /></Field>
          </div>
          <div className="aw-row">
            {B("Pencereye sığdır", () => { fitToWindow(e, contentW); note("Sığdırıldı"); })}
            {B("İçeriğe sığdır", () => { fitToContent(e, contentW); note("İçeriğe sığdırıldı"); })}
          </div>
          <div className="aw-h">Alt alta tablolar</div>
          <div className="aw-note">Bitişik tablolar (aralarında yalnızca boş satır olan) varsayılan olarak <b>bağlıdır</b>: sütun çizgisi sürüklendiğinde aynı hizadaki çizgiler diğer tablolarda da birlikte oynar. Şu an bu grupta {group.length} tablo var.</div>
          <div className="aw-row">
            {B("Üstündeki tablodan ayır / bağla", () => { const r = toggleSep(e, false); note(r === null ? "Tablo bulunamadı" : r ? "Üstündeki tablodan ayrıldı" : "Üstündeki tabloya bağlandı"); })}
            {B("Alttaki tablodan ayır / bağla", () => { const r = toggleSep(e, true); note(r === null ? "Altta bitişik tablo yok" : r ? "Alttaki tablodan ayrıldı" : "Alttaki tabloya bağlandı"); })}
            {B("Bağlı tabloların hepsini seç", () => { const n = selectLinkedTables(e); note(n > 1 ? `${n} tablo seçildi` : "Bağlı başka tablo yok"); })}
          </div>
        </div>
      )}
      {tab === "border" && (
        <div className="aw-col">
          <div className="aw-row">
            <Field label="Kalınlık (px)"><input className="aw-in" type="number" min={0} max={8} step={0.5} value={bw} onChange={(ev) => setBw(parseFloat(ev.target.value) || 0)} /></Field>
            <Field label="Renk"><input type="color" value={bc} onChange={(ev) => setBc(ev.target.value)} /></Field>
            <Field label="Uygulanacak"><Seg value={bscope} onChange={setBscope as any} options={[{ v: "table", l: "Tüm tablo(lar)" }, { v: "cells", l: "Seçili hücreler" }]} /></Field>
          </div>
          <div className="aw-row" style={{ flexWrap: "wrap" }}>
            {([["none", "Kenarlık yok"], ["all", "Tüm çizgiler"], ["outer", "Dış çerçeve"], ["inner", "İç çizgiler"], ["horizontal", "Yalnız yatay"], ["vertical", "Yalnız dikey"]] as [BorderPreset, string][]).map(([p, l]) => (
              <button key={p} className="aw-secondary aw-bprev" title={l} onClick={() => { setBorderPreset(e, p, p === "none" ? 0 : bw || 1, bc, bscope); note(l + " uygulandı"); }}>
                <span className={"bx " + p} />{l}
              </button>
            ))}
          </div>
          <div className="aw-note">Birden çok tablo metin seçimiyle seçilmişse “Tüm tablo(lar)” hepsine uygulanır.</div>
        </div>
      )}
      {tab === "cell" && (
        <div className="aw-col">
          <div className="aw-h">Arka plan (seçili hücreler)</div>
          <ColorGrid allowNone noneLabel="Renk yok" onPick={(c) => { e.chain().focus().setCellAttribute("background", c).run(); note("Arka plan uygulandı"); }} />
          <div className="aw-h">Dikey hizalama</div>
          <div className="aw-row">
            {([["top", "Üst"], ["middle", "Orta"], ["bottom", "Alt"]] as const).map(([v, l]) => <button key={v} className="aw-secondary" onClick={() => { e.chain().focus().setCellAttribute("vAlign", v).run(); note("Hizalandı"); }}>{l}</button>)}
          </div>
        </div>
      )}
    </Modal>
  );
}
