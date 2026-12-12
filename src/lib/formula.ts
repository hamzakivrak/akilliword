/**
 * Tablo formül motoru (eval/Function kullanmadan).
 * Desteklenen: =TOPLA(UST) =TOPLA(SOL) =ORTALAMA(A1:A5) =SAY(...) =MIN(...) =MAX(...) =CARPIM(...)
 * =YUVARLA(x;n) =MUTLAK(x) ve hücre başvurulu dört işlem: =(A2+B2)*1,2
 * İngilizce karşılıkları: SUM AVERAGE COUNT PRODUCT ROUND ABS, ABOVE LEFT RIGHT BELOW.
 */

export function parseNumber(raw: string): number | null {
  let s = (raw || "").replace(/[\s ₺$€£%]|TL/gi, "");
  if (!s) return null;
  if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^[-+]?\d+,\d+$/.test(s)) s = s.replace(",", ".");
  else if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "#HATA";
  const r = Math.round(n * 1e6) / 1e6;
  return r.toLocaleString("tr-TR", { maximumFractionDigits: 2, useGrouping: false });
}

export function colLabel(i: number): string {
  let s = "";
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

function colIndex(label: string): number {
  let n = 0;
  for (const ch of label) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function norm(name: string): string {
  return name
    .toLocaleUpperCase("tr-TR")
    .replace(/Ç/g, "C")
    .replace(/Ş/g, "S")
    .replace(/Ğ/g, "G")
    .replace(/İ|I/g, "I")
    .replace(/Ö/g, "O")
    .replace(/Ü/g, "U");
}

type Tok =
  | { t: "num"; v: number }
  | { t: "id"; v: string }
  | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || ((c === "," || c === ".") && /[0-9]/.test(src[i + 1] || ""))) {
      let j = i;
      while (j < src.length && /[0-9.,]/.test(src[j])) {
        // ";" ayırıcı kullanıldığı için "," ondalık kabul edilir
        j++;
      }
      const n = parseFloat(src.slice(i, j).replace(",", "."));
      out.push({ t: "num", v: n });
      i = j;
      continue;
    }
    if (/[A-Za-zÇĞİÖŞÜçğıöşü_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-zÇĞİÖŞÜçğıöşü_0-9]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if ("+-*/^():;".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
      continue;
    }
    throw new Error("Geçersiz karakter");
  }
  return out;
}

export interface FormulaContext {
  grid: string[][]; // hücre metinleri (satır-sütun)
  row: number;
  col: number;
}

type Val = number | number[];

function cellNum(ctx: FormulaContext, r: number, c: number): number | null {
  const v = ctx.grid[r]?.[c];
  if (v === undefined) return null;
  return parseNumber(v);
}

function rangeVals(ctx: FormulaContext, r1: number, c1: number, r2: number, c2: number): number[] {
  const out: number[] = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++)
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
      if (r === ctx.row && c === ctx.col) continue;
      const n = cellNum(ctx, r, c);
      if (n !== null) out.push(n);
    }
  return out;
}

function directional(ctx: FormulaContext, word: string): number[] | null {
  const w = norm(word);
  const rows = ctx.grid.length;
  const cols = ctx.grid[ctx.row]?.length ?? 0;
  const out: number[] = [];
  const push = (r: number, c: number) => {
    const n = cellNum(ctx, r, c);
    if (n !== null) out.push(n);
  };
  if (w === "UST" || w === "ABOVE") for (let r = 0; r < ctx.row; r++) push(r, ctx.col);
  else if (w === "ALT" || w === "BELOW") for (let r = ctx.row + 1; r < rows; r++) push(r, ctx.col);
  else if (w === "SOL" || w === "LEFT") for (let c = 0; c < ctx.col; c++) push(ctx.row, c);
  else if (w === "SAG" || w === "RIGHT") for (let c = ctx.col + 1; c < cols; c++) push(ctx.row, c);
  else return null;
  return out;
}

const FUNCS: Record<string, (a: number[], extra?: number) => number> = {
  TOPLA: (a) => a.reduce((x, y) => x + y, 0),
  SUM: (a) => a.reduce((x, y) => x + y, 0),
  ORTALAMA: (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0),
  AVERAGE: (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0),
  SAY: (a) => a.length,
  COUNT: (a) => a.length,
  MIN: (a) => (a.length ? Math.min(...a) : 0),
  MAX: (a) => (a.length ? Math.max(...a) : 0),
  CARPIM: (a) => a.reduce((x, y) => x * y, 1),
  PRODUCT: (a) => a.reduce((x, y) => x * y, 1),
};

class Parser {
  private p = 0;
  constructor(private toks: Tok[], private ctx: FormulaContext) {}

  private peek(): Tok | undefined {
    return this.toks[this.p];
  }
  private eatOp(v: string): boolean {
    const t = this.peek();
    if (t && t.t === "op" && t.v === v) {
      this.p++;
      return true;
    }
    return false;
  }

  parse(): number {
    const v = this.expr();
    if (this.p < this.toks.length) throw new Error("Beklenmeyen ifade");
    return this.scalar(v);
  }

  private scalar(v: Val): number {
    if (Array.isArray(v)) return v.reduce((a, b) => a + b, 0);
    return v;
  }

  private expr(): Val {
    let v = this.term();
    for (;;) {
      if (this.eatOp("+")) v = this.scalar(v) + this.scalar(this.term());
      else if (this.eatOp("-")) v = this.scalar(v) - this.scalar(this.term());
      else return v;
    }
  }

  private term(): Val {
    let v = this.power();
    for (;;) {
      if (this.eatOp("*")) v = this.scalar(v) * this.scalar(this.power());
      else if (this.eatOp("/")) {
        const d = this.scalar(this.power());
        if (d === 0) throw new Error("Sıfıra bölme");
        v = this.scalar(v) / d;
      } else return v;
    }
  }

  private power(): Val {
    const base = this.unary();
    if (this.eatOp("^")) return Math.pow(this.scalar(base), this.scalar(this.power()));
    return base;
  }

  private unary(): Val {
    if (this.eatOp("-")) return -this.scalar(this.unary());
    if (this.eatOp("+")) return this.scalar(this.unary());
    return this.atom();
  }

  private atom(): Val {
    const t = this.peek();
    if (!t) throw new Error("Eksik ifade");
    if (t.t === "num") {
      this.p++;
      return t.v;
    }
    if (t.t === "op" && t.v === "(") {
      this.p++;
      const v = this.expr();
      if (!this.eatOp(")")) throw new Error("Parantez kapanmadı");
      return v;
    }
    if (t.t === "id") {
      this.p++;
      const next = this.peek();
      if (next && next.t === "op" && next.v === "(") {
        this.p++;
        return this.call(t.v);
      }
      return this.ref(t.v);
    }
    throw new Error("Beklenmeyen simge");
  }

  private ref(id: string): Val {
    const m = id.toUpperCase().match(/^([A-Z]{1,2})(\d{1,4})$/);
    if (!m) throw new Error("Bilinmeyen başvuru");
    const c = colIndex(m[1]);
    const r = parseInt(m[2], 10) - 1;
    // Aralık: A1:B3
    if (this.eatOp(":")) {
      const t2 = this.peek();
      if (!t2 || t2.t !== "id") throw new Error("Aralık hatalı");
      this.p++;
      const m2 = t2.v.toUpperCase().match(/^([A-Z]{1,2})(\d{1,4})$/);
      if (!m2) throw new Error("Aralık hatalı");
      return rangeVals(this.ctx, r, c, parseInt(m2[2], 10) - 1, colIndex(m2[1]));
    }
    return cellNum(this.ctx, r, c) ?? 0;
  }

  private call(name: string): Val {
    const fn = norm(name);
    // YUVARLA(x;n) ve MUTLAK(x) ayrı ele alınır
    if (fn === "YUVARLA" || fn === "ROUND") {
      const x = this.scalar(this.expr());
      let n = 0;
      if (this.eatOp(";") || this.eatOp(":")) n = this.scalar(this.expr());
      if (!this.eatOp(")")) throw new Error("Parantez kapanmadı");
      const f = Math.pow(10, n);
      return Math.round(x * f) / f;
    }
    if (fn === "MUTLAK" || fn === "ABS") {
      const x = this.scalar(this.expr());
      if (!this.eatOp(")")) throw new Error("Parantez kapanmadı");
      return Math.abs(x);
    }
    const f = FUNCS[fn];
    if (!f) throw new Error("Bilinmeyen işlev");
    const values: number[] = [];
    if (!this.eatOp(")")) {
      for (;;) {
        const t = this.peek();
        const dir = t && t.t === "id" ? directional(this.ctx, t.v) : null;
        if (t && t.t === "id" && dir) {
          this.p++;
          values.push(...dir);
        } else {
          const v = this.expr();
          if (Array.isArray(v)) values.push(...v);
          else values.push(v);
        }
        if (this.eatOp(";")) continue;
        if (this.eatOp(")")) break;
        throw new Error("Parantez kapanmadı");
      }
    }
    return f(values);
  }
}

export type FormulaResult = { ok: true; value: number; text: string } | { ok: false; text: string };

export function evaluateFormula(formula: string, ctx: FormulaContext): FormulaResult {
  const src = formula.trim().replace(/^=/, "");
  if (!src) return { ok: false, text: "#HATA" };
  try {
    const value = new Parser(tokenize(src), ctx).parse();
    if (!Number.isFinite(value)) return { ok: false, text: "#HATA" };
    return { ok: true, value, text: formatNumber(value) };
  } catch {
    return { ok: false, text: "#HATA" };
  }
}

/** Koşullu kural değerlendirme (hem editör hem dışa aktarma için). */
export function ruleMatches(op: string, ruleValue: number, n: number): boolean {
  switch (op) {
    case "<":
      return n < ruleValue;
    case "<=":
      return n <= ruleValue;
    case ">":
      return n > ruleValue;
    case ">=":
      return n >= ruleValue;
    case "=":
      return n === ruleValue;
    case "!=":
      return n !== ruleValue;
    default:
      return false;
  }
}
