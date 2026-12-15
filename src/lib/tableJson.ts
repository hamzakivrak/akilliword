/** Markdown / sekmeli metin tablosu → TipTap tablo JSON'u. */
const clean = (s: string) => s.trim().replace(/\*\*(.+?)\*\*/g, "$1").replace(/`/g, "").replace(/<br\s*\/?>/gi, " ");

export function parseTextTable(lines: string[]): string[][] | null {
  const ls = lines.map((l) => l.trimEnd()).filter((l) => l.trim());
  if (ls.length < 2) return null;
  if (ls.every((l) => l.includes("|"))) {
    const rows = ls.filter((l) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)).map((l) => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(clean));
    if (rows.length >= 2 && rows[0].length >= 2) return rows;
  }
  if (ls.length >= 2 && ls.every((l) => l.includes("\t"))) return ls.map((l) => l.split("\t").map(clean));
  return null;
}

const isNum = (s: string) => /^[-+%₺$€]?\s?[\d.,]+\s?%?$/.test(s.trim()) && /\d/.test(s);

export function tableJson(rows: string[][], header = true): any {
  const w = Math.max(...rows.map((r) => r.length));
  return {
    type: "table",
    content: rows.map((r, ri) => ({
      type: "tableRow",
      content: Array.from({ length: w }, (_, ci) => {
        const t = r[ci] ?? "";
        const para: any = { type: "paragraph", attrs: { textAlign: ci > 0 && ri > 0 && isNum(t) ? "right" : null } };
        if (t) para.content = [{ type: "text", text: t, ...(header && ri === 0 ? { marks: [{ type: "bold" }] } : {}) }];
        return { type: header && ri === 0 ? "tableHeader" : "tableCell", content: [para] };
      }),
    })),
  };
}
