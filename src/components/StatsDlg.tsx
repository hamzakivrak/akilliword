import React, { useMemo, useState } from "react";
import type { DlgProps } from "./Dialogs";
import { Modal } from "./ui";
import { callAi } from "../lib/ai";
import { Agg, StatPlan, StatResult, buildPlanPrompt, chartSvg, isNumericCol, parsePlans, runPlan, svgToPng } from "../lib/dbStats";
import { tableJson } from "../lib/tableJson";
import type { SmartVariable } from "../types";

const OPS: [string, string][] = [
  ["summary", "Özet istatistikler (ortalama, medyan, mod, std…)"], ["mean", "Ortalama"], ["sum", "Toplam"], ["count", "Say"], ["median", "Medyan"], ["mode", "Mod"],
  ["min", "En küçük"], ["max", "En büyük"], ["std", "Standart sapma"], ["freq", "Frekans dağılımı"], ["group", "Gruplayarak hesapla (her X için A, B toplamı/sayısı)"], ["pivot", "Çapraz tablo (satır × sütun)"], ["top", "İlk N (sıralı)"],
  ["corr", "İki değişken ilişkisi (korelasyon + dağılım grafiği)"], ["hist", "Histogram"], ["series", "Kayıt sırasına göre değişim"],
];

const FOPS: [string, string][] = [["=", "eşittir"], ["!=", "eşit değildir"], ["contains", "içerir"], ["notcontains", "içermez"], ["startswith", "ile başlar"], ["endswith", "ile biter"], [">", "büyüktür"], [">=", "büyük eşit"], ["<", "küçüktür"], ["<=", "küçük eşit"], ["empty", "boştur"], ["notempty", "boş değildir"]];

/** Çoklu sütun seçici: arama, tümünü seç/temizle, sayısal olanları seç. */
function ChipPicker({ title, hint, items, sel, onChange, numeric, single, extra }: { title: string; hint?: string; items: string[]; sel: string[]; onChange: (v: string[]) => void; numeric?: string[]; single?: boolean; extra?: (h: string) => React.ReactNode }) {
  const [q, setQ] = useState("");
  const shown = items.filter((h) => !q.trim() || h.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr")));
  const toggle = (h: string) => onChange(single ? (sel.includes(h) ? [] : [h]) : sel.includes(h) ? sel.filter((x) => x !== h) : [...sel, h]);
  return (
    <div className="aw-picker">
      <div className="aw-pickhead">
        <b>{title}</b> <span className="cnt">{sel.length ? `${sel.length} seçili` : "seçilmedi"}</span>
        {!single && <span className="acts">
          <button type="button" onClick={() => onChange(Array.from(new Set([...sel, ...shown])))}>Tümü</button>
          {numeric && numeric.length > 0 && <button type="button" onClick={() => onChange(numeric)}>Sayısallar</button>}
          <button type="button" onClick={() => onChange([])}>Temizle</button>
        </span>}
      </div>
      {hint && <div className="aw-note" style={{ margin: 0 }}>{hint}</div>}
      {items.length > 8 && <input className="aw-in" style={{ height: 24 }} placeholder="Sütun ara…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="aw-chips">
        {shown.map((h) => (
          <label key={h} className={sel.includes(h) ? "on" : ""}>
            <input type={single ? "radio" : "checkbox"} checked={sel.includes(h)} onChange={() => toggle(h)} />{h}
            {sel.includes(h) && extra?.(h)}
          </label>
        ))}
        {!shown.length && <span className="aw-note">Eşleşen sütun yok</span>}
      </div>
    </div>
  );
}

export default function StatsDlg({ x, close, vars, setVars, keys, setKeys }: DlgProps) {
  const db = x.db;
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [results, setResults] = useState<StatResult[]>([]);
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [f, setF] = useState<{ op: string; chart: string; x: string; y: string; top: string; across: string; sort: string }>({ op: "group", chart: "", x: "", y: "", top: "", across: "", sort: "" });
  const [flts, setFlts] = useState<{ col: string; op: string; val: string }[]>([]);
  const [bys, setBys] = useState<string[]>([]);
  const [cols, setCols] = useState<string[]>([]);
  const [aggs, setAggs] = useState<Record<string, Agg>>({});
  const tog = (arr: string[], set: (a: string[]) => void, v: string) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const head = db?.rows[0] || [];
  const numCols = useMemo(() => head.filter((_, i) => db && isNumericCol(db, i)), [db]);
  if (!db) return <Modal title="Analiz" size="narrow" onClose={close} footer={<button className="aw-secondary" onClick={close}>Kapat</button>}><div className="aw-note">Önce bir veritabanı yükleyin (Veritabanı → Yükle).</div></Modal>;

  const exec = (plans: StatPlan[]) => {
    const out: StatResult[] = [];
    for (const p of plans) out.push(runPlan(db, p));
    setResults(out);
    const pk: Record<string, boolean> = {};
    out.forEach((r) => r.scalars.forEach((s) => (pk[s.key] = !s.off)));
    setPick(pk);
  };
  const runManual = () => {
    setErr("");
    try {
      const ok = flts.filter((x) => x.col && (["empty", "notempty"].includes(x.op) || x.val !== ""));
      const flt = ok.length ? { filter: ok.map((x) => ({ col: x.col, op: x.op as any, value: x.val })) } : {};
      const base: Partial<StatPlan> = { chart: (f.chart || undefined) as any, top: Number(f.top) || undefined, sort: (f.sort || undefined) as any, ...flt };
      const ag = (c: string): Agg => aggs[c] || (numCols.includes(c) ? "sum" : "count");
      let plans: StatPlan[] = [];
      if (f.op === "group" || f.op === "top") {
        if (!bys.length) throw new Error("“Neye göre” bölümünden en az bir sütun seçin.");
        plans = [{ ...base, op: f.op as any, by: bys, col: cols, agg: cols.map(ag) }];
      } else if (f.op === "pivot") {
        if (!bys.length || !f.across) throw new Error("Çapraz tablo için “Neye göre” bölümünden satır sütunu ve “Çapraz sütun” seçin.");
        plans = [{ ...base, op: "pivot", by: bys, across: f.across, col: cols.slice(0, 1), agg: cols.slice(0, 1).map(ag) }];
      } else if (f.op === "corr") {
        plans = [{ ...base, op: "corr", x: f.x, y: f.y }];
      } else if (f.op === "count" && !cols.length) {
        plans = [{ ...base, op: "count" }];
      } else {
        if (!cols.length) throw new Error("“Neyin değeri” bölümünden en az bir sütun seçin.");
        plans = cols.map((c) => ({ ...base, op: f.op as any, col: c, by: bys[0] }));
      }
      exec(plans);
    } catch (e: any) { setResults([]); setErr(e?.message || String(e)); }
  };
  const runAi = async () => {
    setBusy(true); setErr("");
    try {
      const txt = await callAi(keys || [], x.cfg.aiModels, buildPlanPrompt(db, cmd), { onKeyState: (id, patch) => keys && setKeys?.(keys.map((k) => (k.id === id ? { ...k, ...patch } : k))) });
      exec(parsePlans(txt));
    } catch (e: any) { setResults([]); setErr(e?.message || String(e)); }
    setBusy(false);
  };

  const insTable = (r: StatResult) => { x.ed.chain().focus().insertContent([{ type: "paragraph", content: [{ type: "text", text: r.title, marks: [{ type: "bold" }] }] }, tableJson([r.header, ...r.rows]), { type: "paragraph" }]).run(); x.toast("Tablo eklendi"); };
  const insChart = async (r: StatResult) => {
    if (!r.chart) return;
    try {
      const W = 720, H = 400, png = await svgToPng(chartSvg(r.chart, W, H), W, H);
      x.ed.chain().focus().setImage({ src: png, width: 480, height: 267, alt: r.chart.title }).run();
      x.toast("Grafik eklendi");
    } catch (e: any) { x.toast(e?.message || "Grafik eklenemedi"); }
  };
  const saveVars = () => {
    const add: SmartVariable[] = [];
    results.forEach((r) => r.scalars.forEach((s) => { if (pick[s.key] && !add.some((a) => a.key === s.key)) add.push({ key: s.key, text: s.value, source: "stat:" + db.name, scope: "doc" }); }));
    if (!add.length) { x.toast("İşaretli sonuç yok"); return; }
    const keysSet = new Set(add.map((a) => a.key));
    setVars([...vars.filter((v) => !keysSet.has(v.key)), ...add]);
    x.toast(`${add.length} değişken kaydedildi: metinde ${add[0].key} gibi yazın`);
  };
  const allScalars = results.flatMap((r) => r.scalars);
  const sel = (k: string, label: string, opts: string[], blank = "— seçin —") => (
    <label className="aw-fld"><span>{label}</span><select className="aw-in" value={(f as any)[k]} onChange={(e) => set(k, e.target.value)}><option value="">{blank}</option>{opts.map((o) => <option key={o}>{o}</option>)}</select></label>
  );
  

  return (
    <Modal title={`Analiz: ${db.name}`} size="wide" onClose={close} footer={<button className="aw-secondary" onClick={close}>Kapat</button>}>
      <div className="aw-note">Hesaplar uygulama içinde yapılır; yapay zeka yalnızca komutunuzu plana çevirir (veriniz gönderilmez, sadece sütun adları ve ilk 3 satır). Sonuçları belgeye <b>tablo</b>, <b>grafik</b> veya <b>@@değişken</b> olarak ekleyebilirsiniz.</div>
      <div className="aw-h">Komutla (yapay zeka)</div>
      <div className="aw-row">
        <input className="aw-in" style={{ flex: 1 }} placeholder="ör. Sektöre göre ortalama maaşı bul ve grafik çiz · Yaş ile maaş ilişkisi · Firma sayısının frekansı" value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => e.key === "Enter" && cmd.trim() && !busy && runAi()} />
        <button className="aw-primary" disabled={busy || !cmd.trim()} onClick={runAi}>{busy ? "Çalışıyor…" : "Çalıştır"}</button>
      </div>
      {!keys?.some((k) => k.active) && <div className="aw-note">Komut için API anahtarı gerekir (Ayarlar → Yapay Zeka). Aşağıdaki elle seçim anahtarsız çalışır.</div>}
      <div className="aw-h">Elle seçim</div>
      <div className="aw-row" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className="aw-fld"><span>İşlem</span><select className="aw-in" value={f.op} onChange={(e) => set("op", e.target.value)}>{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {f.op === "pivot" && sel("across", "Çapraz sütun (sütun başlıkları)", head)}
        {["group", "top", "pivot", "freq"].includes(f.op) && <label className="aw-fld"><span>İlk N</span><input className="aw-in" style={{ width: 60 }} value={f.top} onChange={(e) => set("top", e.target.value.replace(/\D/g, ""))} /></label>}
        {["group", "top", "freq"].includes(f.op) && <label className="aw-fld"><span>Sıralama</span><select className="aw-in" value={f.sort} onChange={(e) => set("sort", e.target.value)}><option value="">Otomatik</option><option value="desc">Büyükten küçüğe</option><option value="asc">Küçükten büyüğe</option><option value="none">Dosya sırası</option></select></label>}
        <label className="aw-fld"><span>Grafik</span><select className="aw-in" value={f.chart} onChange={(e) => set("chart", e.target.value)}><option value="">Otomatik</option><option value="bar">Çubuk</option><option value="line">Çizgi</option><option value="pie">Pasta</option><option value="none">Grafik yok</option></select></label>
      </div>
      {f.op === "corr" ? (
        <div className="aw-row" style={{ flexWrap: "wrap" }}>{sel("x", "X değişkeni", numCols.length ? numCols : head)}{sel("y", "Y değişkeni", numCols.length ? numCols : head)}</div>
      ) : (
        <div className="aw-colpick">
          {(!["freq", "hist", "summary", "mean", "sum", "count", "median", "mode", "min", "max", "std", "series"].includes(f.op) || f.op === "series") && (
            <ChipPicker title={f.op === "series" ? "Etiket (X ekseni)" : "Neye göre (gruplama)"} hint={f.op === "series" ? "Tek sütun seçin." : "Her farklı değer için ayrı satır/grup oluşur; birden fazla sütun seçerseniz birleşik gruplar (ör. hekim / tetkik) olur."} items={head} sel={bys} onChange={setBys} single={f.op === "series"} />
          )}
          <ChipPicker
            title={f.op === "pivot" ? "Neyin değeri (isteğe bağlı)" : ["group", "top"].includes(f.op) ? "Neyin değeri (hesaplanacak)" : "Hangi sütun(lar)"}
            hint={f.op === "pivot" ? "Boş bırakırsanız kayıt sayısı alınır." : ["group", "top", "pivot"].includes(f.op) ? "Seçtiğiniz her sütunun yanında topla / ortalama / say gibi hesabı ayrı ayrı belirleyin." : undefined}
            items={head} sel={cols} onChange={setCols} numeric={numCols}
            extra={(h) => ["group", "top", "pivot"].includes(f.op) ? (
              <select value={aggs[h] || (numCols.includes(h) ? "sum" : "count")} onClick={(e) => e.stopPropagation()} onChange={(e) => setAggs({ ...aggs, [h]: e.target.value as Agg })}>
                <option value="sum">topla</option><option value="mean">ortalama</option><option value="count">say</option><option value="distinct">benzersiz say</option><option value="median">medyan</option><option value="min">en küçük</option><option value="max">en büyük</option>
              </select>
            ) : null}
          />
        </div>
      )}
      <div className="aw-h">Filtre (isteğe bağlı — koşulların hepsi birlikte uygulanır)</div>
      {flts.map((fl, i) => (
        <div key={i} className="aw-row" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
          <select className="aw-in" value={fl.col} onChange={(e) => setFlts(flts.map((x, j) => (j === i ? { ...x, col: e.target.value } : x)))}><option value="">— sütun —</option>{head.map((h) => <option key={h}>{h}</option>)}</select>
          <select className="aw-in" value={fl.op} onChange={(e) => setFlts(flts.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)))}>{FOPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          {!["empty", "notempty"].includes(fl.op) && <input className="aw-in" placeholder="değer" value={fl.val} onChange={(e) => setFlts(flts.map((x, j) => (j === i ? { ...x, val: e.target.value } : x)))} />}
          <button className="aw-secondary" title="Filtreyi kaldır" onClick={() => setFlts(flts.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div className="aw-row">
        <button className="aw-secondary" onClick={() => setFlts([...flts, { col: "", op: "contains", val: "" }])}>＋ Filtre ekle</button>
        <button className="aw-primary" onClick={runManual}>Hesapla</button>
      </div>
      {err && <div className="aw-note" style={{ color: "var(--danger)" }}>{err}</div>}
      {results.map((r, i) => (
        <div key={i} className="aw-statres">
          <div className="aw-h">{r.title}</div>
          <div className="aw-dbgrid" style={{ maxHeight: 220 }}>
            <table><thead><tr>{r.header.map((h, j) => <th key={j} style={{ padding: "3px 8px" }}>{h}</th>)}</tr></thead><tbody>{r.rows.slice(0, 200).map((row, j) => <tr key={j}>{row.map((c, k) => <td key={k} style={{ padding: "3px 8px", textAlign: k > 0 ? "right" : "left" }}>{c}</td>)}</tr>)}</tbody></table>
          </div>
          {r.note && <div className="aw-note">{r.note}</div>}
          {r.chart && <div className="aw-chartprev" dangerouslySetInnerHTML={{ __html: chartSvg(r.chart, 720, 400).replace(/width="720" height="400"/, 'style="max-width:100%;height:auto"') }} />}
          <div className="aw-row">
            <button className="aw-secondary" onClick={() => insTable(r)}>▦ Tabloyu belgeye ekle</button>
            {r.chart && <button className="aw-secondary" onClick={() => insChart(r)}>📊 Grafiği belgeye ekle</button>}
          </div>
        </div>
      ))}
      {allScalars.length > 0 && (
        <div className="aw-statres">
          <div className="aw-h">Metinde kullanılabilir değişkenler</div>
          <div className="aw-list" style={{ maxHeight: 180, overflow: "auto" }}>
            {allScalars.filter((s, i, a) => a.findIndex((y) => y.key === s.key) === i).map((s) => (
              <label key={s.key} className="aw-chk"><input type="checkbox" checked={!!pick[s.key]} onChange={(e) => setPick({ ...pick, [s.key]: e.target.checked })} /> <code>{s.key}</code> = <b>{s.value}</b> <small>({s.label})</small></label>
            ))}
          </div>
          <div className="aw-row"><button className="aw-primary" onClick={saveVars}>@@ İşaretlileri değişken olarak kaydet</button></div>
          <div className="aw-note">Kaydedilen değişkenler normal değişkenler gibidir: metinde <code>@@anahtar</code> yazınca değeri gelir; veritabanı değişince “Yeniden hesapla” için bu pencereden aynı analizi tekrar çalıştırıp kaydedin.</div>
        </div>
      )}
    </Modal>
  );
}
