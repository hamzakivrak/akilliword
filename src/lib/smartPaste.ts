/** Akıllı yapıştırma: PDF/web kaynaklı metinlerdeki bozuk satır sonlarını birleştirir. */

const LIST_START = /^\s*(?:\d+(?:\.\d+)*[.)]|[a-zA-ZçğıöşüÇĞİÖŞÜ][.)]|[•·▪■●○◦\-–—*]|\(\d+\)|[IVXivx]+[.)])\s+/;
const SENTENCE_END = /[.!?…:;»")\]]$/;

function isHeadingLike(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 80) return false;
  const letters = t.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü]/g, "");
  if (letters.length < 3) return false;
  const upper = letters.replace(/[^A-ZÇĞİÖŞÜ]/g, "").length;
  return upper / letters.length > 0.85 && !SENTENCE_END.test(t);
}

/** Satırları paragraflara birleştirir. */
export function joinBrokenLines(raw: string): string[] {
  const text = raw.replace(/\r\n?/g, "\n").replace(/ /g, " ").replace(/[​﻿]/g, "");
  const lines = text.split("\n");
  const paras: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur.trim()) paras.push(cur.trim());
    cur = "";
  };

  // satır uzunluğu dağılımı: çoğu satır benzer uzunlukta ise "sabit genişlikli kopya" kabul edilir
  const lens = lines.map((l) => l.trim().length).filter((n) => n > 0);
  const maxLen = lens.length ? Math.max(...lens) : 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[ \t]+/g, " ").trim();
    if (!line) {
      flush();
      continue;
    }
    if (LIST_START.test(line) || isHeadingLike(line)) {
      flush();
      cur = line;
      // başlık/madde tek başına kalabilir; devam satırı varsa aşağıda birleşir
      if (isHeadingLike(line)) flush();
      continue;
    }
    if (!cur) {
      cur = line;
      continue;
    }
    const prev = cur;
    const nextStartsLower = /^[a-zçğıöşü(]/.test(line);
    const prevLooksFull = prev.length >= Math.min(40, maxLen * 0.6);
    const prevEnds = SENTENCE_END.test(prev);
    if (/[a-zçğıöşü]-$/.test(prev) && nextStartsLower) {
      cur = prev.slice(0, -1) + line; // satır sonu tire: kelimeyi birleştir
    } else if (!prevEnds || (prevLooksFull && nextStartsLower)) {
      cur = prev + " " + line;
    } else if (prevEnds && prevLooksFull && !LIST_START.test(line) && maxLen > 0 && prev.length > maxLen * 0.85) {
      // cümle bitmiş ama satır sonuna kadar dolmuş: büyük olasılıkla aynı paragrafın devamı
      cur = prev + " " + line;
    } else {
      flush();
      cur = line;
    }
  }
  flush();
  return paras;
}

export function normalizePlain(raw: string): string[] {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/ /g, " "));
}

export interface PastedTable {
  rows: { text: string; colspan: number; rowspan: number; header: boolean; numeric: boolean; bg?: string; bold?: boolean }[][];
}

/** Excel/Word/web HTML tablosunu sade bir yapıya çevirir. */
export function parseHtmlTable(html: string): PastedTable | null {
  if (!/<table[\s>]/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return null;
  const rows: PastedTable["rows"] = [];
  table.querySelectorAll("tr").forEach((tr, ri) => {
    const cells: PastedTable["rows"][number] = [];
    tr.querySelectorAll("th,td").forEach((td) => {
      const el = td as HTMLElement;
      const text = (el.innerText || el.textContent || "").replace(/ /g, " ").replace(/\s*\n\s*/g, " ").trim();
      const style = el.getAttribute("style") || "";
      const bgm = style.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{3,6}|rgb[a]?\([^)]*\))/i) || (el.getAttribute("bgcolor") ? [, el.getAttribute("bgcolor")!] : null);
      const bold = /font-weight\s*:\s*(bold|[6-9]00)/i.test(style) || !!el.querySelector("b,strong");
      const numeric = /^[-+]?[\d.,\s%₺$€]+$/.test(text) && /\d/.test(text);
      cells.push({
        text,
        colspan: Math.max(1, parseInt(el.getAttribute("colspan") || "1", 10) || 1),
        rowspan: Math.max(1, parseInt(el.getAttribute("rowspan") || "1", 10) || 1),
        header: el.tagName === "TH",
        numeric,
        bg: bgm && bgm[1] && !/^(#fff(fff)?|white|transparent)$/i.test(bgm[1]) ? bgm[1] : undefined,
        bold,
      });
    });
    if (cells.length) rows.push(cells);
    void ri;
  });
  return rows.length ? { rows } : null;
}

export function isOfficeHtml(html: string): boolean {
  return /urn:schemas-microsoft-com|class="?Mso|mso-|<o:p>/i.test(html);
}
