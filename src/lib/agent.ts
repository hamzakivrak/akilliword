import type { TextStylePreset } from "../types";

/**
 * Yapay zekâ komut ajanı: kullanıcının Türkçe komutunu JSON işlem planına çevirtir,
 * planı önizletir ve TEK bir geri alınabilir işlemle belgeye uygular.
 * Tablo ve listeler programın kendi düğümleriyle (tablo/orderedList/bulletList) üretilir.
 */

export type Target =
  | string
  | {
      scope?: "selection" | "cursor" | "document";
      index?: number;
      indexes?: number[];
      range?: [number, number];
      heading?: string; // başlık metni: o başlığın bölümü
      withHeading?: boolean;
      contains?: string;
      notAlign?: string;
      kind?: "paragraph" | "heading" | "list" | "table";
    };

export interface AgentOp {
  op: string;
  target?: Target;
  [k: string]: any;
}
export interface AgentPlan {
  summary: string;
  ops: AgentOp[];
}

interface Entry {
  idx: number;
  pos: number;
  node: any;
  kind: "paragraph" | "heading" | "list" | "table";
  inTable: boolean;
}

const isTextblock = (n: any) => n.type.name === "paragraph" || n.type.name === "heading";

function listEntries(doc: any): Entry[] {
  const out: Entry[] = [];
  let idx = 0;
  doc.descendants((node: any, pos: number) => {
    if (node.type.name === "table") {
      out.push({ idx: ++idx, pos, node, kind: "table", inTable: false });
      return false;
    }
    if (isTextblock(node)) {
      const $p = doc.resolve(pos);
      let inList = false;
      for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === "listItem") inList = true;
      out.push({ idx: ++idx, pos, node, kind: inList ? "list" : node.type.name === "heading" ? "heading" : "paragraph", inTable: false });
      return false;
    }
    return true;
  });
  return out;
}

export function buildAgentPrompt(editor: any, instruction: string, presets: TextStylePreset[]): string {
  const { state } = editor;
  const entries = listEntries(state.doc);
  const sel = state.selection;
  const cursorEntry = entries.find((e) => sel.from >= e.pos && sel.from <= e.pos + e.node.nodeSize);
  const lines: string[] = [];
  let used = 0;
  for (const e of entries) {
    const al = e.node.attrs?.textAlign || "-";
    const txt = e.kind === "table" ? `[TABLO ${e.node.childCount}x${e.node.firstChild?.childCount || 0}] ${e.node.textContent.slice(0, 40)}` : e.node.textContent.slice(0, 70).replace(/\s+/g, " ");
    const lvl = e.kind === "heading" ? ` h${e.node.attrs.level}` : "";
    const line = `[${e.idx}] ${e.kind}${lvl} hiza:${al} "${txt}"`;
    used += line.length;
    if (used > 14000) { lines.push("… (belge devamı kısaltıldı)"); break; }
    lines.push(line);
  }
  const selText = sel.empty ? "" : state.doc.textBetween(sel.from, sel.to, "\n").slice(0, 800);
  return `Sen bir kelime işlemci için komut yürüten ajansın. Kullanıcının komutunu, aşağıdaki işlem sözlüğüyle JSON plana çevir.
SADECE JSON ver (açıklama, markdown, kod bloğu yok): {"summary":"yapılacakların kısa Türkçe özeti","ops":[...]}

HEDEF (target): "selection" | "cursor" | "document" | {"index":N} | {"indexes":[..]} | {"range":[a,b]} | {"heading":"başlık metni","withHeading":false} | {"contains":"metin"} ; ek süzgeçler: "notAlign":"justify" (şu hizada OLMAYANLAR), "kind":"paragraph"|"heading"|"list"|"table".
  Hedef verilmezse seçim, seçim yoksa imlecin paragrafı kullanılır. "index" numaraları aşağıdaki belge özetindeki [N] numaralarıdır.
İŞLEMLER:
- {"op":"style","target":..,"name":"stil adı"}  (stil adı listeden seçilir)
- {"op":"align","target":..,"value":"left|center|right|justify"}
- {"op":"format","target":..,"bold":true,"italic":..,"underline":..,"strike":..,"size":"12pt","font":"Arial","color":"#rrggbb"}  (false = kaldır)
- {"op":"lineHeight","target":..,"value":"1.5"} {"op":"spaceBefore|spaceAfter","target":..,"value":6 (pt)} {"op":"indent","target":..,"value":1.25 (cm, soldan)} {"op":"firstLine","target":..,"value":1 (cm)}
- {"op":"insert","where":"after|before|start|end|cursor|sectionEnd","target":..,"replace":false,"content":[İÇERİK,...]}
   replace:true ise hedef bloklar silinir ve yerine içerik konur (ör. metni tabloya/listeye dönüştürmek).
- {"op":"replace","target":..,"find":"eski","text":"yeni"} (find yoksa hedef paragrafın tüm metni değişir; **kalın** ve *italik* işareti kullanılabilir)
- {"op":"delete","target":..}
- {"op":"list","target":..,"kind":"bullets|numbered","style":"decimal|upper-alpha|lower-alpha|upper-roman|lower-roman|disc|circle|square|dash","start":1}  (mevcut paragrafları listeye çevirir)
- {"op":"listStyle","target":..,"style":"..","start":1}  (mevcut listenin stilini değiştirir)
- {"op":"tableFormat","target":{"index":N}|"cursor", ...TABLO_BİÇİMİ}
- {"op":"toc","where":..,"target":..,"maxLevel":3}  {"op":"pageBreak","where":..,"target":..}  {"op":"footnote","text":"dipnot metni"} (imleç/seçim sonuna)
- {"op":"unsupported","reason":".."}  (öne getir/arkaya gönder, bölüm sonu gibi desteklenmeyenler için)
İÇERİK öğeleri: "düz metin" | {"type":"paragraph","text":"..","align":".."} | {"type":"heading","level":1-3,"text":".."} |
  {"type":"bullets"|"numbered","style":"..","start":1,"items":["a",{"text":"b","children":{"type":"numbered","style":"decimal","items":["b1","b2"]}}]} |
  {"type":"table","rows":[["h1","h2"],["a","b"]],"header":true, ...TABLO_BİÇİMİ} | {"type":"pageBreak"} | {"type":"toc","maxLevel":3}
TABLO_BİÇİMİ (hepsi isteğe bağlı): "borders":"all|none|horizontal|vertical|outer|inner" (horizontal = yalnız satır çizgileri), "borderWidth":px, "borderStyle":"solid|dashed|dotted|double", "borderColor":"#000000", "headerBg":"#e5e7eb", "colWidths":[px,..], "autofit":"content|window|equal", "colAlign":["left","center",..], "textDir":"tb|bt", "textDirTarget":"header|all|firstColumn" (tb = yukarıdan aşağı dikey metin, bt = aşağıdan yukarı).
Her sayısal tablo içeriğini kullanıcının verdiği metinden çıkar; uydurma. Madde işaretli/numaralı liste istenirse mutlaka "bullets"/"numbered" kullan, metne elle "1." veya "-" yazma.

STİLLER: ${presets.map((p) => p.name).join(", ") || "(yok)"}
İMLEÇ: ${cursorEntry ? "[" + cursorEntry.idx + "]" : "yok"} ; SEÇİLİ METİN: ${selText ? '"' + selText + '"' : "yok"}
BELGE ÖZETİ:
${lines.join("\n") || "(boş belge)"}

KULLANICI KOMUTU: ${instruction}`;
}

export function parsePlan(text: string): AgentPlan {
  let t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("Yapay zekâ geçerli bir plan döndürmedi.");
  t = t.slice(a, b + 1);
  const j = JSON.parse(t);
  if (!Array.isArray(j.ops)) throw new Error("Planda işlem listesi yok.");
  return { summary: String(j.summary || ""), ops: j.ops };
}

const OP_LABEL: Record<string, string> = {
  style: "Stil uygula", align: "Hizala", format: "Biçimlendir", lineHeight: "Satır aralığı", spaceBefore: "Paragraf öncesi boşluk", spaceAfter: "Paragraf sonrası boşluk",
  indent: "Girinti", firstLine: "İlk satır girintisi", insert: "Ekle", replace: "Metni değiştir", delete: "Sil", list: "Listeye çevir", listStyle: "Liste stilini değiştir",
  tableFormat: "Tablo biçimi", toc: "İçindekiler", pageBreak: "Sayfa sonu", footnote: "Dipnot", unsupported: "Desteklenmiyor",
};
export function describeOp(o: AgentOp): string {
  const t = typeof o.target === "string" ? o.target : o.target ? JSON.stringify(o.target) : "seçim/imleç";
  const extra = o.name || o.value || o.style || o.kind || o.reason || (o.content ? o.content.map((c: any) => (typeof c === "string" ? "metin" : c.type)).join(", ") : "") || "";
  return `${OP_LABEL[o.op] || o.op} → ${t}${extra ? " · " + String(extra).slice(0, 80) : ""}`;
}

// ---------------- uygulama ----------------

const inlineNodes = (schema: any, text: string): any[] => {
  const out: any[] = [];
  const parts = String(text ?? "").split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/);
  for (const p of parts) {
    if (!p) continue;
    let marks: any[] = [];
    let t = p;
    if (/^\*\*[^*]+\*\*$/.test(p)) { t = p.slice(2, -2); marks = [schema.marks.bold.create()]; }
    else if (/^\*[^*]+\*$/.test(p)) { t = p.slice(1, -1); marks = [schema.marks.italic.create()]; }
    const lines = t.split("\n");
    lines.forEach((ln, i) => {
      if (i > 0) out.push(schema.nodes.hardBreak.create());
      if (ln) out.push(schema.text(ln, marks));
    });
  }
  return out;
};

interface TableSpec {
  rows?: string[][];
  header?: boolean;
  borders?: string;
  borderWidth?: number;
  borderStyle?: string;
  borderColor?: string;
  headerBg?: string;
  colWidths?: number[];
  autofit?: string;
  colAlign?: string[];
  textDir?: string;
  textDirTarget?: string;
}

function cellBorders(spec: TableSpec, r: number, c: number, R: number, C: number) {
  const mode = spec.borders || "all";
  const line = `${spec.borderWidth ?? 1}px ${spec.borderStyle || "solid"} ${spec.borderColor || "#000000"}`;
  const none = "none";
  let top = none, bottom = none, left = none, right = none;
  switch (mode) {
    case "none": break;
    case "horizontal": top = bottom = line; break;
    case "vertical": left = right = line; break;
    case "outer": if (r === 0) top = line; if (r === R - 1) bottom = line; if (c === 0) left = line; if (c === C - 1) right = line; break;
    case "inner": if (r > 0) top = line; if (r < R - 1) bottom = line; if (c > 0) left = line; if (c < C - 1) right = line; break;
    default: top = bottom = left = right = line;
  }
  return { top, bottom, left, right };
}

function colWidthsFor(spec: TableSpec, rows: string[][], C: number, contentW: number): number[] {
  if (spec.colWidths && spec.colWidths.length === C && spec.colWidths.every((w) => w > 0)) return spec.colWidths.map((w) => Math.round(w));
  if (spec.autofit === "content") {
    const raw = Array.from({ length: C }, (_, c) => Math.max(40, Math.min(420, Math.max(...rows.map((r) => String(r[c] ?? "").split("\n").reduce((m, l) => Math.max(m, l.length), 0))) * 8 + 20)));
    const sum = raw.reduce((a, b) => a + b, 0);
    const k = sum > contentW ? contentW / sum : 1;
    return raw.map((w) => Math.round(w * k));
  }
  return Array.from({ length: C }, () => Math.floor(contentW / C));
}

function buildTable(schema: any, spec: TableSpec, contentW: number): any {
  const rows = (spec.rows || [[""]]).map((r) => r.map((x) => String(x ?? "")));
  const R = rows.length;
  const C = Math.max(1, ...rows.map((r) => r.length));
  const widths = colWidthsFor(spec, rows, C, contentW);
  const header = spec.header !== false && R > 1;
  const trs = rows.map((row, r) => {
    const cells = Array.from({ length: C }, (_, c) => {
      const txt = row[c] ?? "";
      const isHead = header && r === 0;
      const align = spec.colAlign?.[c];
      const paras = (txt ? txt.split(/\n/) : [""]).map((ln) => schema.nodes.paragraph.create(align ? { textAlign: align } : {}, inlineNodes(schema, isHead ? ln : ln)));
      const dirApplies = spec.textDir && (spec.textDirTarget === "all" || (spec.textDirTarget === "firstColumn" ? c === 0 : (spec.textDirTarget || "header") === "header" ? isHead : false));
      const attrs: any = {
        colwidth: [widths[c]],
        borders: cellBorders(spec, r, c, R, C),
        ...(isHead && spec.headerBg ? { background: spec.headerBg } : {}),
        ...(dirApplies ? { textDir: spec.textDir } : {}),
      };
      return (isHead ? schema.nodes.tableHeader : schema.nodes.tableCell).create(attrs, paras);
    });
    return schema.nodes.tableRow.create(null, cells);
  });
  return schema.nodes.table.create(null, trs);
}

function buildList(schema: any, item: any): any {
  const bullets = item.type === "bullets";
  const mk = (it: any): any => {
    const text = typeof it === "string" ? it : it?.text ?? "";
    const kids = [schema.nodes.paragraph.create(null, inlineNodes(schema, text))];
    const ch = typeof it === "object" && it ? it.children : null;
    if (ch) for (const c of Array.isArray(ch) ? ch : [ch]) kids.push(buildList(schema, c));
    return schema.nodes.listItem.create(null, kids);
  };
  const items = (item.items || []).map(mk);
  const attrs: any = { listStyle: item.style || (bullets ? "disc" : "decimal") };
  if (!bullets && item.start) attrs.start = Number(item.start);
  return (bullets ? schema.nodes.bulletList : schema.nodes.orderedList).create(attrs, items.length ? items : [mk("")]);
}

function buildContent(schema: any, content: any[], contentW: number): any[] {
  const out: any[] = [];
  for (const c of content || []) {
    if (typeof c === "string") out.push(schema.nodes.paragraph.create(null, inlineNodes(schema, c)));
    else if (c.type === "paragraph") out.push(schema.nodes.paragraph.create(c.align ? { textAlign: c.align } : null, inlineNodes(schema, c.text || "")));
    else if (c.type === "heading") out.push(schema.nodes.heading.create({ level: Math.min(6, Math.max(1, c.level || 1)), ...(c.align ? { textAlign: c.align } : {}) }, inlineNodes(schema, c.text || "")));
    else if (c.type === "bullets" || c.type === "numbered") out.push(buildList(schema, c));
    else if (c.type === "table") out.push(buildTable(schema, c, contentW));
    else if (c.type === "pageBreak" && schema.nodes.pageBreak) out.push(schema.nodes.pageBreak.create());
    else if (c.type === "toc" && schema.nodes.toc) out.push(schema.nodes.toc.create({ maxLevel: c.maxLevel || 3 }));
  }
  return out;
}

const fuzzy = (s: string) => s.toLowerCase().replace(/[ıİ]/g, "i").replace(/[^a-z0-9ğüşöç]/gi, "");
function findPreset(presets: TextStylePreset[], name: string): TextStylePreset | undefined {
  const q = fuzzy(name || "");
  return presets.find((p) => fuzzy(p.name) === q) || presets.find((p) => fuzzy(p.name).includes(q) || q.includes(fuzzy(p.name)));
}

export function applyPlan(editor: any, ops: AgentOp[], presets: TextStylePreset[], contentW: number): { applied: number; notes: string[] } {
  const orig = editor.state;
  const schema = orig.schema;
  const tr = orig.tr;
  const notes: string[] = [];
  let applied = 0;
  const entries = listEntries(orig.doc);
  const sel = orig.selection;

  const mapPos = (p: number) => tr.mapping.map(p, 1);
  const liveNode = (e: { pos: number; node: any }) => {
    const p = mapPos(e.pos);
    const n = tr.doc.nodeAt(p);
    return n && n.type === e.node.type ? { pos: p, node: n } : null;
  };

  const resolve = (target: Target | undefined): Entry[] => {
    let t: any = target;
    if (t === undefined || t === null) t = sel.empty ? "cursor" : "selection";
    if (typeof t === "string") t = { scope: t };
    let res: Entry[] = [];
    if (t.index !== undefined) res = entries.filter((e) => e.idx === Number(t.index));
    else if (t.indexes) res = entries.filter((e) => t.indexes.includes(e.idx));
    else if (t.range) res = entries.filter((e) => e.idx >= t.range[0] && e.idx <= t.range[1]);
    else if (t.heading) {
      const q = fuzzy(t.heading);
      const hi = entries.findIndex((e) => e.kind === "heading" && fuzzy(e.node.textContent).includes(q));
      if (hi >= 0) {
        const lvl = entries[hi].node.attrs.level;
        let end = entries.length;
        for (let k = hi + 1; k < entries.length; k++) if (entries[k].kind === "heading" && entries[k].node.attrs.level <= lvl) { end = k; break; }
        res = entries.slice(t.withHeading ? hi : hi + 1, end);
      }
    } else if (t.contains) {
      const q = String(t.contains).toLowerCase();
      res = entries.filter((e) => e.node.textContent.toLowerCase().includes(q));
    } else if (t.scope === "document") res = entries.filter((e) => e.kind !== "table");
    else if (t.scope === "selection" && !sel.empty) {
      const seen: Entry[] = [];
      orig.doc.nodesBetween(sel.from, sel.to, (node: any, pos: number) => {
        if (isTextblock(node)) { const e = entries.find((x) => x.pos === pos); seen.push(e || { idx: -1, pos, node, kind: "paragraph", inTable: true }); return false; }
        return true;
      });
      res = seen;
    } else {
      const $f = sel.$from;
      for (let d = $f.depth; d > 0; d--) {
        const n = $f.node(d);
        if (isTextblock(n)) { const pos = $f.before(d); res = [entries.find((x) => x.pos === pos) || { idx: -1, pos, node: n, kind: "paragraph", inTable: true }]; break; }
      }
      if (!res.length && sel.node?.type?.name === "table") res = entries.filter((e) => e.pos === sel.from);
    }
    if (t.notAlign) res = res.filter((e) => (e.node.attrs?.textAlign || "left") !== t.notAlign);
    if (t.kind) res = res.filter((e) => e.kind === t.kind);
    return res;
  };

  const textRange = (e: Entry, useSel: boolean): [number, number] | null => {
    const l = liveNode(e);
    if (!l) return null;
    if (useSel && !sel.empty) return [Math.max(mapPos(sel.from), l.pos + 1), Math.min(mapPos(sel.to), l.pos + l.node.nodeSize - 1)];
    return [l.pos + 1, l.pos + l.node.nodeSize - 1];
  };
  const isSel = (o: AgentOp) => (o.target === undefined || o.target === "selection") && !sel.empty;

  const mergeTextStyle = (from: number, to: number, patch: Record<string, any>) => {
    if (to <= from) return;
    const mt = schema.marks.textStyle;
    tr.doc.nodesBetween(from, to, (n: any, pos: number) => {
      if (!n.isText) return true;
      const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize);
      const old = n.marks.find((m: any) => m.type === mt)?.attrs || {};
      tr.addMark(a, b, mt.create({ ...old, ...patch }));
      return true;
    });
  };
  const toggleMark = (from: number, to: number, name: string, on: boolean) => {
    const mt = schema.marks[name];
    if (!mt || to <= from) return;
    if (on) tr.addMark(from, to, mt.create());
    else tr.removeMark(from, to, mt);
  };
  const setAttrs = (e: Entry, patch: Record<string, any>) => {
    const l = liveNode(e);
    if (l) tr.setNodeMarkup(l.pos, undefined, { ...l.node.attrs, ...patch });
  };
  const insertAt = (pos: number, nodes: any[]) => {
    tr.insert(pos, nodes);
  };

  for (const op of ops) {
    try {
      const T = () => resolve(op.target);
      switch (op.op) {
        case "style": {
          const p = findPreset(presets, op.name);
          if (!p) { notes.push(`Stil bulunamadı: ${op.name}`); break; }
          if (p.block === "bullet" || p.block === "ordered") { notes.push(`"${p.name}" liste stili: "list" işlemi kullanılmalı.`); break; }
          for (const e of T()) {
            const l = liveNode(e);
            if (!l) continue;
            const lvl = p.block === "h1" ? 1 : p.block === "h2" ? 2 : p.block === "h3" ? 3 : 0;
            const attrs: any = { ...l.node.attrs };
            if (lvl) attrs.level = lvl;
            if (p.align) attrs.textAlign = p.align; else if (p.block === "paragraph") attrs.textAlign = null;
            if (p.lineHeight !== undefined || p.block === "paragraph") attrs.lineHeight = p.lineHeight ? String(p.lineHeight) : null;
            if (p.firstLine !== undefined || p.block === "paragraph") attrs.firstLine = p.firstLine || null;
            tr.setNodeMarkup(l.pos, lvl ? schema.nodes.heading : p.block === "paragraph" ? schema.nodes.paragraph : undefined, attrs);
            const a = l.pos + 1, b = l.pos + l.node.nodeSize - 1;
            const hasInline = p.fontFamily || p.fontSize || p.color || p.bold !== undefined || p.italic !== undefined || p.underline !== undefined;
            if (p.block === "paragraph" && !hasInline) tr.removeMark(a, b);
            const ts: any = {};
            if (p.fontFamily) ts.fontFamily = `"${p.fontFamily}"`;
            if (p.fontSize) ts.fontSize = p.fontSize;
            if (p.color) ts.color = p.color;
            if (Object.keys(ts).length) mergeTextStyle(a, b, ts);
            if (p.bold !== undefined) toggleMark(a, b, "bold", !!p.bold);
            if (p.italic !== undefined) toggleMark(a, b, "italic", !!p.italic);
            if (p.underline !== undefined) toggleMark(a, b, "underline", !!p.underline);
            applied++;
          }
          break;
        }
        case "align":
          for (const e of T()) { setAttrs(e, { textAlign: op.value }); applied++; }
          break;
        case "lineHeight": for (const e of T()) { setAttrs(e, { lineHeight: String(op.value) }); applied++; } break;
        case "spaceBefore": for (const e of T()) { setAttrs(e, { spaceBefore: Number(op.value) }); applied++; } break;
        case "spaceAfter": for (const e of T()) { setAttrs(e, { spaceAfter: Number(op.value) }); applied++; } break;
        case "indent": for (const e of T()) { setAttrs(e, { indent: Number(op.value) || null }); applied++; } break;
        case "firstLine": for (const e of T()) { setAttrs(e, { firstLine: Number(op.value) || null }); applied++; } break;
        case "format": {
          const useSel = isSel(op);
          for (const e of T()) {
            const r = textRange(e, useSel);
            if (!r) continue;
            for (const k of ["bold", "italic", "underline", "strike"]) if (op[k] !== undefined) toggleMark(r[0], r[1], k, !!op[k]);
            const ts: any = {};
            if (op.size) ts.fontSize = String(op.size).match(/pt|px/) ? op.size : op.size + "pt";
            if (op.font) ts.fontFamily = `"${op.font}"`;
            if (op.color) ts.color = op.color;
            if (Object.keys(ts).length) mergeTextStyle(r[0], r[1], ts);
            applied++;
          }
          break;
        }
        case "replace": {
          for (const e of T().slice().reverse()) {
            const l = liveNode(e);
            if (!l) continue;
            if (op.find) {
              const hits: { from: number; to: number }[] = [];
              l.node.descendants((n: any, off: number) => {
                if (!n.isText) return;
                let i = n.text.indexOf(op.find);
                while (i >= 0) { hits.push({ from: l.pos + 1 + off + i, to: l.pos + 1 + off + i + op.find.length }); i = n.text.indexOf(op.find, i + op.find.length); }
              });
              hits.reverse().forEach((h) => tr.replaceWith(h.from, h.to, inlineNodes(schema, op.text ?? "")));
              if (hits.length) applied++;
            } else {
              tr.replaceWith(l.pos + 1, l.pos + l.node.nodeSize - 1, inlineNodes(schema, op.text ?? ""));
              applied++;
            }
          }
          break;
        }
        case "delete": {
          for (const e of T().slice().reverse()) {
            const l = liveNode(e);
            if (l) { tr.delete(l.pos, l.pos + l.node.nodeSize); applied++; }
          }
          break;
        }
        case "insert":
        case "toc":
        case "pageBreak": {
          const content = op.op === "insert" ? buildContent(schema, op.content || [], contentW) : buildContent(schema, [op.op === "toc" ? { type: "toc", maxLevel: op.maxLevel } : { type: "pageBreak" }], contentW);
          if (!content.length) { notes.push("Eklenecek içerik boş."); break; }
          const where = op.where || (op.op === "insert" && op.replace ? "after" : "cursor");
          const ents = where === "start" || where === "end" ? [] : T();
          let pos: number;
          if (op.replace && ents.length) {
            const lives = ents.map(liveNode).filter(Boolean) as { pos: number; node: any }[];
            if (!lives.length) break;
            const first = lives[0].pos;
            for (const l of lives.slice().reverse()) tr.delete(l.pos, l.pos + l.node.nodeSize);
            pos = first;
          } else if (where === "start") pos = 0;
          else if (where === "end") pos = tr.doc.content.size;
          else {
            const lives = ents.map(liveNode).filter(Boolean) as { pos: number; node: any }[];
            if (!lives.length) { notes.push("Ekleme yeri bulunamadı."); break; }
            if (where === "before") pos = lives[0].pos;
            else { const last = lives[lives.length - 1]; pos = last.pos + last.node.nodeSize; }
          }
          insertAt(pos, content);
          applied++;
          break;
        }
        case "list": {
          const ents = T().map((e) => ({ e, l: liveNode(e) })).filter((x) => x.l && !x.e.inTable && x.e.kind !== "list" && x.e.kind !== "table") as { e: Entry; l: { pos: number; node: any } }[];
          // ardışık olanları gruplayıp her grubu tek liste yap (sondan başa)
          const groups: typeof ents[] = [];
          for (const x of ents) {
            const g = groups[groups.length - 1];
            const prev = g?.[g.length - 1];
            if (g && prev.l.pos + prev.l.node.nodeSize === x.l.pos) g.push(x); else groups.push([x]);
          }
          for (const g of groups.reverse()) {
            const bullets = op.kind === "bullets";
            const items = g.map((x) => schema.nodes.listItem.create(null, [schema.nodes.paragraph.create({ ...x.l.node.attrs, textAlign: x.l.node.attrs.textAlign ?? null }, x.l.node.content)]));
            const attrs: any = { listStyle: op.style || (bullets ? "disc" : "decimal") };
            if (!bullets && op.start) attrs.start = Number(op.start);
            const list = (bullets ? schema.nodes.bulletList : schema.nodes.orderedList).create(attrs, items);
            const from = g[0].l.pos, to = g[g.length - 1].l.pos + g[g.length - 1].l.node.nodeSize;
            tr.replaceWith(from, to, list);
            applied++;
          }
          break;
        }
        case "listStyle": {
          for (const e of T()) {
            const l = liveNode(e);
            if (!l) continue;
            const $p = tr.doc.resolve(l.pos);
            for (let d = $p.depth; d > 0; d--) {
              const n = $p.node(d);
              if (n.type.name === "orderedList" || n.type.name === "bulletList") {
                tr.setNodeMarkup($p.before(d), undefined, { ...n.attrs, listStyle: op.style || n.attrs.listStyle, ...(op.start ? { start: Number(op.start) } : {}) });
                applied++;
                break;
              }
            }
          }
          break;
        }
        case "tableFormat": {
          let tblEntries: { pos: number; node: any }[] = [];
          const t: any = op.target;
          if (t && typeof t === "object" && t.index !== undefined) tblEntries = entries.filter((e) => e.idx === Number(t.index) && e.kind === "table").map(liveNode).filter(Boolean) as any;
          else {
            const $f = tr.doc.resolve(mapPos(sel.from));
            for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === "table") { tblEntries = [{ pos: $f.before(d), node: $f.node(d) }]; break; }
          }
          for (const te of tblEntries) {
            const R = te.node.childCount;
            const C = Math.max(...Array.from({ length: R }, (_, r) => te.node.child(r).childCount));
            const rows: string[][] = Array.from({ length: R }, (_, r) => Array.from({ length: te.node.child(r).childCount }, (_, c) => te.node.child(r).child(c).textContent));
            const spec = op as unknown as TableSpec;
            const widths = colWidthsFor(spec, rows, C, contentW);
            let rowPos = te.pos + 1;
            for (let r = 0; r < R; r++) {
              const row = te.node.child(r);
              let cellPos = rowPos + 1;
              for (let c = 0; c < row.childCount; c++) {
                const cell = row.child(c);
                const isHead = cell.type.name === "tableHeader";
                const patch: any = {};
                if (op.borders || op.borderWidth || op.borderStyle || op.borderColor) patch.borders = cellBorders(spec, r, c, R, C);
                if (op.headerBg && (isHead || r === 0)) patch.background = op.headerBg;
                if (op.colWidths || op.autofit) patch.colwidth = [widths[c]];
                if (op.textDir) {
                  const tg = op.textDirTarget || "header";
                  if (tg === "all" || (tg === "firstColumn" && c === 0) || (tg === "header" && r === 0)) patch.textDir = op.textDir === "none" ? null : op.textDir;
                }
                tr.setNodeMarkup(cellPos, undefined, { ...cell.attrs, ...patch });
                if (op.colAlign?.[c]) {
                  let pp = cellPos + 1;
                  cell.forEach((child: any) => { if (isTextblock(child)) tr.setNodeMarkup(pp, undefined, { ...child.attrs, textAlign: op.colAlign[c] }); pp += child.nodeSize; });
                }
                cellPos += cell.nodeSize;
              }
              rowPos += row.nodeSize;
            }
            applied++;
          }
          break;
        }
        case "footnote": {
          if (!schema.nodes.footnote) { notes.push("Dipnot desteği yok."); break; }
          tr.insert(mapPos(sel.to), schema.nodes.footnote.create({ text: String(op.text || "") }));
          applied++;
          break;
        }
        case "unsupported":
          notes.push(String(op.reason || "Desteklenmeyen işlem"));
          break;
        default:
          notes.push(`Bilinmeyen işlem: ${op.op}`);
      }
    } catch (err: any) {
      notes.push(`${op.op} uygulanamadı: ${err?.message || err}`);
    }
  }
  // belge sonu tablo/liste ile bitiyorsa imleç için boş paragraf
  const last = tr.doc.lastChild;
  if (last && (last.type.name === "table")) tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
  if (tr.docChanged) editor.view.dispatch(tr.scrollIntoView());
  return { applied, notes };
}
