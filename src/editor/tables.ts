import { Extension } from "@tiptap/core";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import { Plugin, PluginKey } from "@tiptap/pm/state";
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
    };
  },
}).configure({ resizable: true, lastColumnResizable: true, cellMinWidth: 36, allowTableNodeSelection: true });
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
  addProseMirrorPlugins() {
    const ext = this;
    const rowKey = new PluginKey("awRowResize");
    const EDGE = 4;
    /** İmleç bir tablonun sol dış çizgisine (ilk sütunun sol kenarı) yakınsa tabloyu bul. */
    const leftEdge = (view: any, ev: MouseEvent): { td: HTMLElement; pos: number; table: any } | null => {
      const t = ev.target as HTMLElement | null;
      const td = t?.closest?.("td,th") as HTMLElement | null;
      if (!td || !view.dom.contains(td)) return null;
      const tr = td.parentElement as HTMLElement;
      if (td !== tr.firstElementChild) return null;
      const c = td.getBoundingClientRect();
      if (Math.abs(ev.clientX - c.left) > EDGE) return null;
      const inside = view.posAtDOM(td, 0);
      const $p = view.state.doc.resolve(inside);
      // yalnızca en dıştaki değil, bu hücrenin ait olduğu tablo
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
export function applyColWidths(editor: any, widths: (number | null)[] | null) {
  const info = currentTable(editor.state);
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

/** Tüm tablo hücrelerine öznitelik uygular (ör. kenarlık). */
export function setAllCells(editor: any, patch: Record<string, any>) {
  const info = currentTable(editor.state);
  if (!info) return;
  const tr = editor.state.tr;
  info.node.descendants((n: any, off: number) => {
    if (n.type.name === "tableCell" || n.type.name === "tableHeader") {
      tr.setNodeMarkup(info.start + off, undefined, { ...n.attrs, ...patch });
      return false;
    }
    return true;
  });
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
