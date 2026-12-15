import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Ctx } from "./ctx";
import type { ApiKeyEntry, CondRule, DbTable, PageSettings, Region, SmartVariable } from "../types";
import { Field, Modal, NumberIn, Seg, ColorGrid, Dropdown } from "./ui";
import { PAGE_SIZES, pageDims, uid } from "../lib/units";
import { loadImageFile } from "../lib/imageUtil";
import { activeCell, setAllCells } from "../editor/tables";
import { deleteVersion, DocVersion, listVersions, saveVersion } from "../lib/versions";
import { LIST_STYLES } from "../editor/basic";
import { captureStyle, selectedText } from "../editor/commands";
import { countWords } from "../state";
import { EditorContent, useEditor } from "@tiptap/react";
import { buildExtensions } from "../editor/extensions";
import { legacyToBlocks } from "../editor/regionHtml";
import { cmToPx } from "../lib/units";
import StatsDlg from "./StatsDlg";
import TableProps from "./TableDlg";
import { headerToKey, readTableFile } from "../lib/tableImport";

export interface DlgProps {
  x: Ctx;
  name: string;
  props: any;
  close: () => void;
  vars: SmartVariable[];
  setVars: (v: SmartVariable[]) => void;
  db?: DbTable | null;
  setDb?: (d: DbTable | null) => void;
  keys?: ApiKeyEntry[];
  setKeys?: (k: ApiKeyEntry[]) => void;
}

const Foot = ({ close, ok, okLabel = "Tamam" }: { close: () => void; ok?: () => void; okLabel?: string }) => (
  <>
    <button className="aw-secondary" onClick={close}>İptal</button>
    {ok && <button className="aw-primary" onClick={ok}>{okLabel}</button>}
  </>
);

// ---------------- Sayfa yapısı ----------------
function PageSetup({ x, close }: DlgProps) {
  const p0 = x.tab!.page;
  const [p, setP] = useState<PageSettings>(JSON.parse(JSON.stringify(p0)));
  const m = (k: keyof PageSettings["margins"], v: number) => setP({ ...p, margins: { ...p.margins, [k]: v } });
  return (
    <Modal title="Sayfa yapısı" onClose={close} footer={<Foot close={close} ok={() => { x.updatePage(p); close(); }} />}>
      <div className="aw-row">
        <Field label="Kağıt"><select className="aw-in" value={p.size} onChange={(e) => setP({ ...p, size: e.target.value as any })}>{Object.entries(PAGE_SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        <Field label="Yönlendirme"><Seg value={p.orientation} options={[{ v: "portrait", l: "Dikey" }, { v: "landscape", l: "Yatay" }]} onChange={(v) => setP({ ...p, orientation: v })} /></Field>
      </div>
      <div className="aw-h">Kenar boşlukları (cm)</div>
      <div className="aw-row">
        {(["top", "bottom", "left", "right"] as const).map((k) => <Field key={k} label={{ top: "Üst", bottom: "Alt", left: "Sol", right: "Sağ" }[k]}><NumberIn value={p.margins[k]} step={0.1} min={0.3} onChange={(v) => m(k, v)} /></Field>)}
      </div>
      <div className="aw-row">
        <Field label="Üst bilgi mesafesi (cm)"><NumberIn value={p.headerDistance} step={0.1} min={0} onChange={(v) => setP({ ...p, headerDistance: v })} /></Field>
        <Field label="Alt bilgi mesafesi (cm)"><NumberIn value={p.footerDistance} step={0.1} min={0} onChange={(v) => setP({ ...p, footerDistance: v })} /></Field>
        <Field label="Sayfa rengi"><input type="color" value={p.pageColor} onChange={(e) => setP({ ...p, pageColor: e.target.value })} /></Field>
      </div>
      <Field label="İlk sayfa farklı (antet)" inline><input type="checkbox" checked={p.differentFirstPage} onChange={(e) => setP({ ...p, differentFirstPage: e.target.checked })} /></Field>
      <div className="aw-note">Sayfa boyutu: {pageDims(p).w} × {pageDims(p).h} cm. Üst bilgi/antet büyüdükçe üst boşluk otomatik genişler.</div>
    </Modal>
  );
}


// ---------------- Üst bilgi / alt bilgi: Word gibi tam düzenleme ----------------
function RegionEdit({ x, props, close }: DlgProps) {
  const kind: "header" | "footer" | "first" = props.kind;
  const page = x.tab!.page;
  const key = kind === "header" ? "header" : kind === "footer" ? "footer" : "firstHeader";
  const region: Region = page[key];
  const [diff, setDiff] = useState(page.differentFirstPage);
  const [fs, setFs] = useState(region.fontSize || 10);
  const fileRef = useRef<HTMLInputElement>(null);
  const exts = useMemo(() => buildExtensions().filter((e: any) => e.name !== "pagination"), []);
  const ed = useEditor({
    extensions: exts,
    content: { type: "doc", content: region.blocks && region.blocks.length ? region.blocks : legacyToBlocks(region) } as any,
    autofocus: "end",
  });
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ed) return;
    const f = () => setTick((n) => n + 1);
    ed.on("selectionUpdate", f);
    ed.on("transaction", f);
    return () => { ed.off("selectionUpdate", f); ed.off("transaction", f); };
  }, [ed]);
  const curAttr = (k: string) => Number((ed?.getAttributes("heading")[k] ?? ed?.getAttributes("paragraph")[k]) || 0);
  const widthPx = Math.round(cmToPx(pageDims(page).w - page.margins.left - page.margins.right));
  const save = () => {
    if (!ed) return;
    const blocks = ed.getJSON().content || [];
    const empty = blocks.every((b: any) => b.type === "paragraph" && !(b.content || []).length);
    x.updatePage({ [key]: { ...region, blocks: empty ? undefined : blocks, fontSize: fs, left: "", center: "", right: "", title: "", subtitle: "", image: undefined }, differentFirstPage: diff } as any);
    close();
  };
  const B = (label: string, run: () => void, title?: string) => <button className="aw-secondary" title={title || label} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>;
  const label = kind === "first" ? "Antet (ilk sayfa üst bilgisi)" : kind === "header" ? "Üst bilgi" : "Alt bilgi";
  const upImg = async (f?: File | null) => {
    if (!f || !ed) return;
    const img = await loadImageFile(f, 1400);
    ed.chain().focus().setImage({ src: img.src, width: Math.min(img.width, 140) }).run();
  };
  return (
    <Modal title={label + " — çift tıklayıp düzenleyin"} size="wide" onClose={close} footer={<Foot close={close} ok={save} />}>
      {kind !== "footer" && (
        <div className="aw-row">
          <button className="aw-secondary" onClick={() => { if (ed) { const blocks = ed.getJSON().content || []; x.updatePage({ [key]: { ...region, blocks, fontSize: fs }, differentFirstPage: diff } as any); } x.dlg("regionEdit", { kind: kind === "first" ? "header" : "first" }); }}>
            {kind === "first" ? "→ Diğer sayfaların üst bilgisi" : "→ Antet (ilk sayfa)"}
          </button>
          <Field label="İlk sayfada farklı antet" inline><input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} /></Field>
        </div>
      )}
      {ed && (
        <div className="aw-row" style={{ flexWrap: "wrap" }}>
          {B("K", () => ed.chain().focus().toggleBold().run(), "Kalın")}
          {B("İ", () => ed.chain().focus().toggleItalic().run(), "İtalik")}
          {B("A̲", () => ed.chain().focus().toggleUnderline().run(), "Altı çizili")}
          {B("⯇", () => ed.chain().focus().setTextAlign("left").run(), "Sola")}
          {B("≡", () => ed.chain().focus().setTextAlign("center").run(), "Ortala")}
          {B("⯈", () => ed.chain().focus().setTextAlign("right").run(), "Sağa")}
          {B("☰", () => ed.chain().focus().setTextAlign("justify").run(), "İki yana")}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { upImg(e.target.files?.[0]); e.target.value = ""; }} />
          {B("🖼 Resim", () => fileRef.current?.click())}
          {B("▦ Tablo 1×3", () => ed.chain().focus().insertTable({ rows: 1, cols: 3, withHeaderRow: false }).run())}
          {B("▦ Tablo 2×2", () => ed.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run())}
          {B("{sayfa}", () => ed.chain().focus().insertContent("{sayfa}").run(), "Sayfa numarası")}
          {B("{toplam}", () => ed.chain().focus().insertContent("{toplam}").run(), "Toplam sayfa")}
          {B("{tarih}", () => ed.chain().focus().insertContent("{tarih}").run(), "Tarih")}
          <Field label="Yazı (pt)" inline><NumberIn value={fs} min={6} max={40} onChange={setFs} /></Field>
        </div>
      )}
      {ed && (
        <div className="aw-row" style={{ flexWrap: "wrap" }}>
          <Field label="Satır girintisi (cm)" inline><NumberIn value={curAttr("indent")} min={0} max={20} step={0.25} onChange={(v) => (ed.commands as any).setIndent(v)} /></Field>
          <Field label="İlk satır (cm)" inline><NumberIn value={curAttr("firstLine")} min={-5} max={20} step={0.25} onChange={(v) => (ed.commands as any).setFirstLine(v)} /></Field>
          {B("⇥ +0,5", () => (ed.commands as any).changeIndent(0.5), "Seçili satır(lar)ı 0,5 cm içeri al")}
          {B("⇤ −0,5", () => (ed.commands as any).changeIndent(-0.5), "0,5 cm geri al")}
          {ed.isActive("image") && (
            <Field label="Resim genişliği (px)" inline><NumberIn value={Number(ed.getAttributes("image").width) || 100} min={16} max={1200} onChange={(v) => ed.chain().focus().updateAttributes("image", { width: v, height: null }).run()} /></Field>
          )}
        </div>
      )}
      <div className="aw-note">Her satır ayrı paragraftır: imleci satıra koyup hizayı (sola/ortala/sağa) ve girintiyi ayrı ayrı belirleyin; birden çok satırı seçip toplu da ayarlayabilirsiniz. Resme tıklayınca köşelerden boyutlanır, kenarlardan kırpılır.</div>
      <div className="aw-note">Sayfa numarası için {"{sayfa}"} / {"{toplam}"} ekleyin; docx'te gerçek alan olur. Tabloda sütun çizgisini sürükleyerek genişlik, hücrelere sağ tıklayarak kenarlık ayarlanır (ana belgedeki tablo araçları geçerlidir).</div>
      <div style={{ overflow: "auto", maxHeight: "55vh", background: "#fff", border: "1px solid var(--border,#ccc)", padding: 8 }}>
        <div className="aw-region-edit" style={{ width: widthPx, fontSize: fs + "pt", margin: "0 auto" }}>
          {ed && <EditorContent editor={ed} />}
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Üst bilgi / alt bilgi / antet ----------------
function RegionDlg({ x, props, close }: DlgProps) {
  const kind: "header" | "footer" | "first" = props.kind;
  const page = x.tab!.page;
  const key = kind === "header" ? "header" : kind === "footer" ? "footer" : "firstHeader";
  const [r, setR] = useState<Region>({ ...page[key] });
  const [diff, setDiff] = useState(page.differentFirstPage);
  const fileRef = useRef<HTMLInputElement>(null);
  const up = async (f?: File | null) => {
    if (!f) return;
    const img = await loadImageFile(f, 1400);
    setR({ ...r, image: img.src });
  };
  const save = () => {
    x.updatePage({ [key]: r, differentFirstPage: diff } as any);
    close();
  };
  const label = kind === "first" ? "Antet (ilk sayfa üst bilgisi)" : kind === "header" ? "Üst bilgi" : "Alt bilgi";
  return (
    <Modal title={label} onClose={close} footer={<Foot close={close} ok={save} />}>
      {kind !== "footer" && (
        <div className="aw-row">
          <button className="aw-secondary" onClick={() => { x.updatePage({ [key]: r } as any); x.dlg("region", { kind: kind === "first" ? "header" : "first" }); }}>
            {kind === "first" ? "→ Diğer sayfaların üst bilgisini düzenle" : "→ Antet (ilk sayfa) düzenle"}
          </button>
          <Field label="İlk sayfada farklı antet kullan" inline><input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} /></Field>
        </div>
      )}
      <div className="aw-h">Logo / resim</div>
      <div className="aw-row">
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => up(e.target.files?.[0])} />
        <button className="aw-secondary" onClick={() => fileRef.current?.click()}>Resim seç…</button>
        {r.image && <button className="aw-secondary" onClick={() => setR({ ...r, image: undefined })}>Resmi kaldır</button>}
        {r.image && <img src={r.image} alt="" style={{ maxHeight: 50, maxWidth: 160 }} />}
      </div>
      {r.image && (
        <div className="aw-row">
          <Field label={`Genişlik: ${r.imageWidth}px`}><input type="range" min={20} max={700} value={r.imageWidth} onChange={(e) => setR({ ...r, imageWidth: +e.target.value })} /></Field>
          <Field label="Konum"><Seg value={r.imageAlign} options={[{ v: "left", l: "Sol" }, { v: "center", l: "Orta" }, { v: "right", l: "Sağ" }]} onChange={(v) => setR({ ...r, imageAlign: v })} /></Field>
        </div>
      )}
      <div className="aw-h">Başlık</div>
      <input className="aw-in" placeholder="Başlık (ör. kurum adı)" value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} />
      <input className="aw-in" placeholder="Alt başlık (adres, telefon…)" value={r.subtitle} onChange={(e) => setR({ ...r, subtitle: e.target.value })} />
      <Field label="Başlık hizası"><Seg value={r.titleAlign} options={[{ v: "left", l: "Sol" }, { v: "center", l: "Orta" }, { v: "right", l: "Sağ" }]} onChange={(v) => setR({ ...r, titleAlign: v })} /></Field>
      <div className="aw-h">Sol / orta / sağ metin</div>
      <div className="aw-row">
        {(["left", "center", "right"] as const).map((c) => <textarea key={c} className="aw-ta" style={{ flex: 1, minWidth: 120, minHeight: 56 }} placeholder={{ left: "Sol", center: "Orta", right: "Sağ" }[c]} value={r[c]} onChange={(e) => setR({ ...r, [c]: e.target.value })} />)}
      </div>
      <div className="aw-row">
        <Field label="Yazı boyutu (pt)"><NumberIn value={r.fontSize} min={6} max={40} onChange={(v) => setR({ ...r, fontSize: v })} /></Field>
        <Field label="Renk"><input type="color" value={r.color || "#222222"} onChange={(e) => setR({ ...r, color: e.target.value })} /></Field>
      </div>
      <div className="aw-note">Kullanılabilir yer tutucular: {"{sayfa}"} {"{toplam}"} {"{tarih}"} {"{baslik}"}. Kaydedince tüm sayfalarda görünür; sayfadaki alana tıklayarak da düzenleyebilirsiniz.</div>
    </Modal>
  );
}

// ---------------- Sayfa numaralandırma ----------------
function Numbering({ x, close }: DlgProps) {
  const [n, setN] = useState({ ...x.tab!.page.numbering });
  return (
    <Modal title="Sayfa numaralandırma" onClose={close} footer={<Foot close={close} ok={() => { x.updatePage({ numbering: n }); close(); }} />}>
      <Field label="Sayfa numarası göster" inline><input type="checkbox" checked={n.show} onChange={(e) => setN({ ...n, show: e.target.checked })} /></Field>
      <div className="aw-row">
        <Field label="Konum"><select className="aw-in" value={n.position} onChange={(e) => setN({ ...n, position: e.target.value as any })}>
          <option value="footer-center">Alt — orta</option><option value="footer-right">Alt — sağ</option><option value="footer-left">Alt — sol</option>
          <option value="header-center">Üst — orta</option><option value="header-right">Üst — sağ</option><option value="header-left">Üst — sol</option></select></Field>
        <Field label="Biçim"><select className="aw-in" value={n.format} onChange={(e) => setN({ ...n, format: e.target.value as any })}>
          {["1", "Sayfa 1", "1 / N", "- 1 -", "Sayfa 1 / N"].map((f) => <option key={f}>{f}</option>)}</select></Field>
      </div>
      <Field label="İlk sayfada numara gösterme" inline><input type="checkbox" checked={n.excludeFirst} onChange={(e) => setN({ ...n, excludeFirst: e.target.checked })} /></Field>
      <Field label="Numara gösterilmeyecek sayfalar (ör. 2-3, 7)"><input className="aw-in" value={n.excludeRanges} onChange={(e) => setN({ ...n, excludeRanges: e.target.value })} /></Field>
      <Field label="Numaralandırma şu sayfadan başlasın (o sayfa 1 olur)"><NumberIn value={n.startFromPage} min={1} onChange={(v) => setN({ ...n, startFromPage: Math.max(1, Math.round(v)) })} /></Field>
    </Modal>
  );
}

// ---------------- Paragraf ----------------
function ParagraphDlg({ x, close }: DlgProps) {
  const e = x.ed;
  const a = e.isActive("heading") ? e.getAttributes("heading") : e.getAttributes("paragraph");
  const [lh, setLh] = useState(parseFloat(a.lineHeight) || 1.15);
  const [ind, setInd] = useState(Number(a.indent) || 0);
  const [fl, setFl] = useState(Number(a.firstLine) || 0);
  const [sa, setSa] = useState(a.spaceAfter ?? 0);
  return (
    <Modal title="Paragraf" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { e.chain().focus().setLineHeight(String(lh)).setIndent(ind).setFirstLine(fl).setSpaceAfter(sa).run(); close(); }} />}>
      <div className="aw-row">
        <Field label="Satır aralığı"><NumberIn value={lh} step={0.05} min={0.8} onChange={setLh} /></Field>
        <Field label="Sol girinti (cm)"><NumberIn value={ind} step={0.25} min={0} onChange={setInd} /></Field>
        <Field label="İlk satır girintisi (cm)"><NumberIn value={fl} step={0.25} onChange={setFl} /></Field>
        <Field label="Paragraf sonrası (pt)"><NumberIn value={sa} min={0} onChange={setSa} /></Field>
      </div>
    </Modal>
  );
}

function ListProps({ x, close }: DlgProps) {
  const e = x.ed;
  const ordered = e.isActive("orderedList");
  const attrs = e.getAttributes(ordered ? "orderedList" : "bulletList");
  const kind = ordered ? "ordered" : "bullet";
  const [style, setStyle] = useState<string>(attrs.listStyle || (ordered ? "decimal" : "disc"));
  const [start, setStart] = useState<number>(Number(attrs.start) || 1);
  const opts = LIST_STYLES.filter((l) => l.kind === kind);
  return (
    <Modal title="Liste ayarları" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { e.chain().focus().setListStyle(style, kind).run(); if (ordered) e.commands.setListStart(start); close(); }} />}>
      <Field label="Numara / işaret biçimi">
        <select className="aw-in" value={style} onChange={(ev) => setStyle(ev.target.value)}>{opts.map((l) => <option key={l.id} value={l.id}>{l.sample} {l.label}</option>)}</select>
      </Field>
      {ordered && <Field label="Şu değerden başlasın"><NumberIn value={start} min={0} onChange={setStart} /></Field>}
      {ordered && (
        <div className="aw-row">
          <button className="aw-secondary" onClick={() => { e.commands.restartNumbering(); close(); }}>1'den yeniden başlat</button>
          <button className="aw-secondary" onClick={() => { e.commands.continueNumbering(1); close(); }}>Önceki listeden devam et</button>
        </div>
      )}
      <div className="aw-note">Liste numarasına (veya işaretine) tıklayarak bu pencereyi açabilirsiniz. Word'den gelen listeler de buradan düzenlenir.</div>
    </Modal>
  );
}
function VersionsDlg({ x, close }: DlgProps) {
  const [list, setList] = useState<DocVersion[]>([]);
  const [label, setLabel] = useState("");
  const title = x.tab!.title;
  const reload = () => listVersions(title).then(setList);
  useEffect(() => { reload(); /* eslint-disable-next-line */ }, []);
  const doc = () => x.ed.getJSON();
  return (
    <Modal title="Sürümler" size="wide" onClose={close} footer={<Foot close={close} />}>
      <div className="aw-note">Her kaydetmede otomatik sürüm alınır (son 30). Önemli aşamaları adlandırarak saklayın; bir sürümü açınca yeni sekmede açılır, mevcut belgeniz değişmez.</div>
      <div className="aw-row">
        <input className="aw-in" placeholder="Sürüm adı (ör. Teslim öncesi)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="aw-primary" onClick={async () => { await saveVersion(x.tab!, doc(), label.trim() || "Elle kaydedilen", false); setLabel(""); reload(); x.toast("Sürüm kaydedildi"); }}>Sürüm kaydet</button>
      </div>
      <div className="aw-list">
        {list.map((v) => (
          <div key={v.id}><b style={{ minWidth: 150 }}>{new Date(v.at).toLocaleString("tr-TR")}</b><span style={{ flex: 1 }}>{v.label}{v.auto ? " (otomatik)" : ""}</span>
            <button className="aw-secondary" onClick={() => { window.dispatchEvent(new CustomEvent("aw-open-version", { detail: { title: title.replace(/(\.[^.]+)?$/, "") + " (sürüm " + new Date(v.at).toLocaleDateString("tr-TR") + ").docx", doc: v.doc, page: v.page, baseFont: v.baseFont, baseSize: v.baseSize } })); close(); }}>Aç</button>
            <button className="aw-secondary" onClick={async () => { await deleteVersion(title, v.id); reload(); }}>Sil</button></div>
        ))}
        {!list.length && <div className="aw-note">Bu belge için kayıtlı sürüm yok.</div>}
      </div>
    </Modal>
  );
}
function TocProps({ x, close }: DlgProps) {
  let cur: any = null;
  x.ed.state.doc.descendants((n: any) => { if (!cur && n.type.name === "toc") cur = n.attrs; });
  const [a, setA] = useState<any>({ ...(cur || {}) });
  const set = (k: string, v: any) => setA((o: any) => ({ ...o, [k]: v }));
  const lv = new Set(String(a.boldLevels || "").split(",").map((q) => q.trim()).filter(Boolean));
  const toggleLv = (l: string) => { const n = new Set(lv); n.has(l) ? n.delete(l) : n.add(l); set("boldLevels", [...n].sort().join(",")); };
  if (!cur) return <Modal title="İçindekiler" size="narrow" onClose={close} footer={<Foot close={close} />}><div className="aw-note">Belgede içindekiler yok. Ekle → İçindekiler ile ekleyin.</div></Modal>;
  return (
    <Modal title="İçindekiler biçimi" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { x.ed.commands.updateToc(a); close(); }} okLabel="Uygula" />}>
      <Field label="Başlık metni"><input className="aw-in" value={a.title || ""} onChange={(e) => set("title", e.target.value)} /></Field>
      <Field label="Başlık hizası"><select className="aw-in" value={a.titleAlign || "center"} onChange={(e) => set("titleAlign", e.target.value)}><option value="left">Sol</option><option value="center">Orta</option><option value="right">Sağ</option></select></Field>
      <Field label="Yazı tipi"><select className="aw-in" value={a.fontFamily || ""} onChange={(e) => set("fontFamily", e.target.value || null)}><option value="">Belge yazı tipi</option>{x.cfg.fonts.map((f: string) => <option key={f}>{f}</option>)}</select></Field>
      <Field label="Yazı boyutu (pt)"><NumberIn value={Number(a.fontSize) || 0} min={0} onChange={(v) => set("fontSize", v || null)} /></Field>
      <Field label="Satır aralığı (0 = varsayılan)"><NumberIn value={Number(a.lineHeight) || 0} min={0} step={0.05} onChange={(v) => set("lineHeight", v || null)} /></Field>
      <Field label="Satırlar arası ek boşluk (pt)"><NumberIn value={Number(a.rowGap) || 0} min={0} onChange={(v) => set("rowGap", v)} /></Field>
      <Field label="Düzey girintisi (em)"><NumberIn value={Number(a.levelIndent) || 0} min={0} step={0.1} onChange={(v) => set("levelIndent", v)} /></Field>
      <Field label="Yazı rengi"><input type="color" value={a.color || "#000000"} onChange={(e) => set("color", e.target.value)} /> <button className="aw-secondary" onClick={() => set("color", null)}>Otomatik</button></Field>
      <Field label="Gösterilecek düzey"><select className="aw-in" value={a.maxLevel || 3} onChange={(e) => set("maxLevel", Number(e.target.value))}><option value={1}>Yalnız Başlık 1</option><option value={2}>Başlık 1–2</option><option value={3}>Başlık 1–3</option></select></Field>
      <Field label="Kalın düzeyler">{["1", "2", "3"].map((l) => <label key={l} style={{ marginRight: 10 }}><input type="checkbox" checked={lv.has(l)} onChange={() => toggleLv(l)} /> Düzey {l}</label>)}</Field>
      <Field label="Sayfa numarası" inline><input type="checkbox" checked={a.showPage !== false} onChange={(e) => set("showPage", e.target.checked)} /></Field>
      <Field label="Noktalı/çizgili dolgu"><select className="aw-in" value={a.leader || "dots"} onChange={(e) => set("leader", e.target.value)}><option value="dots">Noktalı</option><option value="line">Düz çizgi</option><option value="none">Yok</option></select></Field>
    </Modal>
  );
}

function ListStart({ x, close }: DlgProps) {
  const [n, setN] = useState(1);
  return <Modal title="Liste başlangıç değeri" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { x.ed.chain().focus().setListStart(n).run(); close(); }} />}><Field label="Numara şu değerden başlasın"><NumberIn value={n} min={0} onChange={setN} /></Field></Modal>;
}

// ---------------- Stiller ----------------
function SaveStyle({ x, close }: DlgProps) {
  const [name, setName] = useState("");
  return (
    <Modal title="Seçimden stil oluştur" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { if (!name.trim()) return; x.setUserStyles([...x.userStyles, captureStyle(x.ed, name.trim())]); x.toast("Stil kaydedildi: " + name); close(); }} okLabel="Kaydet" />}>
      <div className="aw-note">İmlecin/seçimin yazı tipi, boyut, renk, kalınlık, hizalama, satır aralığı ve liste biçimi yeni bir stil olarak kaydedilir.</div>
      <input className="aw-in" autoFocus placeholder="Stil adı" value={name} onChange={(e) => setName(e.target.value)} />
    </Modal>
  );
}
function ManageStyles({ x, close }: DlgProps) {
  return (
    <Modal title="Özel stiller" size="narrow" onClose={close} footer={<Foot close={close} />}>
      <div className="aw-list">{x.userStyles.map((s) => <div key={s.id}><span style={{ flex: 1 }}>{s.name}</span><button className="aw-secondary" onClick={() => x.setUserStyles(x.userStyles.filter((y) => y.id !== s.id))}>Sil</button></div>)}</div>
    </Modal>
  );
}

// ---------------- Bağlantı ----------------
function LinkDlg({ x, close }: DlgProps) {
  const [u, setU] = useState(x.ed.getAttributes("link").href || "https://");
  return (
    <Modal title="Bağlantı" size="narrow" onClose={close} footer={<><button className="aw-secondary" onClick={() => { x.ed.chain().focus().unsetLink().run(); close(); }}>Kaldır</button><Foot close={close} ok={() => { x.ed.chain().focus().extendMarkRange("link").setLink({ href: u }).run(); close(); }} /></>}>
      <input className="aw-in" autoFocus value={u} onChange={(e) => setU(e.target.value)} />
    </Modal>
  );
}

// ---------------- Değişkenler ----------------
function DbDlg({ x, close }: DlgProps) {
  const db = x.db;
  const [d, setD] = useState<DbTable | null>(db ? { ...db, rows: db.rows.map((r) => [...r]) } : null);
  const [q, setQ] = useState("");
  const [changed, setChanged] = useState(false);
  if (!d) return <Modal title="Veritabanı" size="narrow" onClose={close} footer={<Foot close={close} />}><div className="aw-note">Henüz veritabanı yüklenmedi. Şeritte Veritabanı → Yükle…</div></Modal>;
  const upd = (nd: DbTable) => { setD(nd); setChanged(true); };
  const setCell = (r: number, c: number, v: string) => upd({ ...d, rows: d.rows.map((row, i) => (i === r ? row.map((cc, j) => (j === c ? v : cc)) : row)) });
  const addRow = () => upd({ ...d, rows: [...d.rows, d.rows[0].map(() => "")], rec: d.rows.length - 1 });
  const delRow = (r: number) => { if (d.rows.length <= 2) return; const rows = d.rows.filter((_, i) => i !== r); upd({ ...d, rows, rec: Math.min(d.rec, rows.length - 2) }); };
  const addCol = () => { const nm = window.prompt("Yeni sütun (değişken) adı:"); if (nm && nm.trim()) upd({ ...d, rows: d.rows.map((r, i) => [...r, i === 0 ? nm.trim() : ""]) }); };
  const delCol = (c: number) => { if (d.rows[0].length <= 1) return; if (window.confirm(`“${d.rows[0][c]}” sütunu silinsin mi?`)) upd({ ...d, rows: d.rows.map((r) => r.filter((_, j) => j !== c)) }); };
  const rows = d.rows.slice(1).map((r, i) => ({ r, i })).filter(({ r }) => !q.trim() || r.join(" ").toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr")));
  const shown = rows.slice(0, 300);
  return (
    <Modal title={`Veritabanı: ${d.name}`} size="wide" onClose={close} footer={<Foot close={close} ok={() => { x.applyDb(d, { dirty: changed || d.dirty }); close(); }} okLabel="Uygula" />}>
      <div className="aw-note">{d.rows.length - 1} kayıt × {d.rows[0].length} sütun · Başlık satırındaki adlar <b>@@ad</b> değişkenleridir (boşluk → _). Satırın başındaki ◉ ile aktif kaydı seçin; hücreleri doğrudan düzenleyebilirsiniz. “Uygula” değişkenleri günceller; kalıcı dosya için Şerit → 💾 JSON.</div>
      <div className="aw-row" style={{ flexWrap: "wrap" }}>
        <input className="aw-in" placeholder="Kayıt ara…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 180 }} />
        <button className="aw-secondary" onClick={addRow}>＋ Kayıt</button>
        <button className="aw-secondary" onClick={addCol}>＋ Sütun</button>
        <label><input type="radio" checked={d.scope === "doc"} onChange={() => upd({ ...d, scope: "doc" })} /> Bu belge</label>
        <label><input type="radio" checked={d.scope === "global"} onChange={() => upd({ ...d, scope: "global" })} /> Genel</label>
        <span className="aw-note">{rows.length > shown.length ? `İlk ${shown.length} kayıt gösteriliyor (arayın)` : ""}</span>
      </div>
      <div className="aw-dbgrid">
        <table>
          <thead><tr><th></th>{d.rows[0].map((h, c) => <th key={c}><input value={h} onChange={(e) => setCell(0, c, e.target.value)} /><button title="Sütunu sil" onClick={() => delCol(c)}>✕</button></th>)}<th></th></tr></thead>
          <tbody>
            {shown.map(({ r, i }) => (
              <tr key={i} className={i === d.rec ? "sel" : ""}>
                <td><button title="Bu kaydı seç" onClick={() => setD({ ...d, rec: i })}>{i === d.rec ? "◉" : "○"}</button> <small>{i + 1}</small></td>
                {r.map((v, c) => <td key={c}><input value={v} onChange={(e) => setCell(i + 1, c, e.target.value)} onFocus={() => d.rec !== i && setD({ ...d, rec: i })} /></td>)}
                <td><button title="Kaydı sil" onClick={() => delRow(i + 1)}>🗑</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function VarsDlg({ x, props, close, vars, setVars, db, setDb }: DlgProps) {
  const e = x.ed;
  const sel = props?.fromSelection ? selectedText(e) : "";
  const [key, setKey] = useState("");
  const [text, setText] = useState(sel);
  const [list, setList] = useState<SmartVariable[]>(vars);
  const [useJson, setUseJson] = useState(!!sel);
  const [dbL, setDbL] = useState<DbTable | null>(db || null);
  const [dbQ, setDbQ] = useState("");
  const [syncDoc, setSyncDoc] = useState(true);
  // varsayılan: yalnız bu belge (yerel); kullanıcı isterse genel seçer
  const [scope, setScope] = useState<"global" | "doc">("doc");
  const fileRef = useRef<HTMLInputElement>(null);
  const recVars = (d: DbTable): SmartVariable[] => {
    const head = d.rows[0], row = d.rows[d.rec + 1] || [];
    const fresh: SmartVariable[] = [];
    head.forEach((h, i) => { if (h && h.trim()) fresh.push({ key: headerToKey(h), text: (row[i] ?? "").trim(), source: "db:" + d.name, scope: d.scope }); });
    return fresh;
  };
  /** Seçili kaydın değerlerini değişkenlere uygular (önceki veritabanı değişkenlerinin yerine). */
  const useRec = (d: DbTable) => {
    const fresh = recVars(d);
    const keys = new Set(fresh.map((v) => v.key));
    setList((cur) => [...cur.filter((v) => !(keys.has(v.key) || (v.source || "").startsWith("db:"))), ...fresh]);
    setDbL(d);
  };
  const loadTbl = async (f: File) => {
    try {
      const rows = await readTableFile(f);
      if (rows.length < 2) { x.toast("Tabloda başlık + en az bir veri satırı olmalı"); return; }
      useRec({ name: f.name, rows, rec: 0, scope });
    } catch { x.toast("Dosya okunamadı"); }
  };
  const add = () => {
    let k = key.trim();
    if (!k || !text.trim()) return;
    if (!/^[@/]/.test(k)) k = "@@" + k;
    let json: any;
    if (useJson && sel) {
      try {
        const frag = e.state.selection.content().content;
        if (frag.childCount === 1 && frag.firstChild.isTextblock) json = frag.firstChild.content.toJSON();
      } catch { /* düz metin */ }
    }
    setList([...list.filter((v) => v.key !== k), { key: k, text, json, scope }]);
    setKey(""); setText("");
  };
  return (
    <Modal title="Kişisel değişkenler" size="wide" onClose={close} footer={<Foot close={close} ok={() => {
      if (syncDoc && e) {
        // değeri değişen değişkenlerin eski metnini belgede yenisiyle değiştir
        const changes = list.map((v) => ({ o: vars.find((y) => y.key === v.key)?.text, n: v.text })).filter((c) => c.o && c.o.length >= 3 && c.o !== c.n && !c.o.includes("\n") && !c.n.includes("\n"));
        if (changes.length) {
          const tr = e.state.tr;
          const found: { from: number; to: number; n: string }[] = [];
          e.state.doc.descendants((nd: any, pos: number) => {
            if (!nd.isText) return;
            for (const c of changes) { let i = nd.text.indexOf(c.o!); while (i >= 0) { found.push({ from: pos + i, to: pos + i + c.o!.length, n: c.n }); i = nd.text.indexOf(c.o!, i + c.o!.length); } }
          });
          found.sort((a, b) => b.from - a.from).forEach((f) => tr.insertText(f.n, f.from, f.to));
          if (found.length) { e.view.dispatch(tr); x.toast(found.length + " yerde değer güncellendi"); }
        }
      }
      setVars(list); setDb?.(dbL); close();
    }} okLabel="Kaydet" />}>
      <div className="aw-note">Metin içinde <b>@@anahtar</b> yazıp boşluk, noktalama veya Enter/Tab'a basınca karşılığı yerleşir. <b>@@</b> yazınca öneri listesi açılır; tablo anahtar kelimeleri de burada görünür.</div>
      <div className="aw-note"><b>Veritabanı:</b> Excel/CSV yükleyin — ilk satır başlıklar (her biri bir <b>@@değişken</b> olur), sonraki her satır bir kayıttır (ör. her işyeri unvanı). Aşağıdan kaydı seçtiğinizde <b>@@</b> ile çağrılan tüm bilgiler o kayda göre gelir.</div>
      <div className="aw-row">
        <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv,.txt" style={{ display: "none" }} onChange={(ev) => { const f = ev.target.files?.[0]; if (f) loadTbl(f); ev.target.value = ""; }} />
        <button className="aw-secondary" onClick={() => fileRef.current?.click()}>Veritabanı yükle (xlsx/csv)…</button>
        {dbL && <><span className="aw-note">{dbL.name} · {dbL.rows.length - 1} kayıt · {dbL.scope === "doc" ? "bu belge" : "genel"}</span>
          <button className="aw-secondary" onClick={() => setDbL(null)}>Kaldır</button></>}
      </div>
      {dbL && (
        <div className="aw-row" style={{ flexWrap: "wrap" }}>
          <input className="aw-in" placeholder="Kayıt ara…" value={dbQ} onChange={(ev) => setDbQ(ev.target.value)} style={{ maxWidth: 160 }} />
          <select className="aw-in" style={{ flex: 1, minWidth: 220 }} value={dbL.rec} onChange={(ev) => useRec({ ...dbL, rec: Number(ev.target.value) })}>
            {dbL.rows.slice(1).map((r, i) => ({ r, i })).filter(({ r }) => !dbQ.trim() || r.join(" ").toLocaleLowerCase("tr").includes(dbQ.trim().toLocaleLowerCase("tr"))).map(({ r, i }) => <option key={i} value={i}>{i + 1}. {r.filter(Boolean).slice(0, 2).join(" — ").slice(0, 70)}</option>)}
          </select>
          <button className="aw-secondary" disabled={dbL.rec <= 0} onClick={() => useRec({ ...dbL, rec: dbL.rec - 1 })}>◀</button>
          <button className="aw-secondary" disabled={dbL.rec >= dbL.rows.length - 2} onClick={() => useRec({ ...dbL, rec: dbL.rec + 1 })}>▶</button>
          <label title="Veritabanının kapsamı"><input type="radio" checked={dbL.scope === "doc"} onChange={() => useRec({ ...dbL, scope: "doc" })} /> Bu belge</label>
          <label><input type="radio" checked={dbL.scope === "global"} onChange={() => useRec({ ...dbL, scope: "global" })} /> Genel</label>
        </div>
      )}
      <Field label="Kaydedince belgedeki eski değerleri yenisiyle değiştir" inline><input type="checkbox" checked={syncDoc} onChange={(ev) => setSyncDoc(ev.target.checked)} /></Field>
      <div className="aw-row">
        <button className="aw-secondary" style={{ color: "var(--danger)" }} disabled={!list.length && !vars.length} onClick={() => {
          if (window.confirm(`Tüm değişkenler (${Math.max(list.length, vars.length)} adet; genel ve bu belgeye özel) silinsin mi? Bu işlem geri alınamaz.`)) {
            setList([]); setVars([]); x.toast("Tüm değişkenler temizlendi");
          }
        }}>Tüm değişkenleri temizle…</button>
      </div>
      <div className="aw-row"><b>Kapsam:</b>
        <label><input type="radio" checked={scope === "global"} onChange={() => setScope("global")} /> Genel (tüm belgeler)</label>
        <label><input type="radio" checked={scope === "doc"} onChange={() => setScope("doc")} /> Yalnız bu belge</label></div>
      <div className="aw-row"><input className="aw-in" placeholder="Anahtar (ör. adres → @@adres)" value={key} onChange={(ev) => setKey(ev.target.value)} />{sel && <Field label="Biçimi koru" inline><input type="checkbox" checked={useJson} onChange={(ev) => setUseJson(ev.target.checked)} /></Field>}</div>
      <textarea className="aw-ta" placeholder="Yerleşecek metin (çok satırlı olabilir)" value={text} onChange={(ev) => setText(ev.target.value)} />
      <div><button className="aw-primary" onClick={add}>Ekle / güncelle</button></div>
      <div className="aw-list">
        {list.map((v) => (
          <div key={v.key}><b style={{ minWidth: 90 }}>{v.key}</b><span className="aw-note" style={{ minWidth: 70 }}>{v.scope === "doc" ? "Bu belge" : "Genel"}</span>
            <button className="aw-secondary" title="Kapsamı değiştir" onClick={() => setList(list.map((y) => (y.key === v.key ? { ...y, scope: y.scope === "doc" ? "global" : "doc" } : y)))}>⇄</button><span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.text}</span>
            {v.text.length >= 3 && e && <span className="aw-note" title="Belgede bu değerin geçtiği yer sayısı">{(e.getText().split(v.text).length - 1)} yerde</span>}
            <button className="aw-secondary" onClick={() => { setKey(v.key); setText(v.text); }}>Düzenle</button>
            <button className="aw-secondary" onClick={() => setList(list.filter((y) => y.key !== v.key))}>Sil</button></div>
        ))}
        {!list.length && <div className="aw-note">Henüz değişken yok.</div>}
      </div>
    </Modal>
  );
}

// ---------------- Tablo: atıf, formül, anahtar, kurallar, kenarlık, renk ----------------
function TableRefDlg({ x, close }: DlgProps) {
  const kws: { key: string; text: string }[] = x.ed.storage.tableLogic.keywords || [];
  return (
    <Modal title="Tablo verisine atıf" size="narrow" onClose={close} footer={<Foot close={close} />}>
      <div className="aw-note">Bir tablo hücresine "Anahtar kelime ata" ile ad verin; burada o hücrenin değerine canlı atıf ekleyebilirsiniz (hücre değişince metin de güncellenir). Ayrıca @@ yazarak da çağırabilirsiniz.</div>
      <div className="aw-list">{kws.map((k) => <div key={k.key}><b>{k.key}</b><span style={{ flex: 1 }}>{k.text}</span><button className="aw-secondary" onClick={() => { x.ed.chain().focus().insertContent({ type: "tableRef", attrs: { key: k.key, text: k.text } }).run(); close(); }}>Ekle</button></div>)}{!kws.length && <div className="aw-note">Tabloda anahtar kelime tanımlı hücre yok.</div>}</div>
    </Modal>
  );
}
function FormulaDlg({ x, close }: DlgProps) {
  const cell = activeCell(x.ed);
  const [f, setF] = useState<string>(cell?.node.attrs.formula || "=TOPLA(ÜST)");
  return (
    <Modal title="Formül" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { x.ed.chain().focus().setCellAttribute("formula", f.startsWith("=") ? f : "=" + f).run(); close(); }} />}>
      <input className="aw-in" autoFocus value={f} onChange={(e) => setF(e.target.value)} />
      <div className="aw-row">{["=TOPLA(ÜST)", "=TOPLA(SOL)", "=ORTALAMA(ÜST)", "=SAY(ÜST)", "=TOPLA(A1:A5)", "=A1*B1"].map((s) => <button key={s} className="aw-secondary" onClick={() => setF(s)}>{s}</button>)}</div>
      <div className="aw-note">Fonksiyonlar: TOPLA/SUM, ORTALAMA, SAY, MIN, MAX, ÇARPIM, YUVARLA, MUTLAK. ÜST, ALT, SOL, SAĞ yönleri ve A1:B3 aralıkları kullanılabilir. Formül kayıtlıdır: üstteki sayılar değişince sonuç otomatik güncellenir. Hücreye elle yazarsanız formül kalkar.</div>
    </Modal>
  );
}
function KeywordDlg({ x, close }: DlgProps) {
  const cell = activeCell(x.ed);
  const [k, setK] = useState<string>(cell?.node.attrs.keyword || "");
  return (
    <Modal title="Anahtar kelime ata" size="narrow" onClose={close} footer={<><button className="aw-secondary" onClick={() => { x.ed.chain().focus().setCellAttribute("keyword", null).run(); close(); }}>Kaldır</button><Foot close={close} ok={() => { x.ed.chain().focus().setCellAttribute("keyword", k.trim() || null).run(); close(); }} /></>}>
      <input className="aw-in" autoFocus placeholder="ör. toplam, ruhsat_alani" value={k} onChange={(e) => setK(e.target.value)} />
      <div className="aw-note">Bu hücrenin değeri @@{k || "anahtar"} ile metne eklenebilir ve hücre değişince güncellenir.</div>
    </Modal>
  );
}
function RulesDlg({ x, close }: DlgProps) {
  const [rules, setRules] = useState<CondRule[]>(x.tab!.rules);
  const upd = (id: string, p: Partial<CondRule>) => setRules(rules.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <Modal title="Koşullu kurallar (tüm tablolar)" size="wide" onClose={close} footer={<Foot close={close} ok={() => { x.updateTab({ rules }); close(); }} />}>
      <div className="aw-note">Sayısal hücre değeri koşulu sağlarsa renk/vurgu uygulanır (ör. &gt; 100 kırmızı).</div>
      {rules.map((r) => (
        <div className="aw-row" key={r.id}>
          <select className="aw-in" value={r.op} onChange={(e) => upd(r.id, { op: e.target.value as any })}>{["<", "<=", ">", ">=", "=", "!="].map((o) => <option key={o}>{o}</option>)}</select>
          <NumberIn value={r.value} step={0.01} onChange={(v) => upd(r.id, { value: v })} />
          <Field label="Yazı" inline><input type="color" value={r.color || "#c00000"} onChange={(e) => upd(r.id, { color: e.target.value })} /></Field>
          <Field label="Zemin" inline><input type="color" value={r.bg || "#fff2cc"} onChange={(e) => upd(r.id, { bg: e.target.value })} /></Field>
          <Field label="Kalın" inline><input type="checkbox" checked={!!r.bold} onChange={(e) => upd(r.id, { bold: e.target.checked })} /></Field>
          <button className="aw-secondary" onClick={() => setRules(rules.filter((y) => y.id !== r.id))}>Sil</button>
        </div>
      ))}
      <div><button className="aw-secondary" onClick={() => setRules([...rules, { id: uid("r"), op: ">", value: 0, color: "#c00000", bold: true }])}>+ Kural ekle</button></div>
    </Modal>
  );
}
function BorderDlg({ x, close }: DlgProps) {
  const [w, setW] = useState(1);
  const [c, setC] = useState("#555555");
  const apply = (all: boolean) => {
    const e = x.ed;
    if (all) setAllCells(e, { borderWidth: w, borderColor: c, borders: null });
    else e.chain().focus().setCellAttribute("borders", null).setCellAttribute("borderWidth", w).setCellAttribute("borderColor", c).run();
    close();
  };
  return (
    <Modal title="Kenarlık" size="narrow" onClose={close} footer={<><button className="aw-secondary" onClick={() => apply(false)}>Seçili hücrelere</button><button className="aw-primary" onClick={() => apply(true)}>Tüm tabloya</button></>}>
      <div className="aw-row"><Field label="Kalınlık (px, 0 = yok)"><NumberIn value={w} min={0} max={8} step={0.5} onChange={setW} /></Field><Field label="Renk"><input type="color" value={c} onChange={(e) => setC(e.target.value)} /></Field></div>
    </Modal>
  );
}

function CellColor({ x, close }: DlgProps) {
  return (
    <Modal title="Hücre rengi" size="narrow" onClose={close}>
      <ColorGrid allowNone noneLabel="Renk yok" onPick={(c) => { x.ed.chain().focus().setCellAttribute("background", c).run(); close(); }} />
    </Modal>
  );
}

// ---------------- Bul / değiştir ----------------
function FindDlg({ x, close }: DlgProps) {
  const e = x.ed;
  const [q, setQ] = useState(selectedText(e).slice(0, 80));
  const [r, setR] = useState("");
  const [cs, setCs] = useState(false);
  const [info, setInfo] = useState("");
  const matches = () => {
    const out: { from: number; to: number }[] = [];
    if (!q) return out;
    const needle = cs ? q : q.toLocaleLowerCase("tr");
    e.state.doc.descendants((n: any, pos: number) => {
      if (!n.isTextblock) return true;
      const text = n.textBetween(0, n.content.size, undefined, "￼");
      const hay = cs ? text : text.toLocaleLowerCase("tr");
      let i = 0;
      while ((i = hay.indexOf(needle, i)) >= 0) {
        out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length });
        i += Math.max(1, q.length);
      }
      return false;
    });
    return out;
  };
  const go = (dir: 1 | -1) => {
    const m = matches();
    if (!m.length) return setInfo("Bulunamadı");
    const cur = e.state.selection.from;
    let t = dir > 0 ? m.find((y) => y.from >= e.state.selection.to) ?? m[0] : [...m].reverse().find((y) => y.to <= cur) ?? m[m.length - 1];
    e.chain().focus().setTextSelection({ from: t.from, to: t.to }).scrollIntoView().run();
    setInfo(`${m.length} eşleşme`);
  };
  const rep = () => {
    const s = e.state.selection;
    const sel = e.state.doc.textBetween(s.from, s.to);
    if (sel && (cs ? sel === q : sel.toLocaleLowerCase("tr") === q.toLocaleLowerCase("tr"))) e.chain().focus().insertContentAt({ from: s.from, to: s.to }, r).run();
    go(1);
  };
  const repAll = () => {
    const m = matches().reverse();
    const tr = e.state.tr;
    m.forEach((y) => (r ? tr.insertText(r, y.from, y.to) : tr.delete(y.from, y.to)));
    e.view.dispatch(tr);
    setInfo(`${m.length} değiştirildi`);
  };
  return (
    <div className="aw-float" style={{ right: 16, top: 150, flexDirection: "column", padding: 10, gap: 6, width: 300, zIndex: 900 }}>
      <div className="aw-row" style={{ justifyContent: "space-between" }}><b>Bul ve değiştir</b><button className="aw-btn" onClick={close}>✕</button></div>
      <input className="aw-in" autoFocus placeholder="Aranan" value={q} onChange={(ev) => setQ(ev.target.value)} onKeyDown={(ev) => ev.key === "Enter" && go(1)} />
      <input className="aw-in" placeholder="Yeni metin" value={r} onChange={(ev) => setR(ev.target.value)} />
      <div className="aw-row"><button className="aw-secondary" onClick={() => go(-1)}>↑</button><button className="aw-secondary" onClick={() => go(1)}>↓ Sonraki</button><button className="aw-secondary" onClick={rep}>Değiştir</button><button className="aw-secondary" onClick={repAll}>Tümü</button></div>
      <Field label="Büyük/küçük harf duyarlı" inline><input type="checkbox" checked={cs} onChange={(ev) => setCs(ev.target.checked)} /></Field>
      <div className="aw-note">{info}</div>
    </div>
  );
}

// ---------------- Resim / şekil özellikleri ----------------
function ImageProps({ x, close }: DlgProps) {
  const e = x.ed;
  const n = e.state.selection.node;
  const [a, setA] = useState({ ...(n?.attrs || {}) });
  if (!n || n.type.name !== "image") return <Modal title="Resim" onClose={close}><div className="aw-note">Önce bir resim seçin.</div></Modal>;
  const ratio = (n.attrs.height || 1) / (n.attrs.width || 1);
  return (
    <Modal title="Resim özellikleri" size="narrow" onClose={close} footer={<Foot close={close} ok={() => { e.chain().focus().updateImage(a).run(); close(); }} />}>
      <div className="aw-row">
        <Field label="Genişlik (px)"><NumberIn value={a.width} min={16} onChange={(v) => setA({ ...a, width: v, height: Math.round(v * ratio) })} /></Field>
        <Field label="Döndür (°)"><NumberIn value={a.rotate || 0} onChange={(v) => setA({ ...a, rotate: v })} /></Field>
      </div>
      <Field label="Konum"><Seg value={a.align || "inline"} options={[{ v: "inline", l: "Satır içi" }, { v: "float-left", l: "Sol, metin sarar" }, { v: "float-right", l: "Sağ, metin sarar" }]} onChange={(v) => setA({ ...a, align: v })} /></Field>
      <div className="aw-note">Resmi köşesindeki mavi tutamaçtan sürükleyerek de boyutlandırabilirsiniz.</div>
    </Modal>
  );
}

// ---------------- Belge bilgisi ----------------
function Props({ x, close }: DlgProps) {
  const e = x.ed;
  const text = e.state.doc.textBetween(0, e.state.doc.content.size, " ", " ");
  const t = x.tab!;
  return (
    <Modal title="Belge özellikleri" size="narrow" onClose={close} footer={<Foot close={close} />}>
      <Field label="Dosya adı"><input className="aw-in" value={t.title} onChange={(ev) => x.updateTab({ title: ev.target.value })} /></Field>
      <div className="aw-row"><Field label="Varsayılan yazı tipi"><select className="aw-in" value={t.baseFont} onChange={(ev) => x.updateTab({ baseFont: ev.target.value })}>{x.cfg.fonts.map((f) => <option key={f}>{f}</option>)}</select></Field><Field label="Boyut (pt)"><NumberIn value={t.baseSize} min={6} max={40} step={0.5} onChange={(v) => x.updateTab({ baseSize: v })} /></Field></div>
      <div className="aw-note">Sözcük: {countWords(text)} · Karakter: {text.length} · Sayfa kağıdı: {t.page.size}<br />Oluşturma: {new Date(t.createdAt).toLocaleString("tr-TR")}</div>
    </Modal>
  );
}

export default function Dialogs(p: DlgProps) {
  const M: Record<string, React.FC<DlgProps>> = { pageSetup: PageSetup, region: RegionDlg, regionEdit: RegionEdit, numbering: Numbering, paragraph: ParagraphDlg, listStart: ListStart, tocProps: TocProps, dbEdit: DbDlg, dbStats: StatsDlg, tableProps: TableProps, versions: VersionsDlg, listProps: ListProps, saveStyle: SaveStyle, manageStyles: ManageStyles, link: LinkDlg, variables: VarsDlg, tableRef: TableRefDlg, formula: FormulaDlg, keyword: KeywordDlg, rules: RulesDlg, border: BorderDlg, cellColor: CellColor, find: FindDlg, imageProps: ImageProps, properties: Props };
  const C = M[p.name];
  if (!C || !p.x.ed && p.name !== "pageSetup") return null;
  return <C {...p} />;
}
