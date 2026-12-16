import { StyleGalleryBody } from "./StyleGallery";
import { toggleVarHighlight } from "../editor/variables";
import React, { useMemo, useState } from "react";
import type { Ctx } from "./ctx";
import { ColorGrid, Dropdown, Ic, MenuItem, Sep } from "./ui";
import { LIST_STYLES } from "../editor/basic";
import { SHAPE_LIST, defaultShape, shapeInnerSvg } from "../lib/shapes";
import ListGallery from "./ListGallery";
import CaseMenuBody from "./CaseMenu";
import { copiedFormat, pasteFormat } from "../editor/commands";
import { applyPreset, captureStyle, painter, startPainter, currentFont, currentSizePt, setFont, setSize, stepSize, withBlockRange, ch } from "../editor/commands";
import { currentTable, insertTableRC } from "../editor/tables";
import { SPECIAL_CHARS } from "../state";
import type { ThemeMode } from "../types";

const B = (p: { on?: boolean; t: string; onClick: () => void; children: React.ReactNode; dis?: boolean }) => (
  <button type="button" className={"aw-btn" + (p.on ? " on" : "")} title={p.t} disabled={p.dis} onMouseDown={(e) => e.preventDefault()} onClick={p.onClick}>
    {p.children}
  </button>
);

/** Veritabanı kayıt gezgini: ◀ [kayıt listesi] ▶ n/N. Hem şeritte hem üst çubukta kullanılır. */
export function DbNav({ x, compact }: { x: Ctx; compact?: boolean }) {
  const d = x.db;
  if (!d) return compact ? null : <span className="aw-note" style={{ padding: "0 8px" }}>Veritabanı yüklenmedi (Yükle…)</span>;
  const n = Math.max(0, d.rows.length - 1);
  const go = (r: number) => x.applyDb({ ...d, rec: Math.max(0, Math.min(n - 1, r)) });
  return (
    <div className={"aw-dbnav" + (compact ? " compact" : "")} title={`${d.name} · ${d.scope === "doc" ? "bu belgeye özel" : "genel"}${d.dirty ? " · kaydedilmemiş değişiklik var" : ""}`}>
      <button type="button" className="aw-btn" disabled={d.rec <= 0} onMouseDown={(e) => e.preventDefault()} onClick={() => go(d.rec - 1)}>◀</button>
      {!compact && (
        <select value={d.rec} onChange={(e) => go(Number(e.target.value))}>
          {d.rows.slice(1, 2001).map((r, i) => <option key={i} value={i}>{i + 1}. {(r.filter((c) => c && c.trim()).slice(0, 2).join(" — ") || "(boş)").slice(0, 60)}</option>)}
        </select>
      )}
      <b className="cnt">{d.rec + 1} / {n}</b>
      <button type="button" className="aw-btn" disabled={d.rec >= n - 1} onMouseDown={(e) => e.preventDefault()} onClick={() => go(d.rec + 1)}>▶</button>
      {compact && <span className="nm">{(d.rows[d.rec + 1] || []).filter((c) => c && c.trim()).slice(0, 1).join("").slice(0, 28)}</span>}
      {d.dirty && <span className="dirty" title="Kaydedilmemiş değişiklik">●</span>}
    </div>
  );
}

/** Veritabanında arama: eşleşen kayıtlar listelenir, seçilen kayıt etkinleştirilir (Enter: sıradaki eşleşme). */
export function DbSearch({ x }: { x: Ctx }) {
  const d = x.db;
  const [q, setQ] = useState("");
  const low = (t: string) => t.toLocaleLowerCase("tr");
  const matches = useMemo(() => {
    if (!d || !q.trim()) return [] as number[];
    const needle = low(q.trim());
    const out: number[] = [];
    d.rows.slice(1).forEach((r, i) => { if (low(r.join(" \u0001 ")).includes(needle)) out.push(i); });
    return out;
  }, [d, q]);
  if (!d) return null;
  const go = (r: number) => x.applyDb({ ...d, rec: r });
  const next = () => {
    if (!matches.length) { x.toast(q.trim() ? "Eşleşme yok" : "Aranacak metni yazın"); return; }
    const after = matches.find((m) => m > d.rec);
    go(after !== undefined ? after : matches[0]);
  };
  const snippet = (i: number) => {
    const r = d.rows[i + 1], needle = low(q.trim());
    const hit = r.findIndex((c) => low(c).includes(needle));
    const first = r.filter((c) => c && c.trim())[0] || "(boş)";
    return `${i + 1}. ${first.slice(0, 28)}${hit >= 0 ? ` · ${d.rows[0][hit]}: ${r[hit].slice(0, 36)}` : ""}`;
  };
  return (
    <span className="aw-row" style={{ gap: 3 }}>
      <input className="aw-in" style={{ width: 150, height: 26 }} placeholder="Veride ara…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); next(); } }} />
      <B t="Sıradaki eşleşen kaydı etkinleştir (Enter)" onClick={next}>🔍 Ara</B>
      {q.trim() && <small>{matches.length} kayıt</small>}
      {matches.length > 0 && (
        <Dropdown title="Eşleşen kayıtlar" button={<>Sonuçlar ▾</>} render={(close) => (
          <div style={{ maxHeight: "50vh", overflow: "auto", minWidth: 280 }}>
            {matches.slice(0, 100).map((m) => <MenuItem key={m} label={snippet(m)} k={m === d.rec ? "etkin" : ""} onClick={() => { go(m); close(); }} />)}
            {matches.length > 100 && <div className="aw-note">İlk 100 eşleşme gösteriliyor; aramayı daraltın.</div>}
          </div>
        )} />
      )}
    </span>
  );
}

function TableGrid({ onPick }: { onPick: (r: number, c: number) => void }) {
  const [h, setH] = useState({ r: 3, c: 3 });
  const [r, setR] = useState(3);
  const [c, setC] = useState(3);
  const cells = [];
  for (let i = 1; i <= 8; i++) for (let j = 1; j <= 10; j++) cells.push(<i key={i + "_" + j} className={i <= h.r && j <= h.c ? "on" : ""} onMouseEnter={() => setH({ r: i, c: j })} onClick={() => onPick(i, j)} />);
  return (
    <div>
      <div className="aw-mh">{h.r} × {h.c} tablo</div>
      <div className="aw-grid">{cells}</div>
      <div className="aw-row" style={{ padding: "4px 8px 8px" }}>
        <label className="inline">Satır <input className="aw-in" type="number" min={1} max={200} value={r} onChange={(e) => setR(+e.target.value)} /></label>
        <label className="inline">Sütun <input className="aw-in" type="number" min={1} max={30} value={c} onChange={(e) => setC(+e.target.value)} /></label>
        <button className="aw-primary" onClick={() => onPick(Math.max(1, r), Math.max(1, c))}>Ekle</button>
      </div>
    </div>
  );
}

export function renderItem(id: string, x: Ctx): React.ReactNode {
  const e = x.ed;
  const cfg = x.cfg;
  const has = !!e;
  const act = (a: string) => () => x.act(a);
  const mark = (name: string, t: string, label: React.ReactNode, cmd: string) => (
    <B key={id} t={t} on={has && e.isActive(name)} dis={!has} onClick={() => ch(e)[cmd]().run()}>{label}</B>
  );
  switch (id) {
    case "undo": return <B key={id} t="Geri al (Ctrl+Z)" dis={!has} onClick={() => (x.undo ? x.undo() : ch(e).undo().run())}>↶</B>;
    case "redo": return <B key={id} t="Yinele (Ctrl+Y)" dis={!has} onClick={() => (x.redo ? x.redo() : ch(e).redo().run())}>↷</B>;
    case "paste-format": return <B key={id} t="Biçim yapıştır (Ctrl+Alt+V): son kopyalanan metnin biçimini (yazı tipi, boyut, kalın/italik, renk, hizalama, liste…) seçili metne uygular; metin değişmez" dis={!has} onClick={() => x.toast(copiedFormat.fmt ? (pasteFormat(e) ? "Biçim yapıştırıldı" : "Biçim uygulanamadı") : "Önce biçimi alınacak metni seçip kopyalayın (Ctrl+C)")}>🎨 Biçim yapıştır</B>;
    case "paste-mode":
      return (
        <Dropdown key={id} title="Yapıştırma biçimi" button={<>📋 <small>{cfg.defaultPasteMode === "adapt" ? "Uyarla" : cfg.defaultPasteMode === "plain" ? "Düz" : "Kaynak"}</small></>} render={(close) => (
          <>
            <div className="aw-mh">Varsayılan yapıştırma</div>
            {([["adapt", "Uyarla (satır sonlarını düzelt, biçimi sadeleştir)"], ["plain", "Yalnızca düz metin"], ["source", "Kaynak biçimini koru"]] as const).map(([m, l]) => (
              <MenuItem key={m} label={l} on={cfg.defaultPasteMode === m} onClick={() => { x.setCfg({ defaultPasteMode: m }); close(); }} />
            ))}
          </>
        )} />
      );
    case "font-family":
      return (
        <select key={id} className="aw-sel font" title="Yazı tipi" disabled={!has} value={has ? currentFont(e) : ""} onChange={(ev) => setFont(e, ev.target.value)}>
          <option value="">{has ? currentFont(e) || x.tab?.baseFont || "Yazı tipi" : "Yazı tipi"}</option>
          {cfg.fonts.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
      );
    case "font-size":
      return (
        <span key={id} style={{ display: "inline-flex", gap: 1 }}>
          <B t="Küçült" dis={!has} onClick={() => stepSize(e, cfg.sizes, -1, x.tab?.baseSize || 12)}>A⁻</B>
          <select className="aw-sel size" title="Yazı boyutu" disabled={!has} value={has ? currentSizePt(e) : ""} onChange={(ev) => setSize(e, ev.target.value)}>
            <option value="">{has ? currentSizePt(e) || x.tab?.baseSize : ""}</option>
            {cfg.sizes.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <B t="Büyüt" dis={!has} onClick={() => stepSize(e, cfg.sizes, 1, x.tab?.baseSize || 12)}>A⁺</B>
        </span>
      );
    case "bold": return mark("bold", "Kalın (Ctrl+B)", <b>K</b>, "toggleBold");
    case "italic": return mark("italic", "İtalik (Ctrl+I)", <i>İ</i>, "toggleItalic");
    case "underline": return mark("underline", "Altı çizili (Ctrl+U)", <u>A</u>, "toggleUnderline");
    case "strike": return mark("strike", "Üstü çizili", <s>ab</s>, "toggleStrike");
    case "sup": return mark("superscript", "Üst simge", <>x²</>, "toggleSuperscript");
    case "sub": return mark("subscript", "Alt simge", <>x₂</>, "toggleSubscript");
    case "text-color":
      return (
        <Dropdown key={id} className="aw-btn aw-colbtn" title="Yazı rengi" disabled={!has} button={<><span>A</span><span className="aw-swatch" style={{ background: (has && e.getAttributes("textStyle").color) || "#c00000" }} /></>} render={(close) => (
          <ColorGrid allowNone noneLabel="Otomatik (siyah)" onPick={(c) => { c ? ch(e).setColor(c).run() : ch(e).unsetColor().run(); close(); }} />
        )} />
      );
    case "highlight":
      return (
        <Dropdown key={id} className="aw-btn aw-colbtn" title="Vurgu rengi" disabled={!has} button={<><span>🖍</span><span className="aw-swatch" style={{ background: "#ffeb3b" }} /></>} render={(close) => (
          <ColorGrid allowNone noneLabel="Vurguyu kaldır" onPick={(c) => { c ? ch(e).setHighlight({ color: c }).run() : ch(e).unsetHighlight().run(); close(); }} />
        )} />
      );
    case "change-case": return <Dropdown key={id} title="Büyük/küçük harf (Shift+F3)" disabled={!has} button={<>Aa ▾</>} render={(close) => <CaseMenuBody e={e} onDone={close} />} />;
    case "format-painter": return <B key={id} t="Biçim boyacısı: önce biçimi alınacak metne tıklayın, sonra bu düğmeye basıp biçimin uygulanacağı metni seçin (Esc: vazgeç)" dis={!has} on={!!painter.preset} onClick={() => { const on = startPainter(e); x.toast(on ? "Biçim alındı — uygulanacak metni seçin" : "Biçim boyacısı kapatıldı"); }}>🖌</B>;
    case "clear-format": return <B key={id} t="Biçimi temizle" dis={!has} onClick={() => withBlockRange(e, () => ch(e).unsetAllMarks().run())}>⌫</B>;
    case "bullet-menu":
    case "number-menu": {
      const kind = id === "bullet-menu" ? "bullet" : "ordered";
      const active = has && e.isActive(kind === "bullet" ? "bulletList" : "orderedList");
      return (
        <Dropdown key={id} title={kind === "bullet" ? "Madde işaretleri" : "Numaralandırma"} disabled={!has} className={"aw-btn" + (active ? " on" : "")} button={<>{kind === "bullet" ? "•≡" : "1≡"} ▾</>} render={(close) => (
          <>
            <ListGallery kind={kind} current={active ? e.getAttributes(kind === "bullet" ? "bulletList" : "orderedList").listStyle || (kind === "bullet" ? "disc" : "decimal") : undefined} onPick={(sid) => { e.chain().focus().setListStyle(sid, kind).run(); close(); }} />
            {kind === "ordered" && <div className="aw-note" style={{ padding: "2px 8px" }}>“1. 1.1 1.1.1” ile çok düzeyli numara: madde başında <b>Tab</b> = alt düzey (1.1), <b>Shift+Tab</b> = üst düzey.</div>}
            <div className="aw-row" style={{ padding: "0 8px", gap: 4 }}>
              <button className="aw-secondary" onMouseDown={(ev) => ev.preventDefault()} disabled={!e.isActive("listItem")} onClick={() => { ch(e).sinkListItem("listItem").run(); }}>⇥ Alt düzey</button>
              <button className="aw-secondary" onMouseDown={(ev) => ev.preventDefault()} disabled={!e.isActive("listItem")} onClick={() => { ch(e).liftListItem("listItem").run(); }}>⇤ Üst düzey</button>
            </div>
            <Sep />
            {kind === "ordered" && (
              <>
                <MenuItem label="Önceki listeden devam et" onClick={() => { e.chain().focus().continueNumbering().run(); close(); }} />
                <MenuItem label="1'den yeniden başlat" onClick={() => { e.chain().focus().restartNumbering().run(); close(); }} />
                <MenuItem label="Başlangıç değeri belirle…" onClick={() => { close(); x.dlg("listStart"); }} />
                <Sep />
              </>
            )}
            <MenuItem label="Listeyi kaldır" onClick={() => { ch(e).liftListItem("listItem").run(); close(); }} />
          </>
        )} />
      );
    }
    case "outdent": return <B key={id} t="Girintiyi azalt" dis={!has} onClick={() => (e.isActive("listItem") ? ch(e).liftListItem("listItem").run() : e.commands.changeIndent(-1.25))}>⇤</B>;
    case "indent": return <B key={id} t="Girintiyi artır" dis={!has} onClick={() => (e.isActive("listItem") ? ch(e).sinkListItem("listItem").run() : e.commands.changeIndent(1.25))}>⇥</B>;
    case "align-left": return <B key={id} t="Sola hizala" on={has && e.isActive({ textAlign: "left" })} dis={!has} onClick={() => ch(e).setTextAlign("left").run()}>⯇</B>;
    case "align-center": return <B key={id} t="Ortala" on={has && e.isActive({ textAlign: "center" })} dis={!has} onClick={() => ch(e).setTextAlign("center").run()}>≡</B>;
    case "align-right": return <B key={id} t="Sağa hizala" on={has && e.isActive({ textAlign: "right" })} dis={!has} onClick={() => ch(e).setTextAlign("right").run()}>⯈</B>;
    case "align-justify": return <B key={id} t="İki yana yasla" on={has && e.isActive({ textAlign: "justify" })} dis={!has} onClick={() => ch(e).setTextAlign("justify").run()}>☰</B>;
    case "line-height":
      return (
        <Dropdown key={id} title="Satır aralığı ve paragraf" disabled={!has} button={<>↕ ▾</>} render={(close) => (
          <>
            <div className="aw-mh">Satır aralığı</div>
            {["1", "1.15", "1.5", "2", "2.5"].map((v) => <MenuItem key={v} label={v} onClick={() => { e.commands.setLineHeight(v === "1" ? null : v); close(); }} />)}
            <Sep />
            <MenuItem label="Paragraf ayarları…" onClick={() => { close(); x.dlg("paragraph"); }} />
          </>
        )} />
      );
    case "styles":
      return (
        <Dropdown key={id} className="aw-btn big" title="Stiller" disabled={!has} button={<><span className="ic">Aa</span>Stiller ▾</>} render={(close) => (
          <StyleGalleryBody e={e} presets={[...cfg.stylePresets, ...x.userStyles]} userIds={new Set(x.userStyles.map((u) => u.id))} onDone={close}
            onSave={() => { close(); x.dlg("saveStyle"); }} onManage={x.userStyles.length ? () => { close(); x.dlg("manageStyles"); } : undefined} />
        )} />
      );
    case "find": return <B key={id} t="Bul ve değiştir (Ctrl+F)" dis={!has} onClick={act("find")}>🔍</B>;
    case "ai": return <B key={id} t="Yapay zeka (seçili metin üzerinde)" dis={!has} on={x.side === "ai"} onClick={act("aiPanel")}>✨ YZ</B>;
    case "table-insert":
      return (
        <Dropdown key={id} className="aw-btn big" title="Tablo ekle" disabled={!has} button={<><span className="ic">▦</span>Tablo ▾</>} render={(close) => (
          <TableGrid onPick={(r, c) => { insertTableRC(e, r, c, false); close(); }} />
        )} />
      );
    case "image-insert": return <B key={id} t="Resim ekle" dis={!has} onClick={act("insertImage")}>🖼 Resim</B>;
    case "shape-gallery":
      return (
        <Dropdown key={id} className="aw-btn big" title="Şekil galerisi" disabled={!has} button={<><span className="ic">◯△</span>Şekiller ▾</>} render={(close) => (
          <div className="aw-shapes">
            {SHAPE_LIST.map((s) => {
              const a = { ...defaultShape(s.kind), width: 52, height: 34 };
              return (
                <button key={s.kind} title={s.label} onMouseDown={(ev) => ev.preventDefault()} onClick={() => { e.chain().focus().insertShape(s.kind).run(); close(); }}>
                  <svg width="52" height="34" viewBox="0 0 52 34" dangerouslySetInnerHTML={{ __html: shapeInnerSvg(a) }} />
                  {s.label}
                </button>
              );
            })}
          </div>
        )} />
      );
    case "header-edit": return <B key={id} t="Üst bilgiyi / anteti düzenle" dis={!has} onClick={() => x.dlg("region", { kind: x.tab?.page.differentFirstPage ? "first" : "header" })}>Üst bilgi</B>;
    case "footer-edit": return <B key={id} t="Alt bilgiyi düzenle" dis={!has} onClick={() => x.dlg("region", { kind: "footer" })}>Alt bilgi</B>;
    case "var-highlight": return <B key={id} t="Değişken değerlerini renkle göster / gizle" dis={!has} on={has && !!(e.storage as any).variables?.highlight} onClick={() => toggleVarHighlight(e)}>🖍 Değişkenleri göster</B>;
    case "versions": return <B key={id} t="Sürümler: kaydet / eski sürümü aç" dis={!has} onClick={() => x.dlg("versions")}>🕘 Sürümler</B>;
    case "toc": return <B key={id} t="İçindekiler ekle (başlıklardan otomatik, canlı)" dis={!has} onClick={() => (e.commands as any).insertToc(3)}>☰ İçindekiler</B>;
    case "footnote": return <B key={id} t="Dipnot ekle" dis={!has} onClick={() => { const t = window.prompt("Dipnot metni:"); if (t) (e.commands as any).insertFootnote(t); }}>¹ Dipnot</B>;
    case "page-break": return <B key={id} t="Sayfa sonu (Ctrl+Enter)" dis={!has} onClick={() => e.chain().focus().insertPageBreak().run()}>⤓ Sayfa sonu</B>;
    case "page-number":
    case "page-number-settings": return <B key={id} t="Sayfa numaralandırma" dis={!has} onClick={() => x.dlg("numbering")}>№ Sayfa no</B>;
    case "link": return <B key={id} t="Bağlantı" dis={!has} on={has && e.isActive("link")} onClick={() => x.dlg("link")}>🔗</B>;
    case "db-load": return <B key={id} t="Veritabanı yükle: xlsx, csv, txt veya json (ilk satır = değişken adları, her satır = bir kayıt)" onClick={() => x.dbPick()}>📂 Yükle</B>;
    case "db-edit": return <B key={id} t="Veritabanı ayrıntıları: tabloyu görüntüle ve düzenle" dis={!x.db} onClick={() => x.dlg("dbEdit")}>🗃 Ayrıntılar</B>;
    case "db-save": return <span key={id} className="aw-row" style={{ gap: 2 }}><B t="Veritabanını JSON olarak kaydet" dis={!x.db} onClick={() => x.dbSave("json")}>💾 JSON</B><B t="Veritabanını CSV (Excel) olarak kaydet" dis={!x.db} onClick={() => x.dbSave("csv")}>CSV</B></span>;
    case "db-stats": return <B key={id} t="Analiz: ortalama, toplam, frekans, korelasyon… grafik ve değişken üret (komutla veya elle)" dis={!x.db || !has} onClick={() => x.dlg("dbStats")}>📈 Analiz</B>;
    case "db-search": return <DbSearch key={id} x={x} />;
    case "db-nav": return <DbNav key={id} x={x} />;
    case "variables": return <B key={id} t="Kişisel değişkenler (@@anahtar)" dis={!has} onClick={() => x.dlg("variables")}>@@ Değişken</B>;
    case "variable-assign": return <B key={id} t="Seçimi değişken olarak kaydet" dis={!has} onClick={() => x.dlg("variables", { fromSelection: true })}>@@+</B>;
    case "table-ref": return <B key={id} t="Tablo verisine atıf ekle" dis={!has} onClick={() => x.dlg("tableRef")}>⚑ Atıf</B>;
    case "special-chars":
      return (
        <Dropdown key={id} title="Özel karakterler" disabled={!has} button={<>Ω ▾</>} render={(close) => (
          <div className="aw-grid" style={{ gridTemplateColumns: "repeat(8, 26px)" }}>
            {SPECIAL_CHARS.map((c) => <button key={c} className="aw-btn" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { e.chain().focus().insertContent(c).run(); close(); }}>{c}</button>)}
          </div>
        )} />
      );
    case "page-setup": return <B key={id} t="Sayfa yapısı" dis={!x.tab} onClick={() => x.dlg("pageSetup")}>📄 Sayfa yapısı</B>;
    case "orientation": return <B key={id} t="Yönlendirme" dis={!x.tab} onClick={() => x.updatePage({ orientation: x.tab!.page.orientation === "portrait" ? "landscape" : "portrait" })}>{x.tab?.page.orientation === "landscape" ? "↔ Yatay" : "↕ Dikey"}</B>;
    case "margins-preset":
      return (
        <Dropdown key={id} title="Kenar boşlukları" disabled={!x.tab} button={<>Kenar ▾</>} render={(close) => (
          <>
            {([["Normal (2,5 cm)", 2.5], ["Dar (1,27 cm)", 1.27], ["Orta (1,9 cm)", 1.9], ["Geniş (3,17 cm)", 3.17]] as const).map(([l, v]) => (
              <MenuItem key={l} label={l} onClick={() => { x.updatePage({ margins: { top: v, bottom: v, left: v, right: v } }); close(); }} />
            ))}
            <MenuItem label="Özel…" onClick={() => { close(); x.dlg("pageSetup"); }} />
          </>
        )} />
      );
    case "ruler-toggle": return <B key={id} t="Cetvel" on={cfg.showRuler} onClick={() => x.setCfg({ showRuler: !cfg.showRuler })}>📏 Cetvel</B>;
    case "theme":
      return (
        <Dropdown key={id} title="Tema" button={<>🎨 Tema ▾</>} render={(close) => (
          <>{([["light", "Açık"], ["dark", "Koyu"], ["sepia", "Sepya"], ["contrast", "Yüksek karşıtlık"]] as [ThemeMode, string][]).map(([t, l]) => <MenuItem key={t} label={l} on={cfg.theme === t} onClick={() => { x.setCfg({ theme: t }); close(); }} />)}</>
        )} />
      );
    case "zoom": return null;
    case "split":
      return (
        <Dropdown key={id} title="Bölünmüş görünüm" button={<>◫ Böl ▾</>} render={(close) => (
          <>
            <MenuItem label="Tek görünüm" on={x.split === "none"} onClick={() => { x.setSplit("none"); close(); }} />
            <MenuItem label="Yan yana" on={x.split === "vertical"} onClick={() => { x.setSplit("vertical"); close(); }} />
            <MenuItem label="Alt alta" on={x.split === "horizontal"} onClick={() => { x.setSplit("horizontal"); close(); }} />
          </>
        )} />
      );
    case "track": return <B key={id} t="Değişiklikleri izle" on={!!x.tab?.trackChanges} dis={!x.tab} onClick={() => x.updateTab({ trackChanges: !x.tab!.trackChanges })}>✎ İzle</B>;
    case "review-panel": return <B key={id} t="İnceleme bölmesi" on={x.side === "review"} onClick={() => x.setSide(x.side === "review" ? null : "review")}>💬 Bölme</B>;
    case "accept-all": return <B key={id} t="Tümünü kabul et" dis={!has} onClick={act("acceptAll")}>✔ Kabul</B>;
    case "reject-all": return <B key={id} t="Tümünü reddet" dis={!has} onClick={act("rejectAll")}>✖ Reddet</B>;
    case "comment-add": return <B key={id} t="Yorum ekle" dis={!has} onClick={act("comment")}>💬+</B>;
    case "dictation": return <B key={id} t="Sesli yazma" on={x.dictating} dis={!has} onClick={act("dictation")}>🎙 {x.dictating ? "Durdur" : "Dikte"}</B>;
    case "word-count": return <B key={id} t="Belge bilgisi" onClick={() => x.dlg("properties")}>ℹ Bilgi</B>;
    default: return null;
  }
}

export default function Ribbon({ x, collapsed, setCollapsed }: { x: Ctx; collapsed: boolean; setCollapsed: (b: boolean) => void }) {
  const [tabId, setTabId] = useState("home");
  const e = x.ed;
  const inTable = !!(e && currentTable(e.state));
  const imgSel = !!(e && e.state.selection.node?.type.name === "image");
  const tabs = [...x.cfg.ribbon];
  const ctxTab = inTable ? "table" : imgSel ? "image" : null;
  const active = ctxTab && tabId === "ctx" ? "ctx" : tabId === "ctx" ? "home" : tabId;
  return (
    <div className="aw-ribbon">
      <div className="aw-rtabs">
        <span className="aw-qat">
          <button className="aw-rtab" title="Geri al (Ctrl+Z)" onMouseDown={(ev) => ev.preventDefault()} onClick={() => (x.undo ? x.undo() : e?.chain().focus().undo().run())}>↶</button>
          <button className="aw-rtab" title="Yinele (Ctrl+Y)" onMouseDown={(ev) => ev.preventDefault()} onClick={() => (x.redo ? x.redo() : e?.chain().focus().redo().run())}>↷</button>
        </span>
        {tabs.map((t) => <button key={t.id} className={"aw-rtab" + (active === t.id ? " active" : "")} onClick={() => { setTabId(t.id); setCollapsed(false); }} onDoubleClick={() => setCollapsed(!collapsed)}>{t.label}</button>)}
        {ctxTab && <button className={"aw-rtab" + (active === "ctx" ? " active" : "")} style={{ color: "#c77700" }} onClick={() => setTabId("ctx")}>{ctxTab === "table" ? "Tablo Araçları" : "Resim Araçları"}</button>}
        <span style={{ flex: 1 }} />
        <button className="aw-rtab" title="Şeridi daralt/genişlet" onClick={() => setCollapsed(!collapsed)}>{collapsed ? "▾" : "▴"}</button>
      </div>
      {!collapsed && (
        <div className="aw-rbody">
          {active === "ctx" && ctxTab === "table" && <div className="aw-group"><div className="items"><button className="aw-btn big" onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); x.tableMenu(r.left, r.bottom); }}><span className="ic">⊞</span>Tablo işlemleri</button>{["rowBelow", "colRight", "merge", "split", "bordersOn", "bordersOff", "splitHere", "autoFit", "fitWin", "formula", "keyword", "rules"].map((id) => <button key={id} className="aw-btn" onClick={() => x.act("t:" + id)}>{({ rowBelow: "+ Satır", colRight: "+ Sütun", merge: "Birleştir", split: "Böl", bordersOn: "▦ Kenarlık göster", bordersOff: "▫ Kenarlık gizle", splitHere: "⇅ Tabloyu böl", autoFit: "↔ İçeriğe sığdır", fitWin: "Pencereye sığdır", formula: "ƒ Formül", keyword: "⚑ Anahtar", rules: "Koşullu kural" } as any)[id]}</button>)}</div><div className="gl">Tablo</div></div>}
          {active === "ctx" && ctxTab === "image" && <div className="aw-group"><div className="items"><button className="aw-btn" onClick={() => x.dlg("imageProps")}>Boyut / konum…</button><button className="aw-btn" onClick={() => e.chain().focus().deleteSelection().run()}>Sil</button></div><div className="gl">Resim</div></div>}
          {active !== "ctx" && tabs.find((t) => t.id === active)?.groups.map((g) => (
            <div className="aw-group" key={g.label}>
              <div className="items">{g.items.map((i) => <React.Fragment key={i}>{renderItem(i, x)}</React.Fragment>)}</div>
              <div className="gl">{g.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
