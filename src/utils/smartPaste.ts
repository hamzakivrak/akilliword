import { PasteMode } from "../types";

/**
 * PDF/Web kaynaklarından kopyalanan metindeki cümle ortası satır kırılmalarını birleştirir.
 */
export function normalizeBrokenLineBreaks(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const paragraphs: string[] = [];
  let current = "";

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (current) {
        paragraphs.push(current.trim());
        current = "";
      }
      continue;
    }
    // Tire ile bölünmüş kelimeyi birleştir
    if (current.endsWith("-")) {
      current = current.slice(0, -1) + line;
    } else if (current && !/[.!?:;"]$/.test(current)) {
      current += " " + line;
    } else {
      if (current) paragraphs.push(current.trim());
      current = line;
    }
  }
  if (current) paragraphs.push(current.trim());
  return paragraphs.join("\n\n");
}

/**
 * HTML içeriğinden kaynak biçimlendirmeyi temizleyip sadece yapısal etiketleri bırakır.
 */
export function stripToCleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("*").forEach((el) => {
    el.removeAttribute("style");
    el.removeAttribute("class");
    el.removeAttribute("face");
    el.removeAttribute("size");
    el.removeAttribute("color");
  });
  return doc.body.innerHTML;
}

export function processPasteContent(
  plainText: string,
  htmlText: string,
  mode: PasteMode
): { html?: string; text?: string } {
  if (mode === "source" && htmlText) {
    return { html: htmlText };
  }
  if (mode === "plain") {
    return { text: plainText };
  }
  // "adapt" modu: bozuk satır sonlarını düzelt, aktif belge stiline uyarla
  if (htmlText && htmlText.includes("<table")) {
    return { html: stripToCleanHtml(htmlText) };
  }
  const normalized = normalizeBrokenLineBreaks(plainText || "");
  const html = normalized
    .split("\n\n")
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`)
    .join("");
  return { html };
}

/**
 * Excel'den kopyalanan TSV (Tab-Separated Values) verisini HTML tablosuna çevirir.
 */
export function tsvToHtmlTable(tsv: string): string | null {
  const rows = tsv.trim().split(/\r?\n/).map((r) => r.split("\t"));
  if (rows.length < 1 || rows[0].length < 2) return null;
  const trs = rows
    .map((cells, rIdx) => {
      const tag = rIdx === 0 ? "th" : "td";
      const tds = cells.map((c) => `<${tag}><p>${c.replace(/</g, "&lt;")}</p></${tag}>`).join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return `<table><tbody>${trs}</tbody></table>`;
}
