import { Extension } from "@tiptap/core";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import { Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { TableMap } from "@tiptap/pm/tables";
import { evaluateFormula, parseNumber, ruleMatches } from "../lib/formula";
import type { CondRule } from "../types";

const attrOf = (name: string, attr: string) => ({
  default: null,
  parseHTML: (el: HTMLElement) => el.getAttribute(attr),
  renderHTML: (a: any) => (a[name] !== null && a[name] !== undefined && a[name] !== "" ? { [attr]: a[name] } : {}),
});

const cellAttrs = () => ({
  background: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-bg") || el.style.backgroundColor || null,
    renderHTML: (a: any) => (a.background ? { "data-bg": a.background, style: `background-color:${a.background}` } : {}),
  },
  vAlign: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-valign"),
    renderHTML: (a: any) => (a.vAlign ? { "data-valign": a.vAlign, style: `vertical-align:${a.vAlign}` } : {}),
  },
  borderWidth: {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const v = el.getAttribute("data-bw");
      return v === null ? null : Number(v);
    },
    renderHTML: (a: any) =>
      a.borderWidth === null || a.borderWidth === undefined
        ? {}
        : { "data-bw": a.borderWidth, style: Number(a.borderWidth) <= 0 ? "border-style:none" : `border-width:${a.borderWidth}px` },
  },
  borderColor: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-bc"),
    renderHTML: (a: any) => (a.borderColor ? { "data-bc": a.borderColor, style: `border-color:${a.borderColor}` } : {}),
  },
  borders: {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const v = el.getAttribute("data-borders");
      try {
        return v ? JSON.parse(v) : null;
      } catch {
        return null;
      }
    },
    renderHTML: (a: any) => {
      const b = a.borders;
      if (!b) return {};
      const st = ["top", "right", "bottom", "left"].map((k) => `border-${k}:${b[k] || "none"}`).join(";");
      return { "data-borders": JSON.stringify(b), style: st };
    },
  },
  textDir: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-tdir"),
    renderHTML: (a: any) => (a.textDir === "tb" ? { "data-tdir": "tb", style: "writing-mode:vertical-rl" } : a.textDir === "bt" ? { "data-tdir": "bt", style: "writing-mode:vertical-rl;transform:none;text-orientation:mixed" } : {}),
  },
  padding: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-padding"),
    renderHTML: (a: any) => (a.padding ? { "data-padding": a.padding, style: `padding:${a.padding}` } : {}),
  },
  formula: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-formula"),
    renderHTML: (a: any) => (a.formula ? { "data-formula": a.formula, title: "Formül: " + a.formula } : {}),
  },
  keyword: attrOf("keyword", "data-keyword"),
  keywordScope: attrOf("keywordScope", "data-kscope"),
});

export const AwTable = Table.extend({
  addAttributes() {
    return {
      ...(this as any).parent?.(),
      align: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-talign"), renderHTML: (a: any) => (a.align ? { "data-talign": a.align } : {}) },
      indent: { default: null, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-tindent")) || null, renderHTML: (a: any) => (a.indent ? { "data-tindent": a.indent } : {}) },
      // sep: bu tablo üstündeki bitişik tablodan AYRILMIŞ (sütunlar birlikte hareket etmez)
      // link: bu tablo üstündeki bitişik tabloya BAĞLI (varsayılan: bağımsız)
      link: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-link") ? true : null), renderHTML: (a: any) => (a.link ? { "data-link": "1" } : {}) },
      sep: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-sep") ? true : null), renderHTML: (a: any) => (a.sep ? { "data-sep": "1" } : {}) },
    };
  },
}).configure({ resizable: true, lastColumnResizable: true, cellMinWidth: 10, allowTableNodeSelection: true });
export const AwTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...(this as any).parent?.(),
      height: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const v = el.getAttribute("data-h");
          return v ? Number(v) : null;
        },
        renderHTML: (a: any) => (a.height ? { "data-h": a.height, style: `height:${a.height}px` } : {}),
      },
      cantSplit: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-cs") ? true : null), renderHTML: (a: any) => (a.cantSplit ? { "data-cs": "1" } : {}) },
      exact: { default: null, parseHTML: (el: HTMLElement) => (el.getAttribute("data-hexact") ? true : null), renderHTML: (a: any) => (a.exact ? { "data-hexact": "1" } : {}) },
    };
  },
});
export const AwTableCell = TableCell.extend({
  addAttributes() {
    return { ...(this as any).parent?.(), ...cellAttrs() };
  },
});
export const AwTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...(this as any).parent?.(), ...cellAttrs() };
  },
});

/** Tablo mantığı: formüllerin otomatik yeniden hesabı, anahtar kelime atıflarının eşitlenmesi, koşullu kurallar. */
const logicKey = new PluginKey("awTableLogic");

function cellAncestor(state: any): { pos: number; node: any } | null {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === "tableCell" || n.type.name === "tableHeader") return { pos: $from.before(d), node: n };
  }
  return null;
}

export const TableLogic = Extension.create({
  name: "tableLogic",
  addStorage() {
    return { rules: [] as CondRule[], keywords: [] as { key: string; text: string }[] };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-Enter": () => splitTableHere(this.editor),
      // ilk hücrenin başında Enter: tablonun üstüne paragraf aç (tablo belge başında/başka tablonun altında kalmışsa yeniden ayrılabilsin)
      Enter: () => {
        const { state } = this.editor;
        const sel = state.selection;
        if (!sel.empty || sel.$from.parentOffset !== 0) return false;
        const info = currentTable(state);
        if (!info) return false;
        const $f = sel.$from;
        if ($f.parent.type.name !== "paragraph") return false;
        const cellStart = info.start + 1; // 1. satırın içi
        if ($f.before() !== cellStart + 1) return false; // hücre içindeki ilk paragraf
        const prev = state.doc.resolve(info.pos).nodeBefore;
        if (prev && prev.type.name !== "table") return false;
        this.editor.view.dispatch(state.tr.insert(info.pos, state.schema.nodes.paragraph.create()));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const ext = this;
    const rowKey = new PluginKey("awRowResize");
    const EDGE = 4;
    /** İmleç bir tablonun sol dış çizgisine (ilk sütunun sol kenarı) yakınsa tabloyu bul. */
    const leftEdge = (view: any, ev: MouseEvent): { td: HTMLElement; pos: number; table: any } | null => {
      // hedef td olmayabilir (kenar çizgisi/negatif girintili tablo): noktadaki öğelerden tabloyu bul
      let td: HTMLElement | null = null;
      const els = (document.elementsFromPoint?.(ev.clientX, ev.clientY) || [ev.target]) as HTMLElement[];
      for (const el of els) {
        if (!el || !view.dom.contains(el)) continue;
        const c = el.closest?.("td,th") as HTMLElement | null;
        if (c) { td = c; break; }
        const tb = (el.matches?.("table") ? el : el.closest?.("table")) as HTMLElement | null;
        if (tb) {
          for (const tr of Array.from(tb.querySelectorAll(":scope > tbody > tr, :scope > tr")) as HTMLElement[]) {
            const r = tr.getBoundingClientRect();
            if (ev.clientY >= r.top && ev.clientY <= r.bottom) { td = tr.firstElementChild as HTMLElement; break; }
          }
          if (td) break;
        }
      }
      if (!td || !view.dom.contains(td)) return null;
      const tr = td.parentElement as HTMLElement;
      if (td !== tr.firstElementChild) return null;
      const c = td.getBoundingClientRect();
      if (ev.clientX < c.left - 5 || ev.clientX > c.left + 4) return null;
      const inside = view.posAtDOM(td, 0);
      const $p = view.state.doc.resolve(inside);
      for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === "table") return { td, pos: $p.before(d), table: $p.node(d) };
      return null;
    };
    /** İmleç bir satırın alt çizgisine yakınsa o satırın DOM'unu ve doc konumunu bul. */
    const rowAt = (view: any, ev: MouseEvent): { tr: HTMLElement; pos: number } | null => {
      const t = ev.target as HTMLElement | null;
      const td = t?.closest?.("td,th") as HTMLElement | null;
      if (!td || !view.dom.contains(td)) return null;
      const tr = td.parentElement as HTMLElement;
      const r = tr.getBoundingClientRect();
      if (Math.abs(ev.clientY - r.bottom) > EDGE) return null;
      // sütun çizgisi yakalamasıyla çakışmasın: yatay kenara çok yakınsa sütun işlemi öncelikli
      const c = td.getBoundingClientRect();
      if (Math.abs(ev.clientX - c.left) < EDGE || Math.abs(ev.clientX - c.right) < EDGE) return null;
      const inside = view.posAtDOM(td, 0);
      const $p = view.state.doc.resolve(inside);
      for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === "tableRow") return { tr, pos: $p.before(d) };
      return null;
    };
    return [
      new Plugin({
        key: new PluginKey("awTablePos"),
        props: {
          // tablonun satırdaki (sayfadaki) konumu: sola / ortala / sağa + girinti
          decorations(state: any) {
            const decos: Decoration[] = [];
            state.doc.descendants((n: any, pos: number) => {
              if (n.type.name !== "table") return true;
              const a = n.attrs.align, ind = Number(n.attrs.indent) || 0;
              let st = "";
              if (a === "center") st = "width:fit-content;max-width:100%;margin-left:auto;margin-right:auto";
              else if (a === "right") st = "width:fit-content;max-width:100%;margin-left:auto";
              else if (ind) st = `margin-left:${ind}px`;
              if (st) decos.push(Decoration.node(pos, pos + n.nodeSize, { style: st }));
              return false;
            });
            return decos.length ? DecorationSet.create(state.doc, decos) : null;
          },
        },
      }),
      // tablonun SOL dış çerçevesini tutup sağa/sola kaydırma: tablo konumu (girinti) ve ilk sütun genişliği birlikte değişir
      new Plugin({
        key: new PluginKey("awTableLeftEdge"),
        props: {
          handleDOMEvents: {
            mousemove(view: any, ev: MouseEvent) {
              if (ev.buttons) return false;
              const hit = leftEdge(view, ev);
              if (hit) view.dom.style.cursor = "col-resize";
              else if (view.dom.style.cursor === "col-resize" && !view.dom.querySelector(".resize-cursor")) view.dom.style.cursor = "";
              return false;
            },
            dblclick(view: any, ev: MouseEvent) {
              const hit = leftEdge(view, ev);
              if (!hit) return false;
              ev.preventDefault();
              fitColumnToContent(ext.editor, hit.pos, 0);
              return true;
            },
            mousedown(view: any, ev: MouseEvent) {
              const hit = leftEdge(view, ev);
              if (!hit) return false;
              ev.preventDefault();
              const scale = (() => { const r = view.dom.getBoundingClientRect(); return r.width / ((view.dom as HTMLElement).offsetWidth || r.width) || 1; })();
              const x0 = ev.clientX;
              const w0 = hit.td.getBoundingClientRect().width / scale;
              const tableEl = hit.td.closest("table") as HTMLElement | null;
              const ind0 = Number(hit.table.attrs.indent) || 0;
              let dx = 0;
              const move = (e2: MouseEvent) => {
                dx = Math.round((e2.clientX - x0) / scale);
                dx = Math.min(dx, Math.round(w0 - 24));
                if (tableEl) { tableEl.style.marginLeft = ind0 + dx + "px"; }
                hit.td.style.width = w0 - dx + "px";
              };
              const up = () => {
                window.removeEventListener("mousemove", move, true);
                window.removeEventListener("mouseup", up, true);
                if (tableEl) tableEl.style.marginLeft = "";
                hit.td.style.width = "";
                if (!dx) return;
                const tbl = view.state.doc.nodeAt(hit.pos);
                if (!tbl || tbl.type.name !== "table") return;
                const tr = view.state.tr;
                const map = TableMap.get(tbl);
                const seen = new Set<number>();
                for (let r = 0; r < map.height; r++) {
                  const off = map.map[r * map.width];
                  if (seen.has(off)) continue;
                  seen.add(off);
                  const cell = tbl.nodeAt(off);
                  if (!cell) continue;
                  const cw: number[] = Array.isArray(cell.attrs.colwidth) ? [...cell.attrs.colwidth] : [Math.round(w0)];
                  cw[0] = Math.max(24, Math.round((cw[0] || w0) - dx));
                  tr.setNodeMarkup(hit.pos + 1 + off, undefined, { ...cell.attrs, colwidth: cw });
                }
                tr.setNodeMarkup(hit.pos, undefined, { ...tbl.attrs, indent: ind0 + dx, align: null });
                view.dispatch(tr);
              };
              window.addEventListener("mousemove", move, true);
              window.addEventListener("mouseup", up, true);
              return true;
            },
          },
        },
      }),
      new Plugin({
        key: rowKey,
        props: {
          handleDOMEvents: {
            mousemove(view: any, ev: MouseEvent) {
              if (ev.buttons) return false;
              view.dom.style.cursor = rowAt(view, ev) ? "row-resize" : "";
              return false;
            },
            // satır çizgisine çift tık: yükseklik içeriğe göre en aza iner
            dblclick(view: any, ev: MouseEvent) {
              const hit = rowAt(view, ev);
              if (!hit) return false;
              ev.preventDefault();
              const node = view.state.doc.nodeAt(hit.pos);
              if (node) view.dispatch(view.state.tr.setNodeMarkup(hit.pos, undefined, { ...node.attrs, height: null, exact: null }));
              return true;
            },
            mousedown(view: any, ev: MouseEvent) {
              const hit = rowAt(view, ev);
              if (!hit) return false;
              ev.preventDefault();
              const scale = (() => { const r = view.dom.getBoundingClientRect(); return r.width / ((view.dom as HTMLElement).offsetWidth || r.width) || 1; })();
              const h0 = hit.tr.getBoundingClientRect().height / scale;
              const y0 = ev.clientY;
              let h = h0;
              const move = (e2: MouseEvent) => {
                h = Math.max(14, Math.round(h0 + (e2.clientY - y0) / scale));
                hit.tr.style.height = h + "px";
              };
              const up = () => {
                window.removeEventListener("mousemove", move, true);
                window.removeEventListener("mouseup", up, true);
                const node = view.state.doc.nodeAt(hit.pos);
                if (node) view.dispatch(view.state.tr.setNodeMarkup(hit.pos, undefined, { ...node.attrs, height: h }));
              };
              window.addEventListener("mousemove", move, true);
              window.addEventListener("mouseup", up, true);
              return true;
            },
          },
        },
      }),
      new Plugin({
        key: logicKey,
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null;
          if (trs.every((t) => t.getMeta("aw-formula"))) return null;
          const tr = state.tr;
          const { schema } = state;
          let changed = false;
          const keywords = new Map<string, string>();

          state.doc.descendants((node, pos) => {
            if (node.type.name !== "table") return;
            const grid: string[][] = [];
            const cells: { r: number; c: number; pos: number; node: any; header: boolean }[] = [];
            node.forEach((row, rowOff, r) => {
              const line: string[] = [];
              row.forEach((cell, cellOff, c) => {
                line.push(cell.textContent.trim());
                cells.push({ r, c, pos: pos + 1 + rowOff + 1 + cellOff, node: cell, header: cell.type.name === "tableHeader" });
              });
              grid.push(line);
            });

            const fcells = cells.filter((x) => x.node.attrs.formula);
            const results = new Map<number, string>();
            if (fcells.length) {
              for (let pass = 0; pass < 3; pass++) {
                for (const f of fcells) {
                  const res = evaluateFormula(f.node.attrs.formula, { grid, row: f.r, col: f.c });
                  grid[f.r][f.c] = res.text;
                  results.set(f.pos, res.text);
                }
              }
              for (const f of fcells) {
                const text = results.get(f.pos)!;
                if (f.node.textContent.trim() === text) continue;
                const from = tr.mapping.map(f.pos + 1);
                const to = tr.mapping.map(f.pos + f.node.nodeSize - 1);
                const first = f.node.firstChild;
                const marks = first && first.firstChild ? first.firstChild.marks : [];
                const para = schema.nodes.paragraph.create(first ? first.attrs : null, text ? schema.text(text, marks) : null);
                tr.replaceWith(from, to, para);
                changed = true;
              }
            }

            for (const c of cells) {
              const kw = c.node.attrs.keyword;
              if (!kw) continue;
              if (c.node.attrs.keywordScope === "column") {
                const vals: string[] = [];
                grid.forEach((line, ri) => {
                  const cellInfo = cells.find((x) => x.r === ri && x.c === c.c);
                  if (cellInfo?.header) return;
                  if (line[c.c]) vals.push(line[c.c]);
                });
                keywords.set(kw, vals.join(", "));
              } else keywords.set(kw, grid[c.r][c.c]);
            }
            return false;
          });

          ext.storage.keywords = Array.from(keywords, ([key, text]) => ({ key, text }));

          state.doc.descendants((node, pos) => {
            if (node.type.name === "tableRef") {
              const t = keywords.get(node.attrs.key);
              if (t !== undefined && t !== node.attrs.text) {
                tr.setNodeMarkup(tr.mapping.map(pos), undefined, { ...node.attrs, text: t });
                changed = true;
              }
            }
          });

          if (!changed) return null;
          tr.setMeta("aw-formula", true);
          return tr;
        },
        props: {
          decorations(state) {
            const rules: CondRule[] = ext.storage.rules || [];
            if (!rules.length) return DecorationSet.empty;
            const decos: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
                const n = parseNumber(node.textContent);
                if (n !== null) {
                  const parts: string[] = [];
                  for (const r of rules) {
                    if (!ruleMatches(r.op, r.value, n)) continue;
                    if (r.color) parts.push(`color:${r.color}`);
                    if (r.bg) parts.push(`background-color:${r.bg}`);
                    if (r.bold) parts.push("font-weight:700");
                  }
                  if (parts.length) decos.push(Decoration.node(pos, pos + node.nodeSize, { style: parts.join(";") }));
                }
                return false;
              }
              return true;
            });
            return DecorationSet.create(state.doc, decos);
          },
          handleKeyDown(view, e) {
            if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey) return false;
            const c = cellAncestor(view.state);
            if (!c || c.node.attrs.formula) return false;
            const text = c.node.textContent.trim();
            if (text.length > 1 && text.startsWith("=")) {
              view.dispatch(view.state.tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, formula: text }));
              return true;
            }
            return false;
          },
          handleTextInput(view) {
            const c = cellAncestor(view.state);
            if (c && c.node.attrs.formula) {
              // formül hücresine elle yazılırsa formül kaldırılır (kullanıcı değeri üzerine yazıyor)
              view.dispatch(view.state.tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, formula: null }).setMeta("aw-skip", true));
            }
            return false;
          },
        },
      }),
    ];
  },
});

// ---------------- tablo araçları ----------------

export interface TableInfo {
  pos: number;
  node: any;
  start: number;
  map: TableMap;
}

export function currentTable(state: any): TableInfo | null {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === "table") return { pos: $from.before(d), node: n, start: $from.start(d), map: TableMap.get(n) };
  }
  // tablo düğümü seçiliyse
  const sel: any = state.selection;
  if (sel.node && sel.node.type.name === "table") return { pos: sel.from, node: sel.node, start: sel.from + 1, map: TableMap.get(sel.node) };
  return null;
}

/** Sütun genişliklerini (px) tüm hücrelere uygular. */
export function tableAt(state: any, pos: number): TableInfo | null {
  const node = state.doc.nodeAt(pos);
  return node && node.type.name === "table" ? { pos, node, start: pos + 1, map: TableMap.get(node) } : null;
}

export function applyColWidths(editor: any, widths: (number | null)[] | null, tablePos?: number) {
  const info = tablePos === undefined ? currentTable(editor.state) : tableAt(editor.state, tablePos);
  if (!info) return;
  const tr = editor.state.tr;
  const seen = new Set<number>();
  const { map, start, node } = info;
  for (let i = 0; i < map.map.length; i++) {
    const off = map.map[i];
    if (seen.has(off)) continue;
    seen.add(off);
    const col = i % map.width;
    const cell = node.nodeAt(off);
    if (!cell) continue;
    const span = cell.attrs.colspan || 1;
    let cw: number[] | null = null;
    if (widths) {
      const slice = widths.slice(col, col + span);
      cw = slice.every((w) => w && w > 0) ? (slice as number[]).map((w) => Math.round(w)) : null;
    }
    tr.setNodeMarkup(start + off, undefined, { ...cell.attrs, colwidth: cw });
  }
  editor.view.dispatch(tr);
}

export function fitToWindow(editor: any, contentWidthPx: number) {
  const info = currentTable(editor.state);
  if (!info) return;
  const n = info.map.width;
  applyColWidths(editor, Array.from({ length: n }, () => contentWidthPx / n));
}

export function equalColumns(editor: any) {
  const info = currentTable(editor.state);
  if (!info) return;
  const dom = editor.view.nodeDOM(info.pos) as HTMLElement | null;
  const table = dom?.querySelector?.("table") || (dom && dom.tagName === "TABLE" ? dom : null);
  const total = table ? (table as HTMLElement).getBoundingClientRect().width / (editor.storage.pagination?.layout?.scale || 1) : 600;
  const n = info.map.width;
  applyColWidths(editor, Array.from({ length: n }, () => total / n));
}

/** İçeriğe göre sığdır: her sütunun gerçek içerik genişliğini ölçer. */
export function fitToContent(editor: any, maxWidthPx: number) {
  const info = currentTable(editor.state);
  if (!info) return;
  const dom = editor.view.nodeDOM(info.pos) as HTMLElement | null;
  const table = (dom?.querySelector?.("table") || (dom && dom.tagName === "TABLE" ? dom : null)) as HTMLTableElement | null;
  if (!table) return;
  const clone = table.cloneNode(true) as HTMLTableElement;
  clone.querySelectorAll("colgroup").forEach((c) => c.remove());
  clone.style.cssText = "table-layout:auto;width:auto;min-width:0;max-width:none;position:absolute;visibility:hidden;left:-99999px;top:0";
  clone.querySelectorAll("td,th").forEach((c) => ((c as HTMLElement).style.whiteSpace = "nowrap"));
  (editor.view.dom.parentElement || document.body).appendChild(clone);
  const k = editor.storage.pagination?.layout?.scale || 1;
  const widths: number[] = Array.from({ length: info.map.width }, () => 36);
  Array.from(clone.rows).forEach((row) => {
    let col = 0;
    Array.from(row.cells).forEach((cell) => {
      const span = cell.colSpan || 1;
      if (span === 1) widths[col] = Math.max(widths[col], Math.ceil(cell.getBoundingClientRect().width / k) + 2);
      col += span;
    });
  });
  clone.remove();
  const sum = widths.reduce((a, b) => a + b, 0);
  const out = sum > maxWidthPx ? widths.map((w) => (w * maxWidthPx) / sum) : widths;
  applyColWidths(editor, out);
}

/** Seçimin değdiği tüm (üst düzey) tablolar; hücre seçimi ya da imleç tek tablodaysa yalnızca o. */
export function tablesInSelection(state: any): TableInfo[] {
  const sel: any = state.selection;
  const out: TableInfo[] = [];
  if (sel.constructor.name !== "CellSelection" && sel.from !== sel.to) {
    state.doc.nodesBetween(sel.from, sel.to, (n: any, pos: number) => {
      if (n.type.name === "table") { out.push({ pos, node: n, start: pos + 1, map: TableMap.get(n) }); return false; }
      return true;
    });
  }
  if (out.length) return out;
  const one = currentTable(state);
  return one ? [one] : [];
}

/** Tüm tablo hücrelerine (birden çok tablo seçiliyse hepsine) öznitelik uygular. */
export function setAllCells(editor: any, patch: Record<string, any>) {
  const infos = tablesInSelection(editor.state);
  if (!infos.length) return;
  const tr = editor.state.tr;
  for (const info of infos) {
    info.node.descendants((n: any, off: number) => {
      if (n.type.name === "tableCell" || n.type.name === "tableHeader") {
        tr.setNodeMarkup(info.start + off, undefined, { ...n.attrs, ...patch });
        return false;
      }
      return true;
    });
  }
  editor.view.dispatch(tr);
}

/** Verilen satır/sütun sayısına göre sıfırdan tablo oluşturur. */
export function insertTableRC(editor: any, rows: number, cols: number, header: boolean) {
  editor.chain().focus().insertTable({ rows: Math.max(1, rows), cols: Math.max(1, cols), withHeaderRow: header }).run();
}

/** Seçili hücreyi (veya imlecin hücresini) döndürür. */
export function activeCell(editor: any) {
  return cellAncestor(editor.state);
}

/** Tablonun sayfadaki konumu (sola/ortala/sağa) ve girintisi. */
export function setTablePosition(editor: any, align: "left" | "center" | "right" | null, indentPx?: number) {
  const info = currentTable(editor.state);
  if (!info) return;
  const tr = editor.state.tr;
  tr.setNodeMarkup(info.pos, undefined, { ...info.node.attrs, align: align === "left" ? null : align, indent: indentPx ?? info.node.attrs.indent });
  editor.view.dispatch(tr);
}

/** Tablodaki (veya seçili hücrelerdeki) tüm paragrafların yatay hizasını toplu belirler. */
export function alignTableText(editor: any, align: string | null) {
  const { state } = editor;
  const info = currentTable(state);
  if (!info) return;
  const sel: any = state.selection;
  const ranges: [number, number][] = [];
  if (sel.constructor.name === "CellSelection") sel.forEachCell((c: any, pos: number) => ranges.push([pos, pos + c.nodeSize]));
  else ranges.push([info.pos, info.pos + info.node.nodeSize]);
  const tr = state.tr;
  for (const [a, b] of ranges) {
    state.doc.nodesBetween(a, b, (n: any, pos: number) => {
      if (n.type.name === "paragraph" || n.type.name === "heading") tr.setNodeMarkup(pos, undefined, { ...n.attrs, textAlign: align });
      return true;
    });
  }
  editor.view.dispatch(tr);
}

// ---------------- bağlı (alt alta) tablolar ----------------

interface GroupItem { pos: number; node: any }

/** Aynı üst düzeyde, aralarında yalnızca boş paragraf bulunan ve "ayrılmamış" bitişik tablolar. */
export function linkedGroup(doc: any, tablePos: number): GroupItem[] {
  const $p = doc.resolve(tablePos);
  const parent = $p.parent;
  const items: { pos: number; node: any }[] = [];
  let pos = $p.start();
  parent.forEach((child: any) => { items.push({ pos, node: child }); pos += child.nodeSize; });
  const idx = items.findIndex((i) => i.pos === tablePos);
  if (idx < 0) return [];
  const isGap = (n: any) => n.type.name === "paragraph" && n.content.size === 0;
  const group: GroupItem[] = [items[idx]];
  let cur = items[idx];
  for (let j = idx - 1; j >= 0; j--) {
    const it = items[j];
    if (isGap(it.node)) continue;
    if (it.node.type.name === "table" && cur.node.attrs.link) { group.unshift(it); cur = it; } else break;
  }
  cur = items[idx];
  for (let j = idx + 1; j < items.length; j++) {
    const it = items[j];
    if (isGap(it.node)) continue;
    if (it.node.type.name === "table" && it.node.attrs.link) { group.push(it); cur = it; } else break;
  }
  void cur;
  return group;
}

/** Tablonun ızgara kenarlarının ekran x konumları (tablo soluna göre, ölçeksiz px). */
export function gridEdges(view: any, scale: number, info: TableInfo): number[] | null {
  const { map, start, node } = info;
  const edges: (number | null)[] = Array.from({ length: map.width + 1 }, () => null);
  let left: number | null = null;
  const seen = new Set<number>();
  for (let i = 0; i < map.map.length; i++) {
    const off = map.map[i];
    if (seen.has(off)) continue;
    seen.add(off);
    const cell = node.nodeAt(off);
    const col = i % map.width;
    const dom = view.nodeDOM(start + off) as HTMLElement | null;
    if (!cell || !dom || !dom.getBoundingClientRect) continue;
    const r = dom.getBoundingClientRect();
    const span = cell.attrs.colspan || 1;
    if (col === 0) left = r.left;
    if (edges[col + span] === null) edges[col + span] = r.right;
  }
  if (left === null) return null;
  const out: number[] = [0];
  for (let c = 1; c <= map.width; c++) {
    const e = edges[c];
    if (e === null) return null;
    out.push((e - left) / scale);
  }
  return out;
}

const widthsFromEdges = (e: number[]) => e.slice(1).map((v, i) => Math.max(36, Math.round(v - e[i])));

/** Tablonun sayfadaki konumu (girinti/ortala/sağa) — NodeView DOM'una node-decoration ile uygulanır. */
export const TablePosition = Extension.create({
  name: "awTablePosition",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("awTablePos"),
        props: {
          decorations(state: any) {
            const decos: Decoration[] = [];
            state.doc.descendants((n: any, pos: number) => {
              if (n.type.name !== "table") return true;
              const a = n.attrs || {};
              let st = "";
              if (a.align === "center") st = "width:fit-content;margin-left:auto;margin-right:auto;";
              else if (a.align === "right") st = "width:fit-content;margin-left:auto;";
              else if (a.indent) st = `margin-left:${a.indent}px;` + (a.indent > 0 ? `max-width:calc(100% - ${a.indent}px);` : "");
              if (st) decos.push(Decoration.node(pos, pos + n.nodeSize, { style: st }));
              return false;
            });
            return decos.length ? DecorationSet.create(state.doc, decos) : null;
          },
        },
      }),
    ];
  },
});

/** Bir sütun sınırı sürüklendiğinde (Ctrl: tüm sütunları eşitle) bağlı tabloları aynı hizada tutar. */
export const LinkedColumns = Extension.create({
  name: "awLinkedColumns",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey("awLinkedCols"),
        props: {
          handleDOMEvents: {
            // sütun çizgisine çift tık: sütun içeriğe göre en aza iner
            dblclick(view: any, ev: MouseEvent) {
              if (!view.dom.classList.contains("resize-cursor")) return false;
              const el = (document.elementsFromPoint?.(ev.clientX, ev.clientY) || []).find((e: any) => view.dom.contains(e) && e.closest?.("td,th")) as HTMLElement | undefined;
              const td = el?.closest("td,th") as HTMLElement | null;
              if (!td) return false;
              const r = td.getBoundingClientRect();
              const nearRight = Math.abs(ev.clientX - r.right) <= Math.abs(ev.clientX - r.left);
              const $p = view.state.doc.resolve(view.posAtDOM(td, 0));
              let tpos = -1;
              for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === "table") { tpos = $p.before(d); break; }
              if (tpos < 0) return false;
              const t = tableAt(view.state, tpos); if (!t) return false;
              const cellPos = $p.before($p.depth); // hücre başlangıcı
              const c0 = t.map.colCount(cellPos - t.start);
              const span = Number(t.node.nodeAt(cellPos - t.start)?.attrs.colspan || 1);
              const col = nearRight ? c0 + span - 1 : c0 - 1;
              if (col < 0) return false;
              ev.preventDefault();
              fitColumnToContent(editor, tpos, col);
              return true;
            },
            mousedown(view: any, ev: MouseEvent) {
              if (ev.button !== 0 || !view.dom.classList.contains("resize-cursor")) return false;
              const hit = view.posAtCoords({ left: ev.clientX, top: ev.clientY });
              if (!hit) return false;
              const $h = view.state.doc.resolve(hit.pos);
              let tpos = -1;
              for (let d = $h.depth; d > 0; d--) if ($h.node(d).type.name === "table") { tpos = $h.before(d); break; }
              if (tpos < 0) return false;
              const scale = editor.storage.pagination?.layout?.scale || 1;
              const ctrl = ev.ctrlKey || ev.metaKey;
              const group = linkedGroup(view.state.doc, tpos);
              const snap = group.map((g) => ({ pos: g.pos, edges: gridEdges(view, scale, { pos: g.pos, node: g.node, start: g.pos + 1, map: TableMap.get(g.node) }) }));
              const src = snap.find((x) => x.pos === tpos);
              if (!src?.edges) return false;
              const up = () => {
                document.removeEventListener("mouseup", up, true);
                setTimeout(() => {
                  try {
                    if (ctrl) {
                      const t = tableAt(editor.state, tpos);
                      const e1 = t && gridEdges(editor.view, scale, t);
                      if (t && e1) { const n = t.map.width; applyColWidths(editor, Array.from({ length: n }, () => Math.max(36, e1[n] / n)), tpos); }
                    }
                    requestAnimationFrame(() => {
                      const t = tableAt(editor.state, tpos);
                      const nw = t && gridEdges(editor.view, scale, t);
                      const old = src.edges!;
                      if (!nw || nw.length !== old.length) return;
                      const d = nw.map((v, i) => v - old[i]);
                      if (d.every((x) => Math.abs(x) < 1)) return;
                      for (const u of snap) {
                        if (u.pos === tpos || !u.edges) continue;
                        const ne: number[] = [0];
                        let shift = 0;
                        for (let i = 1; i < u.edges.length; i++) {
                          const j = old.findIndex((o, k) => k > 0 && Math.abs(o - u.edges![i]) <= 3);
                          if (j > 0) shift = d[j];
                          ne.push(u.edges[i] + shift);
                        }
                        const ut = tableAt(editor.state, u.pos);
                        if (ut) applyColWidths(editor, widthsFromEdges(ne), u.pos);
                      }
                    });
                  } catch { /* yok say */ }
                }, 30);
              };
              document.addEventListener("mouseup", up, true);
              return false;
            },
          },
        },
      }),
    ];
  },
});

// ---------------- tablo özellikleri ----------------

/** Seçili satırların (hücre seçimi / imleç) indeksleri. */
export function selectedRows(state: any, info: TableInfo): number[] {
  const sel: any = state.selection;
  const out: number[] = [];
  let off = 0;
  info.node.forEach((row: any, o: number, idx: number) => {
    const a = info.start + o, b = a + row.nodeSize;
    if (sel.from < b && sel.to >= a) out.push(idx);
    off += 1;
  });
  void off;
  return out;
}

export function setRowHeights(editor: any, heightPx: number | null, exact: boolean, all: boolean) {
  const info = currentTable(editor.state);
  if (!info) return;
  const rows = all ? info.node.childCount ? Array.from({ length: info.node.childCount }, (_, i) => i) : [] : selectedRows(editor.state, info);
  const tr = editor.state.tr;
  info.node.forEach((row: any, o: number, idx: number) => {
    if (rows.includes(idx)) tr.setNodeMarkup(info.start + o, undefined, { ...row.attrs, height: heightPx && heightPx > 0 ? Math.round(heightPx) : null, exact: heightPx && exact ? true : null });
  });
  editor.view.dispatch(tr);
}

export function currentColumn(state: any, info: TableInfo): number {
  const c = cellAncestor(state);
  if (!c) return 0;
  return info.map.colCount(c.pos - info.start);
}

export function currentColWidthsPx(editor: any): number[] | null {
  const info = currentTable(editor.state);
  if (!info) return null;
  const e = gridEdges(editor.view, editor.storage.pagination?.layout?.scale || 1, info);
  return e ? e.slice(1).map((v, i) => v - e[i]) : null;
}

export function setOneColumnWidth(editor: any, col: number, px: number) {
  const w = currentColWidthsPx(editor);
  if (!w) return;
  w[col] = Math.max(36, px);
  applyColWidths(editor, w);
}

export type BorderPreset = "none" | "all" | "outer" | "inner" | "horizontal" | "vertical";
export function setBorderPreset(editor: any, preset: BorderPreset, widthPx: number, color: string, scope: "cells" | "table") {
  const { state } = editor;
  const infos = scope === "table" ? tablesInSelection(state) : [];
  const cur = currentTable(state);
  if (scope === "cells" && cur) infos.push(cur);
  if (!infos.length) return;
  const line = `${widthPx}px solid ${color}`;
  const sel: any = state.selection;
  const tr = state.tr;
  for (const info of infos) {
    let only: Set<number> | null = null;
    if (scope === "cells") {
      only = new Set();
      if (sel.constructor.name === "CellSelection") sel.forEachCell((_c: any, pos: number) => only!.add(pos - info.start));
      else { const c = cellAncestor(state); if (c) only.add(c.pos - info.start); }
    }
    const seen = new Set<number>();
    for (let i = 0; i < info.map.map.length; i++) {
      const off = info.map.map[i];
      if (seen.has(off)) continue;
      seen.add(off);
      if (only && !only.has(off)) continue;
      const cell = info.node.nodeAt(off);
      if (!cell) continue;
      const r = info.map.findCell(off);
      const top = r.top === 0, bottom = r.bottom === info.map.height, left = r.left === 0, right = r.right === info.map.width;
      const on = (v: boolean) => (v && widthPx > 0 ? line : "none");
      let b: Record<string, string>;
      switch (preset) {
        case "none": b = { top: "none", right: "none", bottom: "none", left: "none" }; break;
        case "all": b = { top: on(true), right: on(true), bottom: on(true), left: on(true) }; break;
        case "outer": b = { top: on(top), right: on(right), bottom: on(bottom), left: on(left) }; break;
        case "inner": b = { top: on(!top), right: on(!right), bottom: on(!bottom), left: on(!left) }; break;
        case "horizontal": b = { top: on(true), right: "none", bottom: on(true), left: "none" }; break;
        default: b = { top: "none", right: on(true), bottom: "none", left: on(true) };
      }
      tr.setNodeMarkup(info.start + off, undefined, { ...cell.attrs, borders: b, borderWidth: null, borderColor: null });
    }
  }
  editor.view.dispatch(tr);
}

export function toggleSep(editor: any, below: boolean): boolean | null {
  const info = currentTable(editor.state);
  if (!info) return null;
  let target: TableInfo | null = info;
  const $p = editor.state.doc.resolve(info.pos);
  const parent = $p.parent;
  if (below) {
    let p = info.pos + info.node.nodeSize, found: TableInfo | null = null;
    for (let k = $p.index() + 1; k < parent.childCount; k++) {
      const n = parent.child(k);
      if (n.type.name === "paragraph" && n.content.size === 0) { p += n.nodeSize; continue; }
      if (n.type.name === "table") found = { pos: p, node: n, start: p + 1, map: TableMap.get(n) };
      break;
    }
    target = found;
    if (!target) return null;
  } else {
    // üstte (yalnızca boş paragraflarla ayrılmış) bitişik tablo var mı?
    let ok = false;
    for (let k = $p.index() - 1; k >= 0; k--) {
      const n = parent.child(k);
      if (n.type.name === "paragraph" && n.content.size === 0) continue;
      ok = n.type.name === "table";
      break;
    }
    if (!ok) return null;
  }
  const tr = editor.state.tr;
  const nowLinked = !target.node.attrs.link;
  tr.setNodeMarkup(target.pos, undefined, { ...target.node.attrs, link: nowLinked ? true : null });
  editor.view.dispatch(tr);
  return !nowLinked; // true = ayrıldı
}

export function selectLinkedTables(editor: any): number {
  const info = currentTable(editor.state);
  if (!info) return 0;
  const g = linkedGroup(editor.state.doc, info.pos);
  if (g.length < 2) return g.length;
  const first = g[0], last = g[g.length - 1];
  const doc = editor.state.doc;
  const from = Selection.near(doc.resolve(first.pos + 1)).from;
  const to = Selection.near(doc.resolve(last.pos + last.node.nodeSize - 1), -1).to;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, from, to)));
  return g.length;
}

// ---------------- içeriğe göre en aza indirme / tablo ayırma ----------------

function columnNeed(view: any, info: TableInfo, scale: number, col: number): number {
  const W = info.map.width;
  let best = 0;
  for (let r = 0; r < info.map.height; r++) {
    const off = info.map.map[r * W + col];
    if (info.map.colCount(off) !== col) continue;
    const cell = info.node.nodeAt(off);
    if (!cell || Number(cell.attrs.colspan || 1) > 1) continue;
    const dom = view.nodeDOM(info.start + off) as HTMLElement | null;
    if (!dom) continue;
    const cs = getComputedStyle(dom);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    let w = 0;
    for (const el of Array.from(dom.children) as HTMLElement[]) {
      const keep = { w: el.style.width, ws: el.style.whiteSpace, d: el.style.display };
      el.style.width = "max-content"; el.style.whiteSpace = "nowrap";
      const m = getComputedStyle(el);
      w = Math.max(w, el.getBoundingClientRect().width / scale + (parseFloat(m.marginLeft) || 0));
      el.style.width = keep.w; el.style.whiteSpace = keep.ws; el.style.display = keep.d;
    }
    best = Math.max(best, w + pad);
  }
  return best ? Math.max(24, Math.ceil(best) + 2) : 0;
}

/** Bir sütunu içeriğindeki en geniş satıra göre daraltır/genişletir (Word'de çizgiye çift tık). */
export function fitColumnToContent(editor: any, tablePos: number, col: number) {
  const view = editor.view;
  const info = tableAt(editor.state, tablePos);
  if (!info) return;
  const scale = editor.storage.pagination?.layout?.scale || 1;
  const edges = gridEdges(view, scale, info);
  if (!edges) return;
  const widths = edges.slice(1).map((v, i) => v - edges[i]);
  const need = columnNeed(view, info, scale, col);
  if (!need) return;
  widths[col] = need;
  applyColWidths(editor, widths, tablePos);
}

/** Yalnız bu tabloyu içeriğe göre otomatik sığdırır: sütun genişlikleri en uzun içeriğe, satır yükseklikleri otomatiğe. */
export function autoFitTable(editor: any, tablePos: number, maxWidthPx: number) {
  const view = editor.view;
  const info = tableAt(editor.state, tablePos);
  if (!info) return;
  const scale = editor.storage.pagination?.layout?.scale || 1;
  const edges = gridEdges(view, scale, info);
  if (!edges) return;
  const cur = edges.slice(1).map((v, i) => v - edges[i]);
  const widths = cur.map((w, c) => columnNeed(view, info, scale, c) || w);
  const sum = widths.reduce((a, b) => a + b, 0);
  const out = (maxWidthPx > 0 && sum > maxWidthPx ? widths.map((w) => Math.max(24, (w * maxWidthPx) / sum)) : widths).map((w) => Math.round(w));
  const tr = editor.state.tr;
  const seen = new Set<number>();
  const { map, start, node } = info;
  for (let i = 0; i < map.map.length; i++) {
    const off = map.map[i];
    if (seen.has(off)) continue;
    seen.add(off);
    const col = i % map.width;
    const cell = node.nodeAt(off);
    if (!cell) continue;
    const span = cell.attrs.colspan || 1;
    tr.setNodeMarkup(start + off, undefined, { ...cell.attrs, colwidth: out.slice(col, col + span) });
  }
  node.forEach((row: any, o: number) => {
    if (row.attrs.height || row.attrs.exact) tr.setNodeMarkup(start + o, undefined, { ...row.attrs, height: null, exact: null });
  });
  view.dispatch(tr);
}

/** İmlecin bulunduğu satırdan itibaren tabloyu iki ayrı tabloya böler (araya boş paragraf girer). */
export function splitTableHere(editor: any): boolean {
  const info = currentTable(editor.state);
  if (!info) return false;
  const rows = selectedRows(editor.state, info);
  const ri = rows.length ? Math.min(...rows) : 0;
  const { schema } = editor.state;
  const para = schema.nodes.paragraph.create();
  const tr = editor.state.tr;
  if (ri <= 0) {
    tr.insert(info.pos, para);
  } else {
    const rowsArr: any[] = []; info.node.forEach((r: any) => rowsArr.push(r));
    const t1 = info.node.type.create(info.node.attrs, rowsArr.slice(0, ri));
    const t2 = info.node.type.create({ ...info.node.attrs, link: null }, rowsArr.slice(ri));
    tr.replaceWith(info.pos, info.pos + info.node.nodeSize, [t1, para, t2]);
  }
  editor.view.dispatch(tr);
  return true;
}

/** Tablonun hemen öncesine / sonrasına boş paragraf ekler (tablolar yapışık olsa da). */
export function insertParaAroundTable(editor: any, after: boolean): boolean {
  const info = currentTable(editor.state);
  if (!info) return false;
  const para = editor.state.schema.nodes.paragraph.create();
  const at = after ? info.pos + info.node.nodeSize : info.pos;
  editor.view.dispatch(editor.state.tr.insert(at, para));
  return true;
}
