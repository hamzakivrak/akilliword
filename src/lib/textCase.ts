/** Büyük/küçük harf dönüşümleri (Türkçe kurallı: i→İ, ı→I). */
export type CaseMode = "upper" | "lower" | "title" | "sentence";
export const upperTr = (s: string) => s.toLocaleUpperCase("tr");
export const lowerTr = (s: string) => s.toLocaleLowerCase("tr");

/** `st.atStart`: bir önceki metin cümle sonuyla bitti (cümle düzeni için). Durum metin boyunca taşınır. */
export function convertCase(text: string, mode: CaseMode, st: { atStart: boolean } = { atStart: true }): string {
  if (mode === "upper") return upperTr(text);
  if (mode === "lower") return lowerTr(text);
  let out = "";
  if (mode === "title") {
    let prevLetter = false;
    for (const ch of text) {
      const isL = /[\p{L}\p{N}]/u.test(ch) || (ch === "'" || ch === "’") && prevLetter;
      out += /\p{L}/u.test(ch) ? (prevLetter ? lowerTr(ch) : upperTr(ch)) : ch;
      prevLetter = isL;
    }
    return out;
  }
  for (const ch of text) {
    if (/\p{L}/u.test(ch)) { out += st.atStart ? upperTr(ch) : lowerTr(ch); st.atStart = false; }
    else { out += ch; if (/[.!?…]/.test(ch)) st.atStart = true; else if (/\p{N}/u.test(ch)) st.atStart = false; }
  }
  return out;
}

/** Metnin büyük/küçük harf örüntüsü: yalnızca güçlü durumlar döner. */
export function detectCase(text: string): "upper" | "title" | null {
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length < 2) return null;
  if (!/\p{Ll}/u.test(text)) return "upper";
  const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length >= 2 && words.every((w) => { const l = (w.match(/\p{L}/u) || [""])[0]; return l === upperTr(l) && l !== lowerTr(l) && !/\p{Lu}/u.test(w.slice(w.search(/\p{L}/u) + 1)); })) return "title";
  return null;
}
