/** Word'de "tek" satır aralığı = yazı tipinin doğal satır yüksekliği (em cinsinden). */
export function naturalLH(font: string | null | undefined): number {
  const f = (font || "").toLowerCase();
  if (/calibri|carlito/.test(f)) return 1.22;
  if (/cambria|caladea/.test(f)) return 1.172;
  if (/verdana/.test(f)) return 1.215;
  if (/tahoma/.test(f)) return 1.207;
  if (/courier/.test(f)) return 1.133;
  if (/segoe/.test(f)) return 1.33;
  if (/georgia/.test(f)) return 1.136;
  if (/aptos/.test(f)) return 1.28;
  if (/garamond/.test(f)) return 1.125;
  return 1.149; // Times New Roman, Arial, Liberation
}

/**
 * Word'de satır yüksekliğini yalnız o satırdaki yazılar belirler; HTML'de ise paragrafın kendi puntosu da (strut) katılır.
 * 12 pt temel puntolu belgede 9 pt'lik satırların açılmasını önlemek için paragrafın puntosu içindeki en küçük yazıya eşitlenir.
 */
export function strutStyle(node: any, base = 0): string {
  let min = Infinity, plain = false, font: string | null = null, any = false, mixed = false;
  node.forEach((c: any) => {
    if (c.type.name === "hardBreak") return;
    if (!c.isText) { if (c.type.name !== "image") plain = true; return; }
    any = true;
    const m = c.marks.find((x: any) => x.type.name === "textStyle");
    const v = m?.attrs.fontSize ? parseFloat(m.attrs.fontSize) * (/px$/.test(m.attrs.fontSize) ? 0.75 : 1) : NaN;
    if (v > 0) min = Math.min(min, v); else plain = true;
    const ff = m?.attrs.fontFamily || "";
    if (font === null) font = ff; else if (font !== ff) mixed = true;
  });
  const out: string[] = [];
  if (!any && !plain && node.attrs.markSize) out.push(`font-size:${node.attrs.markSize}pt`);
  else if (any && min < Infinity && (!plain || (base && min < base))) out.push(`font-size:${min}pt`);
  if (font && !mixed) out.push(`--lhf:${naturalLH(font)}`);
  return out.join(";");
}
