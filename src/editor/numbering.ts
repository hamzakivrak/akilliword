import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** Word numaralandırması: madde/başlık düğümünde saklanır, etiket belge sırasına göre canlı hesaplanır. */
export interface NumInfo {
  id: string; // aynı numaralandırma (sayaç) kimliği
  lvl: number;
  texts: string[]; // düzeylerin metni: "%1.%2."
  fmts: string[]; // düzeylerin biçimi (decimal, lowerLetter…)
  starts: number[];
  first: number; // ilk satır farkı (px); asılı girintide negatif
  gap: number; // numara + sekme için ayrılan genişlik (px)
  left?: number; // düzeyin sol girintisi (px)
  b?: boolean;
  i?: boolean;
  sz?: number;
  color?: string;
  bullet?: string;
}

const roman = (n: number) => {
  const t: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let o = "";
  for (const [v, s] of t) while (n >= v) { o += s; n -= v; }
  return o;
};
// Word harf dizisi: a…z, aa, bb…
const alpha = (n: number) => (n < 1 ? "" : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1));
export function fmtNum(n: number, f: string): string {
  switch (f) {
    case "lowerLetter": return alpha(n);
    case "upperLetter": return alpha(n).toUpperCase();
    case "lowerRoman": return roman(n).toLowerCase();
    case "upperRoman": return roman(n);
    case "decimalZero": return n < 10 ? "0" + n : String(n);
    case "none": return "";
    default: return String(n);
  }
}

export function nextLabel(counters: Record<string, (number | undefined)[]>, I: NumInfo, lvl = I.lvl): string {
  const c = (counters[I.id] ||= []);
  c[lvl] = c[lvl] === undefined ? I.starts[lvl] ?? 1 : (c[lvl] as number) + 1;
  c.length = lvl + 1;
  if (I.bullet) return I.bullet;
  return (I.texts[lvl] || `%${lvl + 1}.`).replace(/%(\d)/g, (_, d) => {
    const k = Number(d) - 1;
    if (c[k] === undefined) c[k] = I.starts[k] ?? 1;
    return fmtNum(c[k] as number, I.fmts[k] || "decimal");
  });
}

const key = new PluginKey<DecorationSet>("awNumbering");
function build(doc: any): DecorationSet {
  const out: Decoration[] = [];
  const counters: Record<string, (number | undefined)[]> = {};
  const deco = (n: any, pos: number, I: NumInfo, list: boolean, lvl = I.lvl) => {
    const label = nextLabel(counters, I, lvl);
    const st = [`--ng:${I.gap}px`, `--nw:${I.b ? 700 : 400}`, `--ni:${I.i ? "italic" : "normal"}`];
    if (I.sz) st.push(`--ns:${I.sz}pt`);
    if (I.color) st.push(`--nc:${I.color}`);
    if (list) st.push(`text-indent:${I.first}px !important`);
    out.push(Decoration.node(pos, pos + n.nodeSize, { class: "aw-num", "data-lbl": label, style: st.join(";") }));
  };
  // düzey: madde sekmeyle içeri/dışarı alındığında bulunduğu listeye göre güncellenir
  const list = (l: any, lp: number, parent: { id: string; lvl: number } | null) => {
    let prev: { id: string; lvl: number } | null = null;
    l.forEach((it: any, off: number) => {
      const ip = lp + 1 + off;
      const I: NumInfo | null = it.attrs.num;
      let cur: { id: string; lvl: number } | null = null;
      if (I) {
        const lvl = prev && prev.id === I.id ? prev.lvl : parent && parent.id === I.id && !l.attrs.exactIndent ? parent.lvl + 1 : I.lvl;
        cur = { id: I.id, lvl };
        if (it.firstChild?.isTextblock) deco(it.firstChild, ip + 1, I, true, lvl);
      }
      prev = cur;
      it.forEach((c: any, o: number) => { if (c.type.name === "bulletList" || c.type.name === "orderedList") list(c, ip + 1 + o, cur); });
    });
  };
  doc.descendants((n: any, pos: number) => {
    if (n.isTextblock) {
      if (n.type.name === "heading" && n.attrs.num) deco(n, pos, n.attrs.num, false);
      return false;
    }
    return n.type.name !== "bulletList" && n.type.name !== "orderedList" ? true : (list(n, pos, null), false);
  });
  return DecorationSet.create(doc, out);
}

export const WordNumbering = Extension.create({
  name: "wordNumbering",
  addGlobalAttributes() {
    return [{
      types: ["listItem", "heading"],
      attributes: {
        num: {
          default: null,
          parseHTML: (el: HTMLElement) => { try { return JSON.parse(el.getAttribute("data-wnum") || "null"); } catch { return null; } },
          renderHTML: (a: any) => (a.num ? { "data-wnum": JSON.stringify(a.num) } : {}),
        },
      },
    }];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: { init: (_, s) => build(s.doc), apply: (tr, v) => (tr.docChanged ? build(tr.doc) : v) },
        props: { decorations: (s) => key.getState(s) },
      }),
    ];
  },
});
