import type { DbTable } from "../types";

/** Veritabanı istatistikleri: hesaplar kodla yapılır (yapay zeka yalnızca komutu plana çevirir). */

export const fmtNum = (n: number, maxDec = 2): string => {
  if (!isFinite(n)) return "";
  const r = Math.round(n * 10 ** maxDec) / 10 ** maxDec;
  return r.toLocaleString("tr-TR", { maximumFractionDigits: maxDec });
};

/** "1.234,5", "1,234.5", "%12", "12 TL", "3,5" → sayı; sayı değilse null. */
export function parseNum(s: any): number | null {
  if (typeof s === "number") return isFinite(s) ? s : null;
  let t = String(s ?? "").trim().replace(/[\s ]/g, "").replace(/^[%₺$€]+|[%₺$€]+$|(TL|TRY|USD|EUR)$/gi, "");
  if (!t || !/^[-+]?[\d.,]+$/.test(t)) return null;
  const hasDot = t.includes("."), hasCom = t.includes(",");
  if (hasDot && hasCom) {
    if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
    else t = t.replace(/,/g, "");
  } else if (hasCom) {
    t = (t.match(/,/g) || []).length > 1 ? t.replace(/,/g, "") : t.replace(",", ".");
  } else if (hasDot) {
    if ((t.match(/\./g) || []).length > 1 || /^[-+]?\d{1,3}\.\d{3}$/.test(t)) t = t.replace(/\./g, "");
  }
  const n = Number(t);
  return isFinite(n) ? n : null;
}

const norm = (s: string) => s.toLocaleLowerCase("tr").replace(/^@@/, "").replace(/[\s_\-]+/g, "").normalize("NFC");

export function findCol(db: DbTable, name?: string | number | null): number {
  if (name === undefined || name === null || name === "") return -1;
  const head = db.rows[0] || [];
  if (typeof name === "number") return name >= 0 && name < head.length ? name : -1;
  const n = norm(String(name));
  let i = head.findIndex((h) => norm(h) === n);
  if (i < 0) i = head.findIndex((h) => norm(h).includes(n) || (n.length > 2 && n.includes(norm(h)) && norm(h).length > 1));
  return i;
}

export const isNumericCol = (db: DbTable, c: number) => {
  const vals = db.rows.slice(1).map((r) => (r[c] ?? "").trim()).filter(Boolean);
  return vals.length > 0 && vals.filter((v) => parseNum(v) !== null).length / vals.length >= 0.8;
};

// ---------- temel istatistikler ----------
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : NaN);
const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
export function quantile(a: number[], q: number): number {
  if (!a.length) return NaN;
  const s = sorted(a), p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
}
const median = (a: number[]) => quantile(a, 0.5);
const variance = (a: number[]) => { if (a.length < 2) return NaN; const m = mean(a); return sum(a.map((x) => (x - m) ** 2)) / (a.length - 1); };
function modes(a: number[]): number[] {
  const c = new Map<number, number>(); a.forEach((x) => c.set(x, (c.get(x) || 0) + 1));
  const mx = Math.max(...c.values(), 0);
  return mx > 1 ? [...c].filter(([, k]) => k === mx).map(([v]) => v) : [];
}
export function pearson(x: number[], y: number[]) {
  const n = x.length; if (n < 3) return null;
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  if (!sxx || !syy) return null;
  const r = sxy / Math.sqrt(sxx * syy), slope = sxy / sxx;
  return { r, r2: r * r, slope, intercept: my - slope * mx, n };
}

export type Agg = "sum" | "mean" | "count" | "median" | "min" | "max" | "std" | "distinct";
const AGG_TR: Record<Agg, string> = { sum: "Toplam", mean: "Ortalama", count: "Adet", median: "Medyan", min: "En küçük", max: "En büyük", std: "Std. sapma", distinct: "Benzersiz sayı" };
const AGG_KEY: Record<Agg, string> = { sum: "toplam", mean: "ortalama", count: "adet", median: "medyan", min: "en_küçük", max: "en_büyük", std: "std_sapma", distinct: "benzersiz" };
function aggregate(a: number[], g: Agg): number {
  switch (g) {
    case "sum": return sum(a); case "mean": return mean(a); case "count": return a.length; case "median": return median(a);
    case "min": return a.length ? Math.min(...a) : NaN; case "max": return a.length ? Math.max(...a) : NaN; case "std": return Math.sqrt(variance(a));
    case "distinct": return a.length;
  }
}

export interface Filter { col: string; op: "=" | "!=" | ">" | "<" | ">=" | "<=" | "contains" | "notcontains" | "startswith" | "endswith" | "empty" | "notempty"; value: string }
export type StatOp = "pivot" | "summary" | "count" | "sum" | "mean" | "median" | "mode" | "min" | "max" | "std" | "var" | "range" | "freq" | "group" | "corr" | "hist" | "series" | "top" | "percent";
export interface StatPlan {
  op: StatOp; col?: string | string[]; by?: string | string[]; agg?: Agg | Agg[]; across?: string; x?: string; y?: string;
  chart?: "bar" | "line" | "pie" | "hist" | "scatter" | "none"; title?: string; bins?: number; top?: number;
  sort?: "asc" | "desc" | "none"; filter?: Filter[];
}
export interface ChartSpec { type: "bar" | "line" | "pie" | "hist" | "scatter"; title: string; labels: string[]; series: { name: string; values: number[] }[]; xTitle?: string; yTitle?: string; points?: { x: number; y: number }[]; line?: { slope: number; intercept: number } }
export interface StatScalar { key: string; label: string; value: string; off?: boolean }
export interface StatResult { title: string; header: string[]; rows: string[][]; scalars: StatScalar[]; chart?: ChartSpec; note?: string }

const OP_TR: Record<string, string> = { count: "adet", sum: "toplam", mean: "ortalama", median: "medyan", mode: "mod", min: "en_küçük", max: "en_büyük", std: "std_sapma", var: "varyans", range: "aralık" };
const keyOf = (col: string, suf: string) => "@@" + col.trim().replace(/\s*[\/\\]\s*/g, "_").replace(/\s+/g, "_") + "_" + suf;

function filteredRows(db: DbTable, fl?: Filter[]): string[][] {
  let rows = db.rows.slice(1);
  for (const f of fl || []) {
    const c = findCol(db, f.col); if (c < 0) throw new Error(`Filtre sütunu bulunamadı: ${f.col}`);
    const v = String(f.value ?? ""), vn = parseNum(v);
    rows = rows.filter((r) => {
      const cell = (r[c] ?? "").trim(), cn = parseNum(cell);
      const bothNum = cn !== null && vn !== null;
      switch (f.op) {
        case "=": return bothNum ? cn === vn : cell.toLocaleLowerCase("tr") === v.toLocaleLowerCase("tr");
        case "!=": return bothNum ? cn !== vn : cell.toLocaleLowerCase("tr") !== v.toLocaleLowerCase("tr");
        case ">": return bothNum && cn! > vn!; case "<": return bothNum && cn! < vn!;
        case ">=": return bothNum && cn! >= vn!; case "<=": return bothNum && cn! <= vn!;
        case "contains": return cell.toLocaleLowerCase("tr").includes(v.toLocaleLowerCase("tr"));
        case "notcontains": return !cell.toLocaleLowerCase("tr").includes(v.toLocaleLowerCase("tr"));
        case "startswith": return cell.toLocaleLowerCase("tr").startsWith(v.toLocaleLowerCase("tr"));
        case "endswith": return cell.toLocaleLowerCase("tr").endsWith(v.toLocaleLowerCase("tr"));
        case "empty": return cell === "";
        case "notempty": return cell !== "";
      }
      return true;
    });
  }
  return rows;
}

const need = (db: DbTable, name: string | undefined, what: string): number => {
  const c = findCol(db, name);
  if (c < 0) throw new Error(`${what} sütunu bulunamadı${name ? `: “${name}”` : ""}. Sütunlar: ${(db.rows[0] || []).join(", ")}`);
  return c;
};
const nums = (rows: string[][], c: number) => rows.map((r) => parseNum(r[c])).filter((v): v is number => v !== null);

const arr = <T,>(v: T | T[] | undefined | null): T[] => (v === undefined || v === null || (v as any) === "" ? [] : Array.isArray(v) ? v : [v]);
const slug = (s: string) => s.trim().replace(/\s*[\/\\]\s*/g, "_").replace(/\s+/g, "_");

/** Bir değer sütununu seçilen hesapla toplar. count/distinct metin sütunlarında da çalışır. */
function colAgg(rows: string[][], c: number, g: Agg): number {
  if (g === "count") return rows.filter((r) => (r[c] ?? "").trim() !== "").length;
  if (g === "distinct") return new Set(rows.map((r) => (r[c] ?? "").trim().toLocaleLowerCase("tr")).filter(Boolean)).size;
  return aggregate(nums(rows, c), g);
}

export function runPlan(db: DbTable, plan0: StatPlan): StatResult {
  if (plan0.op === "group" || plan0.op === "top") return runGroup(db, plan0);
  if (plan0.op === "pivot") return runPivot(db, plan0);
  const plan: StatPlan & { col?: string; by?: string; agg?: Agg } = { ...plan0, col: arr(plan0.col)[0], by: arr(plan0.by)[0], agg: arr(plan0.agg)[0] };
  const rows = filteredRows(db, plan.filter);
  const head = db.rows[0];
  const fnote = plan.filter?.length ? ` (filtre: ${plan.filter.map((f) => `${f.col} ${f.op} ${f.value}`).join(", ")})` : "";
  const title = plan.title || "";

  if (plan.op === "summary") {
    const c = need(db, plan.col, "İstatistik");
    const a = nums(rows, c), col = head[c];
    const md = modes(a);
    const items: [string, string, number | string][] = [
      ["Gözlem (n)", "adet", a.length], ["Toplam", "toplam", sum(a)], ["Ortalama", "ortalama", mean(a)], ["Medyan", "medyan", median(a)],
      ["Mod", "mod", md.length ? md.map((m) => fmtNum(m)).join(", ") : "—"], ["En küçük", "en_küçük", a.length ? Math.min(...a) : NaN], ["En büyük", "en_büyük", a.length ? Math.max(...a) : NaN],
      ["Aralık", "aralık", a.length ? Math.max(...a) - Math.min(...a) : NaN], ["Std. sapma", "std_sapma", Math.sqrt(variance(a))], ["Varyans", "varyans", variance(a)],
      ["1. çeyrek (Q1)", "q1", quantile(a, 0.25)], ["3. çeyrek (Q3)", "q3", quantile(a, 0.75)],
    ];
    const fv = (v: number | string) => (typeof v === "number" ? fmtNum(v) : v);
    return {
      title: title || `${col} — özet istatistikler${fnote}`, header: ["İstatistik", col], rows: items.map(([l, , v]) => [l, fv(v)]),
      scalars: items.map(([l, s, v]) => ({ key: keyOf(col, s), label: `${col} ${l}`, value: fv(v) })),
      note: a.length < rows.length ? `${rows.length - a.length} satır sayısal olmadığı için atlandı.` : undefined,
    };
  }
  if (["count", "sum", "mean", "median", "mode", "min", "max", "std", "var", "range"].includes(plan.op)) {
    const c = plan.op === "count" && !plan.col ? -1 : need(db, plan.col, "Hesaplanacak");
    if (c < 0) return { title: title || "Kayıt sayısı" + fnote, header: ["Ölçü", "Değer"], rows: [["Kayıt sayısı", String(rows.length)]], scalars: [{ key: "@@kayıt_adet", label: "Kayıt sayısı", value: String(rows.length) }] };
    const col = head[c];
    const a = plan.op === "count" ? rows.filter((r) => (r[c] ?? "").trim()).map((_, i) => i) : nums(rows, c);
    let v: number | string;
    switch (plan.op) {
      case "count": v = a.length; break; case "sum": v = sum(a); break; case "mean": v = mean(a); break; case "median": v = median(a); break;
      case "mode": { const m = modes(a); v = m.length ? m.map((x) => fmtNum(x)).join(", ") : "—"; break; }
      case "min": v = Math.min(...a); break; case "max": v = Math.max(...a); break; case "std": v = Math.sqrt(variance(a)); break;
      case "var": v = variance(a); break; default: v = Math.max(...a) - Math.min(...a);
    }
    const val = typeof v === "number" ? fmtNum(v) : v;
    const lab = `${col} ${plan.op === "count" ? "adet" : OP_TR[plan.op].replace(/_/g, " ")}`;
    return { title: title || `${lab}${fnote}`, header: ["Ölçü", "Değer"], rows: [[lab, val]], scalars: [{ key: keyOf(col, OP_TR[plan.op]), label: lab, value: val }] };
  }
  if (plan.op === "freq" || plan.op === "percent") {
    const c = need(db, plan.col, "Frekans");
    const m = new Map<string, number>();
    rows.forEach((r) => { const k = (r[c] ?? "").trim() || "(boş)"; m.set(k, (m.get(k) || 0) + 1); });
    let ent = [...m];
    const so = plan.sort || "desc";
    if (so === "desc") ent.sort((a, b) => b[1] - a[1]); else if (so === "asc") ent.sort((a, b) => a[1] - b[1]);
    if (plan.top) ent = ent.slice(0, plan.top);
    const tot = rows.length;
    return {
      title: title || `${head[c]} — frekans dağılımı${fnote}`, header: [head[c], "Frekans", "Yüzde (%)"],
      rows: [...ent.map(([k, n]) => [k, String(n), fmtNum((n / tot) * 100, 1)]), ["Toplam", String(tot), "100"]],
      scalars: [{ key: keyOf(head[c], "çeşit"), label: `${head[c]} çeşit sayısı`, value: String(m.size) }, ...(ent[0] ? [{ key: keyOf(head[c], "en_sık"), label: `${head[c]} en sık değer`, value: ent[0][0] }] : [])],
      chart: plan.chart === "none" ? undefined : { type: plan.chart === "pie" ? "pie" : "bar", title: title || `${head[c]} dağılımı`, labels: ent.map((e) => e[0]), series: [{ name: "Frekans", values: ent.map((e) => e[1]) }], xTitle: head[c], yTitle: "Frekans" },
    };
  }
  if (plan.op === "series") {
    const c = need(db, plan.col, "Değer"), b = plan.by ? need(db, plan.by, "Etiket") : -1;
    const pts = rows.map((r, i) => ({ l: b >= 0 ? (r[b] ?? "").trim() : String(i + 1), v: parseNum(r[c]) })).filter((p) => p.v !== null) as { l: string; v: number }[];
    return {
      title: title || `${head[c]}${b >= 0 ? ` — ${head[b]} sırasına göre` : " — kayıt sırasına göre"}${fnote}`, header: [b >= 0 ? head[b] : "Kayıt", head[c]], rows: pts.map((p) => [p.l, fmtNum(p.v)]), scalars: [],
      chart: plan.chart === "none" ? undefined : { type: plan.chart === "bar" ? "bar" : "line", title: title || `${head[c]} değişimi`, labels: pts.map((p) => p.l), series: [{ name: head[c], values: pts.map((p) => p.v) }], xTitle: b >= 0 ? head[b] : "Kayıt", yTitle: head[c] },
    };
  }
  if (plan.op === "corr") {
    const xi = need(db, plan.x, "X"), yi = need(db, plan.y, "Y");
    const pairs = rows.map((r) => [parseNum(r[xi]), parseNum(r[yi])]).filter((p): p is [number, number] => p[0] !== null && p[1] !== null);
    const rr = pearson(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
    if (!rr) throw new Error("Korelasyon için en az 3 geçerli sayısal çift ve değişkenlik gerekir.");
    const strength = Math.abs(rr.r) >= 0.7 ? "güçlü" : Math.abs(rr.r) >= 0.4 ? "orta" : "zayıf";
    const nm = `${head[xi]}_${head[yi]}`.replace(/\s+/g, "_");
    return {
      title: title || `${head[xi]} – ${head[yi]} ilişkisi${fnote}`, header: ["Ölçü", "Değer"],
      rows: [["Pearson r", fmtNum(rr.r, 3)], ["R²", fmtNum(rr.r2, 3)], ["Eğim", fmtNum(rr.slope, 4)], ["Sabit", fmtNum(rr.intercept, 4)], ["n", String(rr.n)], ["Yorum", `${rr.r >= 0 ? "pozitif" : "negatif"}, ${strength} ilişki`]],
      scalars: [{ key: "@@" + nm + "_r", label: "Pearson r", value: fmtNum(rr.r, 3) }, { key: "@@" + nm + "_r2", label: "R²", value: fmtNum(rr.r2, 3) }, { key: "@@" + nm + "_eğim", label: "Eğim", value: fmtNum(rr.slope, 4) }],
      chart: plan.chart === "none" ? undefined : { type: "scatter", title: title || `${head[yi]} – ${head[xi]}`, labels: [], series: [], points: pairs.map((p) => ({ x: p[0], y: p[1] })), xTitle: head[xi], yTitle: head[yi], line: { slope: rr.slope, intercept: rr.intercept } },
    };
  }
  if (plan.op === "hist") {
    const c = need(db, plan.col, "Histogram"), a = nums(rows, c);
    if (a.length < 2) throw new Error("Histogram için en az 2 sayısal değer gerekir.");
    const k = Math.max(2, Math.min(40, Math.round(plan.bins || Math.ceil(Math.log2(a.length) + 1))));
    const mn = Math.min(...a), mx = Math.max(...a), w = (mx - mn) / k || 1;
    const cnt = Array(k).fill(0); a.forEach((v) => cnt[Math.min(k - 1, Math.floor((v - mn) / w))]++);
    const labels = cnt.map((_, i) => `${fmtNum(mn + i * w)}–${fmtNum(mn + (i + 1) * w)}`);
    return {
      title: title || `${head[c]} histogramı${fnote}`, header: ["Aralık", "Frekans"], rows: labels.map((l, i) => [l, String(cnt[i])]), scalars: [],
      chart: plan.chart === "none" ? undefined : { type: "hist", title: title || `${head[c]} dağılımı`, labels, series: [{ name: "Frekans", values: cnt }], xTitle: head[c], yTitle: "Frekans" },
    };
  }
  throw new Error("Bilinmeyen işlem: " + plan.op);
}

function filterNote(plan: StatPlan) { return plan.filter?.length ? ` (filtre: ${plan.filter.map((f) => `${f.col} ${f.op} ${f.value}`).join(", ")})` : ""; }

/** Çoklu gruplama + çoklu değer sütunu: "her hekim için tetkik toplamı" gibi. */
function runGroup(db: DbTable, plan: StatPlan): StatResult {
  const rows = filteredRows(db, plan.filter), head = db.rows[0];
  const bs = arr(plan.by).map((n) => need(db, n, "Gruplama"));
  if (!bs.length) throw new Error("En az bir gruplama sütunu seçin.");
  const cs = arr(plan.col).map((n) => need(db, n, "Değer"));
  const aggs = cs.map((_, i) => (arr(plan.agg)[i] || arr(plan.agg)[arr(plan.agg).length - 1] || (isNumericCol(db, cs[i]) ? "sum" : "count")) as Agg);
  const groups = new Map<string, string[][]>();
  rows.forEach((r) => { const k = bs.map((b) => (r[b] ?? "").trim() || "(boş)").join(" / "); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); });
  const labelOf = (i: number) => `${head[cs[i]]} (${AGG_TR[aggs[i]].toLocaleLowerCase("tr")})`;
  let ent = [...groups].map(([k, rs]) => ({ k, n: rs.length, v: cs.length ? cs.map((c, i) => colAgg(rs, c, aggs[i])) : [rs.length] }));
  const so = plan.sort || (plan.op === "top" ? "desc" : "none");
  if (so === "desc") ent.sort((a, b) => (b.v[0] || 0) - (a.v[0] || 0)); else if (so === "asc") ent.sort((a, b) => (a.v[0] || 0) - (b.v[0] || 0));
  if (plan.top) ent = ent.slice(0, plan.top);
  const vlabels = cs.length ? cs.map((_, i) => labelOf(i)) : ["Adet"];
  const byName = bs.map((b) => head[b]).join(" / ");
  const addTotal = !cs.length || aggs.every((g) => g === "sum" || g === "count");
  const body = ent.map((e) => [e.k, ...e.v.map((v) => fmtNum(v)), String(e.n)]);
  if (addTotal && ent.length > 1) body.push(["Toplam", ...vlabels.map((_, i) => fmtNum(sum(ent.map((e) => e.v[i] || 0)))), String(sum(ent.map((e) => e.n)))]);
  const scalars: StatScalar[] = cs.map((c, i) => ({ key: keyOf(head[c], AGG_KEY[aggs[i]]), label: `${head[c]} ${AGG_TR[aggs[i]].toLocaleLowerCase("tr")} (tüm kayıtlar)`, value: fmtNum(colAgg(rows, c, aggs[i])) }));
  scalars.push({ key: keyOf(byName, "grup_sayısı"), label: `${byName} grup sayısı`, value: String(groups.size) });
  if (ent.length <= 40) ent.forEach((e) => vlabels.forEach((vl, i) => scalars.push({ key: "@@" + slug(e.k) + "_" + slug(cs.length ? head[cs[i]] : "adet") + "_" + (cs.length ? AGG_KEY[aggs[i]] : "adet"), label: `${e.k} — ${vl}`, value: fmtNum(e.v[i]), off: true })));
  const ct = plan.chart;
  const title = plan.title || `${byName} bazında ${vlabels.join(", ")}${filterNote(plan)}`;
  return {
    title, header: [byName, ...vlabels, "n"], rows: body, scalars,
    chart: ct === "none" ? undefined : { type: ct === "line" ? "line" : ct === "pie" && vlabels.length === 1 ? "pie" : "bar", title: plan.title || `${byName} bazında ${vlabels.join(", ")}`, labels: ent.map((e) => e.k), series: vlabels.map((n, i) => ({ name: n, values: ent.map((e) => e.v[i]) })), xTitle: byName, yTitle: vlabels.length === 1 ? vlabels[0] : undefined },
  };
}

/** Çapraz tablo: satırlar = gruplama, sütunlar = "across" sütunundaki değerler. */
function runPivot(db: DbTable, plan: StatPlan): StatResult {
  const rows = filteredRows(db, plan.filter), head = db.rows[0];
  const bs = arr(plan.by).map((n) => need(db, n, "Satır (gruplama)"));
  if (!bs.length) throw new Error("Satır için en az bir gruplama sütunu seçin.");
  const ac = need(db, plan.across, "Sütun (çapraz)");
  const c = arr(plan.col)[0] ? need(db, arr(plan.col)[0], "Değer") : -1;
  const g: Agg = (arr(plan.agg)[0] || (c < 0 ? "count" : isNumericCol(db, c) ? "sum" : "count")) as Agg;
  const rk = (r: string[]) => bs.map((b) => (r[b] ?? "").trim() || "(boş)").join(" / ");
  const rkeys: string[] = [], ckeys: string[] = [];
  rows.forEach((r) => { const a = rk(r), b = (r[ac] ?? "").trim() || "(boş)"; if (!rkeys.includes(a)) rkeys.push(a); if (!ckeys.includes(b)) ckeys.push(b); });
  const cell = (a: string, b: string) => { const rs = rows.filter((r) => rk(r) === a && ((r[ac] ?? "").trim() || "(boş)") === b); return c < 0 ? rs.length : colAgg(rs, c, g); };
  const mat = rkeys.map((a) => ckeys.map((b) => cell(a, b)));
  const tot = g === "sum" || g === "count" || c < 0;
  const byName = bs.map((b) => head[b]).join(" / ");
  const vlab = c < 0 ? "Adet" : `${head[c]} ${AGG_TR[g].toLocaleLowerCase("tr")}`;
  const body = rkeys.map((a, i) => [a, ...mat[i].map((v) => fmtNum(v)), ...(tot ? [fmtNum(sum(mat[i]))] : [])]);
  if (tot && rkeys.length > 1) body.push(["Toplam", ...ckeys.map((_, j) => fmtNum(sum(mat.map((r) => r[j])))), fmtNum(sum(mat.map((r) => sum(r))))]);
  const sc = ckeys.map((_, j) => j).sort((x, y) => sum(mat.map((r) => r[y])) - sum(mat.map((r) => r[x]))).slice(0, 10);
  return {
    title: plan.title || `${byName} × ${head[ac]} (${vlab})${filterNote(plan)}`, header: [`${byName} \\ ${head[ac]}`, ...ckeys, ...(tot ? ["Toplam"] : [])], rows: body,
    scalars: tot ? [{ key: "@@" + slug(vlab) + "_genel_toplam", label: `Genel toplam (${vlab})`, value: fmtNum(sum(mat.map((r) => sum(r)))) }] : [],
    chart: plan.chart === "none" ? undefined : { type: plan.chart === "line" ? "line" : "bar", title: plan.title || `${byName} × ${head[ac]}`, labels: rkeys, series: sc.map((j) => ({ name: cut(ckeys[j], 14), values: mat.map((r) => r[j]) })), xTitle: byName, yTitle: vlab },
  };
}

// ---------- grafik (SVG) ----------
const PAL = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#475569", "#ea580c"];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
function niceScale(min: number, max: number, ticks = 5): { lo: number; hi: number; step: number } {
  if (min === max) { max = min + 1; }
  const raw = (max - min) / ticks, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}

export function chartSvg(ch: ChartSpec, W = 720, H = 400): string {
  const F = `font-family="Arial, Helvetica, sans-serif"`;
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>`;
  o += `<text x="${W / 2}" y="24" text-anchor="middle" font-size="16" font-weight="bold" fill="#111" ${F}>${esc(cut(ch.title, 80))}</text>`;
  if (ch.type === "pie") {
    const vals = ch.series[0].values.map((v) => Math.max(0, v)), tot = sum(vals) || 1;
    const cx = W * 0.34, cy = H / 2 + 14, R = Math.min(H - 80, W * 0.5) / 2;
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      const a1 = a0 + (v / tot) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0;
      const col = PAL[i % PAL.length];
      if (v / tot > 0.9999) o += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${col}"/>`;
      else if (v > 0) o += `<path d="M${cx},${cy} L${cx + R * Math.cos(a0)},${cy + R * Math.sin(a0)} A${R},${R} 0 ${big} 1 ${cx + R * Math.cos(a1)},${cy + R * Math.sin(a1)} Z" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
      a0 = a1;
    });
    const maxL = Math.min(vals.length, 14), ly0 = Math.max(44, cy - (maxL * 20) / 2);
    for (let i = 0; i < maxL; i++) {
      o += `<rect x="${W * 0.66}" y="${ly0 + i * 20}" width="12" height="12" fill="${PAL[i % PAL.length]}"/><text x="${W * 0.66 + 18}" y="${ly0 + i * 20 + 10}" font-size="12" fill="#222" ${F}>${esc(cut(ch.labels[i], 22))} (%${fmtNum((vals[i] / tot) * 100, 1)})</text>`;
    }
    return o + "</svg>";
  }
  const L = 64, R = 20, T = 42, B = ch.type === "scatter" ? 56 : 84;
  const pw = W - L - R, ph = H - T - B;
  let ymin: number, ymax: number;
  if (ch.type === "scatter") { const ys = ch.points!.map((p) => p.y); ymin = Math.min(...ys); ymax = Math.max(...ys); }
  else { const all = ch.series.flatMap((s) => s.values); ymin = Math.min(0, ...all); ymax = Math.max(0, ...all); }
  const sy = niceScale(ymin, ymax);
  const Y = (v: number) => T + ph - ((v - sy.lo) / (sy.hi - sy.lo)) * ph;
  for (let v = sy.lo; v <= sy.hi + sy.step / 2; v += sy.step) {
    o += `<line x1="${L}" x2="${L + pw}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e5e7eb"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#444" ${F}>${esc(fmtNum(v, 2))}</text>`;
  }
  o += `<line x1="${L}" x2="${L}" y1="${T}" y2="${T + ph}" stroke="#888"/><line x1="${L}" x2="${L + pw}" y1="${Y(Math.max(sy.lo, Math.min(0, sy.hi)))}" y2="${Y(Math.max(sy.lo, Math.min(0, sy.hi)))}" stroke="#888"/>`;
  if (ch.yTitle) o += `<text transform="translate(16 ${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="#222" ${F}>${esc(cut(ch.yTitle, 40))}</text>`;
  if (ch.xTitle) o += `<text x="${L + pw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#222" ${F}>${esc(cut(ch.xTitle, 50))}</text>`;
  if (ch.type === "scatter") {
    const xs = ch.points!.map((p) => p.x), sx = niceScale(Math.min(...xs), Math.max(...xs));
    const X = (v: number) => L + ((v - sx.lo) / (sx.hi - sx.lo)) * pw;
    for (let v = sx.lo; v <= sx.hi + sx.step / 2; v += sx.step) o += `<line x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${T + ph}" stroke="#f0f0f0"/><text x="${X(v)}" y="${T + ph + 16}" text-anchor="middle" font-size="11" fill="#444" ${F}>${esc(fmtNum(v, 2))}</text>`;
    ch.points!.forEach((p) => (o += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4" fill="${PAL[0]}" fill-opacity=".75"/>`));
    if (ch.line) {
      const y1 = ch.line.slope * sx.lo + ch.line.intercept, y2 = ch.line.slope * sx.hi + ch.line.intercept;
      o += `<line x1="${X(sx.lo)}" y1="${Y(Math.max(sy.lo, Math.min(sy.hi, y1)))}" x2="${X(sx.hi)}" y2="${Y(Math.max(sy.lo, Math.min(sy.hi, y2)))}" stroke="${PAL[1]}" stroke-width="2" stroke-dasharray="6 4"/>`;
    }
    return o + "</svg>";
  }
  const n = ch.labels.length, slot = pw / Math.max(1, n), ns = ch.series.length;
  const every = Math.max(1, Math.ceil(n / 24));
  ch.labels.forEach((l, i) => {
    if (i % every) return;
    const cx = L + slot * (i + 0.5);
    o += `<text transform="translate(${cx} ${T + ph + 12}) rotate(${n > 6 ? -40 : 0})" text-anchor="${n > 6 ? "end" : "middle"}" font-size="11" fill="#333" ${F}>${esc(cut(l, 18))}</text>`;
  });
  if (ch.type === "line") {
    ch.series.forEach((s, k) => {
      const pts = s.values.map((v, i) => `${L + slot * (i + 0.5)},${Y(v)}`).join(" ");
      o += `<polyline points="${pts}" fill="none" stroke="${PAL[k % PAL.length]}" stroke-width="2.5"/>`;
      s.values.forEach((v, i) => { if (n <= 40) o += `<circle cx="${L + slot * (i + 0.5)}" cy="${Y(v)}" r="3.5" fill="${PAL[k % PAL.length]}"/>`; });
    });
  } else {
    const gap = ch.type === "hist" ? 0.02 : 0.2, bw = (slot * (1 - gap * 2)) / ns, base = Y(0);
    ch.series.forEach((s, k) => s.values.forEach((v, i) => {
      const x = L + slot * i + slot * gap + bw * k, y = Y(v);
      o += `<rect x="${x}" y="${Math.min(y, base)}" width="${bw}" height="${Math.abs(base - y)}" fill="${PAL[k % PAL.length]}"${ch.type === "hist" ? ` stroke="#fff"` : ""}/>`;
      if (n <= 16 && ns === 1) o += `<text x="${x + bw / 2}" y="${(v >= 0 ? y : y + 12) - 4}" text-anchor="middle" font-size="10" fill="#222" ${F}>${esc(fmtNum(v, 2))}</text>`;
    }));
  }
  if (ns > 1) ch.series.forEach((s, k) => (o += `<rect x="${L + k * 120}" y="30" width="10" height="10" fill="${PAL[k % PAL.length]}"/><text x="${L + k * 120 + 14}" y="39" font-size="11" ${F}>${esc(cut(s.name, 14))}</text>`));
  return o + "</svg>";
}

/** Tarayıcıda SVG → PNG (docx/yazdırma uyumu için). */
export function svgToPng(svg: string, w: number, h: number, scale = 2): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement("canvas"); cv.width = w * scale; cv.height = h * scale;
      const g = cv.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
      res(cv.toDataURL("image/png"));
    };
    img.onerror = () => rej(new Error("Grafik görüntüye çevrilemedi"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

/** YZ'ye gönderilecek istem: yalnızca sütun adları, türler ve birkaç örnek satır. */
export function buildPlanPrompt(db: DbTable, cmd: string): string {
  const head = db.rows[0] || [];
  const cols = head.map((h, i) => `${h} (${isNumericCol(db, i) ? "sayısal" : "metin"})`).join("; ");
  const sample = db.rows.slice(1, 4).map((r) => r.join(" | ")).join("\n");
  return `Bir veritabanı tablosu için kullanıcı komutunu JSON analiz planına çevir. Hesabı SEN yapma, yalnızca planı yaz.
Sütunlar: ${cols}
Kayıt sayısı: ${db.rows.length - 1}
Örnek satırlar:
${sample}

Şema (yalnızca JSON döndür, açıklama yazma; birden fazla istek varsa dizi döndür):
{"op":"summary|count|sum|mean|median|mode|min|max|std|var|range|freq|group|pivot|corr|hist|series|top",
 "col":"değer sütunu (group/pivot için birden fazlaysa dizi)","by":"gruplama/etiket sütunu (group/pivot için birden fazlaysa dizi)","across":"pivot için sütun ekseni","agg":"sum|mean|count|median|min|max|std|distinct (col dizisiyse aynı sırada dizi)","x":"corr için X","y":"corr için Y",
 "chart":"bar|line|pie|hist|scatter|none","title":"kısa başlık","bins":sayı,"top":sayı,"sort":"asc|desc|none",
 "filter":[{"col":"sütun","op":"=|!=|>|<|>=|<=|contains|notcontains|startswith|endswith|empty|notempty","value":"değer"}]}
Filtre örnekleri: "maden olanlar" → {col,op:"=",value}; "içinde Ali geçmeyen" → notcontains; "boş olmayan" → notempty; birden çok koşul verilirse hepsi VE ile uygulanır. Kurallar: sütun adlarını yukarıdaki listeden aynen kullan. "frekans/dağılım/kaç tane" → freq. "X'e göre Y'nin toplamı/ortalaması" → group (by=X, col=Y, agg). "X'in Y'ye göre grafiği / ilişki / korelasyon" → corr (x=X, y=Y). "özet/istatistikler" → summary. "ilk N" → top. "her X için A ve B toplamı" → group (by=[X], col=[A,B], agg=["sum","sum"]). "X ile Y çapraz tablo / X'e göre Y türlerinin sayısı" → pivot (by=[X], across=Y). Metin sütunu sayılacaksa agg=count veya distinct.
Komut: ${cmd}`;
}

export function parsePlans(txt: string): StatPlan[] {
  const m = txt.replace(/```(?:json)?/gi, "").match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new Error("Yapay zekadan plan alınamadı: " + txt.slice(0, 120));
  const j = JSON.parse(m[0]);
  const arr: any[] = Array.isArray(j) ? j : Array.isArray(j.plans) ? j.plans : [j];
  return arr.filter((p) => p && typeof p.op === "string");
}
