import React, { useMemo, useState } from "react";
import type { DlgProps } from "./Dialogs";
import { Modal } from "./ui";
import { callAi } from "../lib/ai";
import { Agg, StatPlan, StatResult, buildPlanPrompt, chartSvg, isNumericCol, parsePlans, runPlan, svgToPng } from "../lib/dbStats";
import { tableJson } from "../lib/tableJson";
import type { SmartVariable } from "../types";

const OPS: [string, string][] = [
  ["summary", "Özet istatistikler (ortalama, medyan, mod, std…)"], ["mean", "Ortalama"], ["sum", "Toplam"], ["count", "Say"], ["median", "Medyan"], ["mode", "Mod"],
  ["min", "En küçük"], ["max", "En büyük"], ["std", "Standart sapma"], ["freq", "Frekans dağılımı"], ["group", "Gruplayarak hesapla"], ["top", "İlk N (sıralı)"],
  ["corr", "İki değişken ilişkisi (korelasyon + dağılım grafiği)"], ["hist", "Histogram"], ["series", "Kayıt sırasına göre değişim"],
];

export default function StatsDlg({ x, close, vars, setVars, keys, setKeys }: DlgProps) {
  const db = x.db;
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [results, setResults] = useState<StatResult[]>([]);
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [f, setF] = useState<{ op: string; col: string; by: string; agg: Agg; chart: string; x: string; y: string; top: string; fcol: string; fop: string; fval: string }>({ op: "summary", col: "", by: "", agg: "mean", chart: "", x: "", y: "", top: "", fcol: "", fop: "=", fval: "" });
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const head = db?.rows[0] || [];
  const numCols = useMemo(() => head.filter((_, i) => db && isNumericCol(db, i)), [db]);
  if (!db) return <Modal title="Analiz" size="narrow" onClose={close} footer={<button className="aw-secondary" onClick={close}>Kapat</button>}><div className="aw-note">Önce bir veritabanı yükleyin (Veritabanı → Yükle).</div></Modal>;

  const exec = (plans: StatPlan[]) => {
    const out: StatResult[] = [];
    for (const p of plans) out.push(runPlan(db, p));
    setResults(out);
    const pk: Record<string, boolean> = {};
    out.forEach((r) => r.scalars.forEach((s) => (pk[s.key] = true)));
    setPick(pk);
  };
  const runManual = () => {
    setErr("");
    try {
      const p: StatPlan = { op: f.op as any, col: f.col || undefined, by: f.by || undefined, agg: f.agg, x: f.x || undefined, y: f.y || undefined, chart: (f.chart || undefined) as any, top: Number(f.top) || undefined };
      if (f.fcol && f.fval) p.filter = [{ col: f.fcol, op: f.fop as any, value: f.fval }];
      exec([p]);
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
  const needs = { col: !["corr", "count"].includes(f.op), by: ["group", "top"].includes(f.op), xy: f.op === "corr" };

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
        {needs.col && sel("col", f.op === "freq" ? "Sütun" : "Değer sütunu", f.op === "freq" ? head : numCols.length ? numCols : head)}
        {needs.by && sel("by", "Gruplama sütunu", head)}
        {f.op === "group" && <label className="aw-fld"><span>Hesap</span><select className="aw-in" value={f.agg} onChange={(e) => set("agg", e.target.value)}><option value="sum">Toplam</option><option value="mean">Ortalama</option><option value="count">Adet</option><option value="median">Medyan</option><option value="min">En küçük</option><option value="max">En büyük</option></select></label>}
        {needs.xy && <>{sel("x", "X değişkeni", numCols.length ? numCols : head)}{sel("y", "Y değişkeni", numCols.length ? numCols : head)}</>}
        {["freq", "group", "top"].includes(f.op) && <label className="aw-fld"><span>İlk N</span><input className="aw-in" style={{ width: 60 }} value={f.top} onChange={(e) => set("top", e.target.value.replace(/\D/g, ""))} /></label>}
        <label className="aw-fld"><span>Grafik</span><select className="aw-in" value={f.chart} onChange={(e) => set("chart", e.target.value)}><option value="">Otomatik</option><option value="bar">Çubuk</option><option value="line">Çizgi</option><option value="pie">Pasta</option><option value="none">Grafik yok</option></select></label>
      </div>
      <div className="aw-row" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
        {sel("fcol", "Filtre sütunu", head, "— filtre yok —")}
        <label className="aw-fld"><span>Koşul</span><select className="aw-in" value={f.fop} onChange={(e) => set("fop", e.target.value)}>{["=", "!=", ">", "<", ">=", "<=", "contains"].map((o) => <option key={o} value={o}>{o === "contains" ? "içerir" : o}</option>)}</select></label>
        <label className="aw-fld"><span>Değer</span><input className="aw-in" value={f.fval} onChange={(e) => set("fval", e.target.value)} /></label>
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
