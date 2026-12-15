import type { DbTable } from "../types";
import { readTableFile, parseDelimited } from "./tableImport";

/** Veritabanı: ilk satır sütun başlıkları (= @@değişken adları), diğer satırlar kayıtlar. */
export function makeDb(name: string, rows: string[][], scope: "global" | "doc", extra: Partial<DbTable> = {}): DbTable {
  const w = Math.max(...rows.map((r) => r.length), 1);
  const norm = rows.map((r) => Array.from({ length: w }, (_, i) => String(r[i] ?? "")));
  return { name, rows: norm, rec: 0, scope, ...extra };
}

const cell = (v: any) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** .xlsx / .csv / .tsv / .txt / .json dosyasından veritabanı okur. */
export async function readDbFile(file: File, scope: "global" | "doc"): Promise<DbTable> {
  const lower = file.name.toLowerCase();
  const base = file.name;
  let txt: string | null = null;
  if (lower.endsWith(".json") || lower.endsWith(".txt") || lower.endsWith(".hk")) {
    txt = await file.text();
    const t = txt.trim();
    if (t.startsWith("{") || t.startsWith("[")) {
      try { return fromJson(JSON.parse(t), base, scope); } catch (e: any) { if (lower.endsWith(".json") || lower.endsWith(".hk")) throw new Error("JSON okunamadı: " + (e?.message || e)); }
    }
    // düz metin: "anahtar = değer" satırları → tek kayıtlı veritabanı; aksi halde ayraçlı tablo
    const lines = t.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length && lines.every((l) => /^[^=:\t]{1,60}\s*[=:]\s*.*$/.test(l)) && !lines[0].includes("\t")) {
      const keys: string[] = [], vals: string[] = [];
      for (const l of lines) { const m = l.match(/^([^=:]+?)\s*[=:]\s*(.*)$/)!; keys.push(m[1].trim()); vals.push(m[2].trim()); }
      return makeDb(base, [keys, vals], scope);
    }
    const first = lines[0] || "";
    const d = (first.match(/\t/g) || []).length ? "\t" : first.includes(";") ? ";" : ",";
    return makeDb(base, parseDelimited(t, d), scope);
  }
  const rows = await readTableFile(file);
  if (rows.length < 1) throw new Error("Dosyada veri yok");
  return makeDb(base, rows, scope);
}

const stripHtml = (h: string) =>
  String(h ?? "").replace(/<br\s*\/?>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[\u200b-\u200f\ufeff]/g, "").replace(/\s+/g, " ").trim();

/** HitosHK proje dosyası (.hk): tableData = satırlar × HTML hücreler. Başlıklar dosyada yoksa "Sütun N" verilir. */
function fromHitos(j: any, name: string, scope: "global" | "doc"): DbTable {
  const raw: string[][] = (j.tableData as any[]).map((r) => (Array.isArray(r) ? r : []).map((c) => String(c ?? "")));
  const first: string[] = [], firstName: string[] = [];
  const body = raw.map((r) => {
    const m = (r[0] || "").match(/^\s*<strong>([\s\S]*?)<\/strong>([\s\S]*)$/i);
    first.push(m ? stripHtml(m[1]) : stripHtml(r[0] || ""));
    firstName.push(m ? stripHtml(m[2]) : "");
    return r.slice(1).map(stripHtml);
  });
  const w = Math.max(...body.map((r) => r.length), 0);
  const keep: number[] = [];
  for (let c = 0; c < w; c++) if (body.some((r) => (r[c] ?? "") !== "" )) keep.push(c);
  const head = ["Sıra", ...(firstName.some(Boolean) ? ["Kısa ad"] : []), ...keep.map((c) => "Sütun " + (c + 2))];
  const rows = body.map((r, i) => [first[i], ...(firstName.some(Boolean) ? [firstName[i]] : []), ...keep.map((c) => r[c] ?? "")]);
  return makeDb(name.replace(/\.hk$/i, "") || name, [head, ...rows], scope);
}

function fromJson(j: any, name: string, scope: "global" | "doc"): DbTable {
  if (j && !Array.isArray(j) && Array.isArray(j.tableData) && Array.isArray(j.tableData[0])) return fromHitos(j, name, scope);
  if (j && !Array.isArray(j) && Array.isArray(j.columns) && (Array.isArray(j.rows) || Array.isArray(j.records) || Array.isArray(j.data))) {
    // AkıllıWord kaydı ({aw:"db"}) veya genel {columns, rows|records|data}: sütun adı ↔ değer eşleşmesi korunur
    const cols: string[] = j.columns.map((c: any, i: number) => (c === null || c === undefined || String(c) === "" ? "Sütun " + (i + 1) : String(c)));
    const src: any[] = Array.isArray(j.rows) ? j.rows : Array.isArray(j.records) ? j.records : j.data;
    const rows: string[][] = src.map((r: any) => {
      if (Array.isArray(r)) return cols.map((_, i) => cell(r[i]));
      // nesne: önce orijinal sütun adıyla, sonra yinelenen/boş adlar için konumla
      return cols.map((c, i) => cell(r?.[j.columns[i]] ?? r?.[c]));
    });
    // nesne kayıtlarında sütun listesinde olmayan anahtarlar yeni sütun olur
    const extra: string[] = [];
    for (const r of src) if (r && !Array.isArray(r) && typeof r === "object") for (const k of Object.keys(r)) if (!(j.columns as any[]).map(String).includes(k) && !extra.includes(k)) extra.push(k);
    const allCols = [...cols, ...extra];
    const body = rows.map((r, ri) => [...r, ...extra.map((k) => cell(src[ri]?.[k]))]);
    return makeDb(j.name || name, [allCols, ...body], scope, { rec: Math.max(0, Math.min(body.length - 1, Number(j.rec) || 0)) });
  }
  if (j && !Array.isArray(j) && !j.columns) {
    const inner = Array.isArray(j.records) ? j.records : Array.isArray(j.data) ? j.data : Array.isArray(j.rows) ? j.rows : null;
    if (inner && inner.length) return fromJson(inner, j.name || name, scope);
  }
  if (Array.isArray(j) && j.length && typeof j[0] === "object" && !Array.isArray(j[0])) {
    const cols: string[] = [];
    for (const r of j) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
    return makeDb(name, [cols, ...j.map((r) => cols.map((c) => cell(r[c])))], scope);
  }
  if (Array.isArray(j) && j.length && Array.isArray(j[0])) return makeDb(name, j.map((r: any[]) => r.map(cell)), scope);
  if (j && typeof j === "object" && !Array.isArray(j)) {
    const keys = Object.keys(j);
    if (keys.length && keys.every((k) => Array.isArray(j[k]))) {
      const n = Math.max(...keys.map((k) => j[k].length));
      return makeDb(name, [keys, ...Array.from({ length: n }, (_, i) => keys.map((k) => cell(j[k][i])))], scope);
    }
    return makeDb(name, [keys, keys.map((k) => cell(j[k]))], scope); // tek kayıt
  }
  throw new Error("JSON biçimi tanınmadı");
}

export function dbToJson(d: DbTable): string {
  const cols = d.rows[0] || [];
  return JSON.stringify({ aw: "db", version: 1, name: d.name, rec: d.rec, columns: cols, records: d.rows.slice(1).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? ""]))), rows: d.rows.slice(1).map((r) => cols.map((_, i) => r[i] ?? "")) }, null, 2);
}

export function dbToCsv(d: DbTable): string {
  const q = (v: string) => (/[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return "﻿" + d.rows.map((r) => r.map(q).join(";")).join("\r\n");
}

/** Kayıt listesinde gösterilecek kısa başlık: ilk iki dolu hücre. */
export const recLabel = (r: string[] | undefined) => (r || []).filter((c) => c && c.trim()).slice(0, 2).join(" — ").slice(0, 80) || "(boş kayıt)";

export interface ValChange { o?: string; n: string }
/** Belgedeki eski değer metinlerini yenisiyle değiştirir (kayıt değişince bilgiler güncellensin). Değişen yer sayısını döndürür. */
export function replaceInDoc(e: any, changesIn: ValChange[]): number {
  const changes = changesIn.filter((c) => c.o && c.o.length >= 3 && c.o !== c.n && !c.o.includes("\n") && !c.n.includes("\n"));
  if (!e || !changes.length) return 0;
  const tr = e.state.tr;
  const found: { from: number; to: number; n: string }[] = [];
  e.state.doc.descendants((nd: any, pos: number) => {
    if (!nd.isText) return;
    for (const c of changes) { let i = nd.text.indexOf(c.o!); while (i >= 0) { found.push({ from: pos + i, to: pos + i + c.o!.length, n: c.n }); i = nd.text.indexOf(c.o!, i + c.o!.length); } }
  });
  found.sort((a, b) => b.from - a.from).forEach((f) => tr.insertText(f.n, f.from, f.to));
  if (found.length) e.view.dispatch(tr);
  return found.length;
}
