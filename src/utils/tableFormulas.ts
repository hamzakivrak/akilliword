/**
 * Tablo hücrelerindeki =TOPLA(...), =SUM(...), =ORTALAMA(...), =AVERAGE(...), =SAY(...), =COUNT(...)
 * ve basit dört işlem formüllerini değerlendirir.
 */
export function evaluateTableFormulas(containerEl: HTMLElement): number {
  let updated = 0;
  const tables = containerEl.querySelectorAll("table");

  tables.forEach((table) => {
    const rows = Array.from(table.querySelectorAll("tr"));
    const numericGrid: number[][] = rows.map((tr) =>
      Array.from(tr.querySelectorAll("td, th")).map((cell) => {
        const raw = (cell.textContent || "").trim().replace(/,/g, ".");
        const num = parseFloat(raw);
        return Number.isFinite(num) ? num : NaN;
      })
    );

    rows.forEach((tr, rIdx) => {
      const cells = Array.from(tr.querySelectorAll("td, th"));
      cells.forEach((cell, cIdx) => {
        const text = (cell.textContent || "").trim();
        if (!text.startsWith("=")) return;

        const expr = text.slice(1).toUpperCase().trim();
        let result: number | null = null;

        // Sütundaki üst hücreleri topla/ortala/say: =TOPLA(UST) veya =SUM(ABOVE)
        const aboveValues = numericGrid
          .slice(0, rIdx)
          .map((row) => row[cIdx])
          .filter((v) => !Number.isNaN(v));

        // Satırdaki sol hücreleri topla: =TOPLA(SOL) veya =SUM(LEFT)
        const leftValues = numericGrid[rIdx]
          .slice(0, cIdx)
          .filter((v) => !Number.isNaN(v));

        if (expr === "TOPLA(UST)" || expr === "SUM(ABOVE)") {
          result = aboveValues.reduce((a, b) => a + b, 0);
        } else if (expr === "TOPLA(SOL)" || expr === "SUM(LEFT)") {
          result = leftValues.reduce((a, b) => a + b, 0);
        } else if (expr === "ORTALAMA(UST)" || expr === "AVERAGE(ABOVE)") {
          result = aboveValues.length ? aboveValues.reduce((a, b) => a + b, 0) / aboveValues.length : 0;
        } else if (expr === "SAY(UST)" || expr === "COUNT(ABOVE)") {
          result = aboveValues.length;
        } else if (/^[0-9.+\-*/()\s]+$/.test(expr)) {
          try {
            // Güvenli basit aritmetik
            result = Function(`"use strict"; return (${expr})`)();
          } catch {
            result = null;
          }
        }

        if (result !== null && Number.isFinite(result)) {
          cell.setAttribute("data-formula", text);
          cell.textContent = Number.isInteger(result) ? String(result) : result.toFixed(2);
          if (result < 0) {
            (cell as HTMLElement).style.color = "#dc2626";
            (cell as HTMLElement).style.fontWeight = "600";
          }
          updated++;
        }
      });
    });
  });

  return updated;
}

/**
 * Tablo sütun başlıklarını ve değerlerini keyword ile çağrılabilir hale getirir.
 */
export function extractTableColumns(html: string): Record<string, string[]> {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const result: Record<string, string[]> = {};
  doc.querySelectorAll("table").forEach((table) => {
    const rows = Array.from(table.querySelectorAll("tr"));
    if (rows.length < 2) return;
    const headers = Array.from(rows[0].querySelectorAll("th, td")).map((c) =>
      (c.textContent || "").trim().toLowerCase().replace(/\s+/g, "_")
    );
    headers.forEach((h, colIdx) => {
      if (!h) return;
      const vals: string[] = [];
      for (let r = 1; r < rows.length; r++) {
        const cell = rows[r].querySelectorAll("td, th")[colIdx];
        if (cell) vals.push((cell.textContent || "").trim());
      }
      result[h] = vals;
    });
  });
  return result;
}
