/** Çok küçük, bağımlılıksız XML ayrıştırıcı (OOXML okumak için yeterli). */
export interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: (XNode | string)[];
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, g: string) => {
    if (g[0] === "#") {
      const code = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    return ENT[g] ?? m;
  });
}

export function parseXml(src: string): XNode {
  const root: XNode = { name: "#root", attrs: {}, children: [] };
  const stack: XNode[] = [root];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      const tail = src.slice(i);
      if (tail.trim()) stack[stack.length - 1].children.push(decode(tail));
      break;
    }
    if (lt > i) {
      const text = src.slice(i, lt);
      // boşluk-only metinler yalnızca xml:space="preserve" bağlamında anlamlı; yine de saklıyoruz
      if (text.length) stack[stack.length - 1].children.push(decode(text));
    }
    if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt + 9);
      const txt = src.slice(lt + 9, e < 0 ? n : e);
      stack[stack.length - 1].children.push(txt);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith("<?", lt) || src.startsWith("<!", lt)) {
      const e = src.indexOf(">", lt + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }
    // etiket sonu (tırnak içindeki '>' karakterlerine dikkat)
    let j = lt + 1;
    let quote = "";
    while (j < n) {
      const c = src[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
      j++;
    }
    const inner = src.slice(lt + 1, j);
    i = j + 1;
    if (inner[0] === "/") {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClose = inner.endsWith("/");
    const body = selfClose ? inner.slice(0, -1) : inner;
    const sp = body.search(/\s/);
    const name = sp < 0 ? body : body.slice(0, sp);
    const attrs: Record<string, string> = {};
    if (sp >= 0) {
      const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let m: RegExpExecArray | null;
      const rest = body.slice(sp);
      while ((m = re.exec(rest))) attrs[m[1]] = decode(m[3] ?? m[4] ?? "");
    }
    const node: XNode = { name, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root.children.find((c): c is XNode => typeof c !== "string") || root;
}

export const kids = (n: XNode | undefined, name?: string): XNode[] =>
  n ? (n.children.filter((c) => typeof c !== "string" && (!name || c.name === name)) as XNode[]) : [];
export const kid = (n: XNode | undefined, name: string): XNode | undefined => kids(n, name)[0];
export const attr = (n: XNode | undefined, name: string): string | undefined => (n ? n.attrs[name] : undefined);
export function textOf(n: XNode | undefined): string {
  if (!n) return "";
  return n.children.map((c) => (typeof c === "string" ? c : textOf(c))).join("");
}
/** Yol: "w:tblPr/w:tblW" */
export function path(n: XNode | undefined, p: string): XNode | undefined {
  let cur = n;
  for (const seg of p.split("/")) {
    cur = kid(cur, seg);
    if (!cur) return undefined;
  }
  return cur;
}
