/** Başlık numaralandırma: gösterim (CSS sayaçları) ile dışa aktarma/içindekiler aynı kuralı kullanır. */
export type HeadNumStyle = "legal" | "outline" | "simple";

export const HEAD_NUM_STYLES: { id: HeadNumStyle; label: string; sample: [string, string, string] }[] = [
  { id: "legal", label: "1. / 1.1 / 1.1.1", sample: ["1.", "1.1", "1.1.1"] },
  { id: "outline", label: "I. / A. / 1.", sample: ["I.", "A.", "1."] },
  { id: "simple", label: "1. / a) / i)", sample: ["1.", "a)", "i)"] },
];

const roman = (n: number, upper: boolean) => {
  const t: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let s = "";
  for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
  return upper ? s.toUpperCase() : s;
};
const alpha = (n: number, upper: boolean) => { const c = String.fromCharCode(96 + ((n - 1) % 26) + 1); return upper ? c.toUpperCase() : c; };

/** Sayaçları ilerletir ve başlığın numara metnini döndürür (ör. "1.2", "II."). level 1..3 dışı numaralanmaz. */
export function nextHeadNumber(counters: number[], level: number, style: string): string {
  if (level < 1 || level > 3) return "";
  counters[level - 1] = (counters[level - 1] || 0) + 1;
  for (let i = level; i < 3; i++) counters[i] = 0;
  const c = counters;
  if (style === "outline") return level === 1 ? roman(c[0], true) + "." : level === 2 ? alpha(c[1], true) + "." : c[2] + ".";
  if (style === "simple") return level === 1 ? c[0] + "." : level === 2 ? alpha(c[1], false) + ")" : roman(c[2], false) + ")";
  return level === 1 ? c[0] + "." : level === 2 ? c[0] + "." + c[1] : c[0] + "." + c[1] + "." + c[2];
}
