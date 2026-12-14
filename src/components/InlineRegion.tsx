import React, { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { buildExtensions } from "../editor/extensions";
import { legacyToBlocks } from "../editor/regionHtml";
import { loadImageFile } from "../lib/imageUtil";
import type { Region, RegionPages } from "../types";
import { REGION_PAGES } from "../lib/regionPages";

/** Üst bilgi / alt bilgi / antet: sayfanın üzerinde, yerinde düzenleme. */
export default function InlineRegion({ region, kind, showFirstToggle, diffFirst, onSave, onCancel, onDialog, innerRef }: {
  region: Region;
  kind: "header" | "first" | "footer";
  showFirstToggle: boolean;
  diffFirst: boolean;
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
  useEffect(() => {
    if (!ed) return;
    const f = () => setTick((n) => n + 1);
    ed.on("selectionUpdate", f);
    ed.on("transaction", f);
    return () => { ed.off("selectionUpdate", f); ed.off("transaction", f); };
  }, [ed]);
  if (!ed) return null;
  const attr = (k: string) => Number((ed.getAttributes("heading")[k] ?? ed.getAttributes("paragraph")[k]) || 0);
  const save = () => {
    const blocks = ed.getJSON().content || [];
    const empty = blocks.every((b: any) => b.type === "paragraph" && !(b.content || []).length);
    onSave({ ...region, pages: kind === "first" ? undefined : pg, blocks: empty ? undefined : blocks, fontSize: fs, left: "", center: "", right: "", title: "", subtitle: "", image: undefined }, diff);
  };
  const B = (label: string, run: () => void, title?: string, on?: boolean) => (
    <button className={"aw-ir-btn" + (on ? " on" : "")} title={title || label} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  );
  const chain = () => ed.chain().focus();
  const upImg = async (f?: File | null) => {
    if (!f) return;
    const img = await loadImageFile(f, 1400);
    chain().setImage({ src: img.src, width: Math.min(img.width, 140) } as any).run();
  };
  return (
    <div className="aw-inline-region" ref={innerRef} style={{ fontSize: fs + "pt", color: region.color || undefined }}>
      <div className="aw-inline-edwrap"><EditorContent editor={ed} /></div>
      <div className={"aw-ir-bar" + (kind === "footer" ? " up" : "")} onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== "INPUT") e.preventDefault(); }}>
        {B("K", () => chain().toggleBold().run(), "Kalın", ed.isActive("bold"))}
        {B("İ", () => chain().toggleItalic().run(), "İtalik", ed.isActive("italic"))}
        {B("A̲", () => chain().toggleUnderline().run(), "Altı çizili", ed.isActive("underline"))}
        {B("⯇", () => chain().setTextAlign("left").run(), "Sola")}
        {B("≡", () => chain().setTextAlign("center").run(), "Ortala")}
        {B("⯈", () => chain().setTextAlign("right").run(), "Sağa")}
        {B("☰", () => chain().setTextAlign("justify").run(), "İki yana")}
        {B("⇥", () => (ed.commands as any).changeIndent(0.5), "0,5 cm içeri")}
        {B("⇤", () => (ed.commands as any).changeIndent(-0.5), "0,5 cm geri")}
        <label title="Satır girintisi (cm)">girinti <input type="number" step={0.25} min={0} style={{ width: 54 }} value={attr("indent")} onChange={(e) => (ed.commands as any).setIndent(parseFloat(e.target.value) || 0)} /></label>
        <label title="İlk satır (cm)">ilk satır <input type="number" step={0.25} style={{ width: 54 }} value={attr("firstLine")} onChange={(e) => (ed.commands as any).setFirstLine(parseFloat(e.target.value) || 0)} /></label>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { upImg(e.target.files?.[0]); e.target.value = ""; }} />
        {B("🖼", () => fileRef.current?.click(), "Resim ekle")}
        {ed.isActive("image") && (
          <label title="Resim genişliği (px)">resim <input type="number" min={16} style={{ width: 58 }} value={Number(ed.getAttributes("image").width) || 100} onChange={(e) => chain().updateAttributes("image", { width: parseFloat(e.target.value) || 100, height: null }).run()} /></label>
        )}
        {B("▦", () => chain().insertTable({ rows: 1, cols: 3, withHeaderRow: false }).run(), "Tablo ekle (1×3)")}
        {B("{sayfa}", () => chain().insertContent("{sayfa}").run(), "Sayfa numarası")}
        {B("{toplam}", () => chain().insertContent("{toplam}").run(), "Toplam sayfa")}
        <label title="Yazı boyutu (pt)">pt <input type="number" min={6} max={40} style={{ width: 48 }} value={fs} onChange={(e) => setFs(parseFloat(e.target.value) || 10)} /></label>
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
