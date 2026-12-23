import * as I from "./icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { buildExtensions } from "../editor/extensions";
import { legacyToBlocks } from "../editor/regionHtml";
import { loadImageFile } from "../lib/imageUtil";
import type { Region, RegionPages } from "../types";
import { REGION_PAGES } from "../lib/regionPages";
import { setAllCells, currentTable } from "../editor/tables";

/** Yazarken ara değerleri ("1." , "-") bozmayan sayı alanı: yerel metin tutar, geçerli sayıda dışarı bildirir. */
function NumField({ value, onChange, width = 54, step = 0.25, min }: { value: number; onChange: (v: number) => void; width?: number; step?: number; min?: number }) {
  const [txt, setTxt] = useState(String(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(String(value)); }, [value, focus]);
  return (
    <input type="text" inputMode="decimal" style={{ width }} value={txt} data-step={step} data-min={min}
      onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); setTxt(String(value)); }}
      onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const v = Math.round((value + (e.key === "ArrowUp" ? step : -step)) * 100) / 100; onChange(min !== undefined ? Math.max(min, v) : v); } }}
      onChange={(e) => { setTxt(e.target.value); const v = parseFloat(e.target.value.replace(",", ".")); if (Number.isFinite(v)) onChange(v); }} />
  );
}

/** Üst bilgi / alt bilgi / antet: sayfanın üzerinde, yerinde düzenleme. */
export default function InlineRegion({ region, kind, showFirstToggle, diffFirst, scale = 1, onSave, onCancel, onDialog, innerRef }: {
  region: Region;
  kind: "header" | "first" | "footer";
  showFirstToggle: boolean;
  diffFirst: boolean;
  scale?: number;
  onSave: (r: Region, diffFirst: boolean) => void;
  onCancel: () => void;
  onDialog: () => void;
  innerRef?: (el: HTMLDivElement | null) => void;
}) {
  const [fs, setFs] = useState(region.fontSize || 10);
  const [diff, setDiff] = useState(diffFirst);
  const [pg, setPg] = useState<RegionPages>(region.pages || "all");
  const edRef = useRef<any>(null);
  const putImage = async (f: File) => {
    const img = await loadImageFile(f, 1400);
    edRef.current?.chain().focus().setImage({ src: img.src, width: Math.min(img.width, 140) } as any).run();
    selectPrevImage();
  };
  /** Eklenen resmi seçili yap: köşe tutamaçları hemen görünsün, Delete ile silinsin. */
  const selectPrevImage = () => {
    const e = edRef.current;
    if (!e) return;
    const { state, view } = e;
    const { from } = state.selection;
    const n = state.doc.nodeAt(from - 1);
    if (n && n.type.name === "image") {
      import("@tiptap/pm/state").then(({ NodeSelection }) => view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, from - 1))));
    }
  };
  const [, setTick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const exts = useMemo(() => buildExtensions().filter((e: any) => e.name !== "pagination"), []);
  const ed = useEditor({
    extensions: exts,
    content: { type: "doc", content: region.blocks && region.blocks.length ? region.blocks : legacyToBlocks(region) } as any,
    autofocus: "end",
    editorProps: {
      attributes: { class: "aw-inline-region-ed", spellcheck: "true", lang: "tr" },
      handlePaste: (_v, ev) => {
        const fs = Array.from((ev as ClipboardEvent).clipboardData?.files || []).filter((f) => f.type.startsWith("image/"));
        if (!fs.length) return false;
        ev.preventDefault(); fs.forEach((f) => void putImage(f)); return true;
      },
      handleDrop: (_v, ev) => {
        const fs = Array.from((ev as DragEvent).dataTransfer?.files || []).filter((f) => f.type.startsWith("image/"));
        if (!fs.length) return false;
        ev.preventDefault(); fs.forEach((f) => void putImage(f)); return true;
      },
    },
  });
  edRef.current = ed;
  // resim köşe tutamaçları sayfa ölçeğini buradan okur (sayfalama eklentisi bu düzenleyicide yok)
  if (ed) (ed.storage as any).pagination = { layout: { scale } };
  const [tblForm, setTblForm] = useState<{ r: number; c: number } | null>(null);
  useEffect(() => {
    if (!ed) return;
    const f = () => setTick((n) => n + 1);
    ed.on("selectionUpdate", f);
    ed.on("transaction", f);
    return () => { ed.off("selectionUpdate", f); ed.off("transaction", f); };
  }, [ed]);
  if (!ed) return null;
  const inTable = !!currentTable(ed.state);
  const attr = (k: string) => Number((ed.getAttributes("heading")[k] ?? ed.getAttributes("paragraph")[k]) || 0);
  const save = () => {
    const blocks = ed.getJSON().content || [];
    const empty = blocks.every((b: any) => b.type === "paragraph" && !(b.content || []).length);
    onSave({ ...region, pages: kind === "first" ? undefined : pg, blocks: empty ? undefined : blocks, fontSize: fs, left: "", center: "", right: "", title: "", subtitle: "", image: undefined }, diff);
  };
  const B = (label: React.ReactNode, run: () => void, title?: string, on?: boolean) => (
    <button className={"aw-ir-btn" + (on ? " on" : "")} title={title} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  );
  const chain = () => ed.chain().focus();
  const upImg = async (f?: File | null) => {
    if (!f) return;
    const img = await loadImageFile(f, 1400);
    chain().setImage({ src: img.src, width: Math.min(img.width, 140) } as any).run();
    selectPrevImage();
  };
  return (
    <div className="aw-inline-region" ref={innerRef} style={{ fontSize: fs + "pt", ["--bs" as any]: fs + "pt", color: region.color || undefined }}>
      <div className="aw-inline-edwrap"><EditorContent editor={ed} /></div>
      <div className={"aw-ir-bar" + (kind === "footer" ? " up" : "")} onMouseDown={(e) => { if (!["INPUT", "SELECT", "OPTION", "TEXTAREA"].includes((e.target as HTMLElement).tagName)) e.preventDefault(); }}>
        {B(<I.Bold />, () => chain().toggleBold().run(), "Kalın", ed.isActive("bold"))}
        {B(<I.Italic />, () => chain().toggleItalic().run(), "İtalik", ed.isActive("italic"))}
        {B(<I.Underline />, () => chain().toggleUnderline().run(), "Altı çizili", ed.isActive("underline"))}
        {B(<I.AlignL />, () => chain().setTextAlign("left").run(), "Sola")}
        {B(<I.AlignC />, () => chain().setTextAlign("center").run(), "Ortala")}
        {B(<I.AlignR />, () => chain().setTextAlign("right").run(), "Sağa")}
        {B(<I.AlignJ />, () => chain().setTextAlign("justify").run(), "İki yana")}
        {B(<I.Indent />, () => (ed.commands as any).changeIndent(0.5), "0,5 cm içeri")}
        {B(<I.Outdent />, () => (ed.commands as any).changeIndent(-0.5), "0,5 cm geri")}
        <label title="Satır girintisi (cm)">girinti <NumField min={0} value={attr("indent")} onChange={(v) => (ed.commands as any).setIndent(v)} /></label>
        <label title="İlk satır (cm)">ilk satır <NumField value={attr("firstLine")} onChange={(v) => (ed.commands as any).setFirstLine(v)} /></label>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { upImg(e.target.files?.[0]); e.target.value = ""; }} />
        {B(<I.ImageSm />, () => fileRef.current?.click(), "Resim ekle")}
        {ed.isActive("image") && (
          <label title="Resim genişliği (px)">resim <NumField width={58} step={5} min={16} value={Number(ed.getAttributes("image").width) || 100} onChange={(v) => chain().updateAttributes("image", { width: Math.max(16, v), height: null }).run()} /></label>
        )}
        {B(<I.TableSm />, () => setTblForm((f) => (f ? null : { r: 1, c: 3 })), "Tablo ekle (satır × sütun seç)", !!tblForm)}
        {tblForm && (
          <span className="aw-ir-tblform">
            <NumField width={40} step={1} min={1} value={tblForm.r} onChange={(v) => setTblForm({ ...tblForm, r: Math.max(1, Math.min(30, Math.round(v))) })} /> satır ×
            <NumField width={40} step={1} min={1} value={tblForm.c} onChange={(v) => setTblForm({ ...tblForm, c: Math.max(1, Math.min(12, Math.round(v))) })} /> sütun
            <button className="aw-ir-btn ok" onMouseDown={(e) => e.preventDefault()} onClick={() => { chain().insertTable({ rows: tblForm.r, cols: tblForm.c, withHeaderRow: false }).run(); setTblForm(null); }}>Ekle</button>
          </span>
        )}
        {inTable && (
          <span className="aw-ir-tblform" title="Tablo araçları">
            {B("＋S", () => chain().addRowAfter().run(), "Alta satır ekle")}
            {B("−S", () => chain().deleteRow().run(), "Satırı sil")}
            {B("＋Sü", () => chain().addColumnAfter().run(), "Sağa sütun ekle")}
            {B("−Sü", () => chain().deleteColumn().run(), "Sütunu sil")}
            {B("⊞", () => chain().mergeCells().run(), "Seçili hücreleri birleştir (hücreleri sürükleyerek seçin)")}
            {B("⊟", () => chain().splitCell().run(), "Birleşik hücreyi böl")}
            {B("▤ çizgiler", () => { const w = Number(ed.getAttributes("tableCell").borderWidth ?? ed.getAttributes("tableHeader").borderWidth ?? 1); setAllCells(ed, { borderWidth: w === 0 ? 1 : 0, borders: null }); }, "Tablo çizgilerini göster / gizle")}
            {B(<I.Trash />, () => chain().deleteTable().run(), "Tabloyu sil")}
          </span>
        )}
        {B("{sayfa}", () => chain().insertContent("{sayfa}").run(), "Sayfa numarası")}
        {B("{toplam}", () => chain().insertContent("{toplam}").run(), "Toplam sayfa")}
        <label title="Yazı boyutu (pt)">pt <NumField width={48} step={1} min={6} value={fs} onChange={(v) => setFs(Math.min(40, Math.max(6, v)))} /></label>
        {kind !== "first" && <label title="Bu üst/alt bilgi hangi sayfalarda görünsün">sayfalar <select value={pg} onChange={(e) => setPg(e.target.value as RegionPages)} style={{ fontSize: 12 }}>{REGION_PAGES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>}
        {showFirstToggle && <label title="İlk sayfada farklı antet"><input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} /> ilk sayfa farklı</label>}
        <span style={{ flex: 1 }} />
        <button className="aw-ir-btn" onClick={onDialog} title="Ayrı pencerede düzenle">⧉</button>
        <button className="aw-ir-btn ok" onClick={save}>✓ Bitti</button>
        <button className="aw-ir-btn" onClick={onCancel}>✕ İptal</button>
      </div>
    </div>
  );
}
