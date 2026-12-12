import JSZip from "jszip";
import { kid, kids, parseXml, textOf } from "./xml";

/** xlsx / csv / tsv dosyasını satır dizisine çevirir (ilk satır başlık). */
export async function readTableFile(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) return readXlsx(await file.arrayBuffer());
  const txt = await file.text();
  const delim = name.endsWith(".tsv") || (txt.split("\n")[0].match(/\t/g) || []).length > (txt.split("\n")[0].match(/[;,]/g) || []).length ? "\t" : txt.split("\n")[0].includes(";") ? ";" : ",";
  return parseDelimited(txt, delim);
}

export function parseDelimited(txt: string, d: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) {
      if (c === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === d) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && txt[i + 1] === "\n") i++; row.push(cur); cur = ""; rows.push(row); row = []; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const colIdx = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/[0-9]/g, "")) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
};

async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buf);
  const shared: string[] = [];
  const ss = zip.file("xl/sharedStrings.xml");
  if (ss) for (const si of kids(parseXml(await ss.async("string")), "si")) shared.push(textOf(si));
  const sheetName = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheetName) return [];
  const sheet = parseXml(await zip.file(sheetName)!.async("string"));
  const out: string[][] = [];
  for (const r of kids(kid(sheet, "sheetData"), "row")) {
    const row: string[] = [];
    for (const c of kids(r, "c")) {
      const i = colIdx(c.attrs.r || "A1");
      let v = "";
      if (c.attrs.t === "s") v = shared[parseInt(textOf(kid(c, "v")), 10)] ?? "";
      else if (c.attrs.t === "inlineStr") v = textOf(kid(c, "is"));
      else v = textOf(kid(c, "v"));
      row[i] = v;
    }
    out.push(Array.from(row, (x) => (x ?? "").replace(/[​-‍﻿]/g, "").trim()));
  }
  return out.filter((r) => r.some((c) => c));
}

export const headerToKey = (h: string) => "@@" + h.trim().replace(/\s+/g, "_");
