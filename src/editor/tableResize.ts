import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { TableMap } from "@tiptap/pm/tables";
import { autoFitTable, fitColumnToContent, linkedGroup, tableAt } from "./tables";

/**
 * Word gibi tablo boyutlandırma: sütun çizgisi, sol/sağ dış kenar ve satır çizgisi tek yerden yönetilir.
 *  - sürükle: çizginin iki yanındaki sütunlar değişir, tablo genişliği sabit kalır
 *  - Shift: yalnız soldaki sütun değişir, tablo büyür/küçülür
 *  - Ctrl: bütün sütunlar eşit genişlikte, çizgiyle birlikte büyür/küçülür
 *  - çift tık: sütun içeriğe, satır en az yüksekliğe
 * Her sürükleme tek bir "geri al" adımıdır.
 */
const MIN = 12;

/** Tablo sütun genişlikleri: hücrelerde yazılıysa onlar, değilse ekrandan ölçülür. */
export function colWidthsOf(node: any): (number | null)[] {
  const map = TableMap.get(node);
  const out: (number | null)[] = Array.from({ length: map.width }, () => null);
  const seen = new Set<number>();
  map.map.forEach((off, i) => {
    if (seen.has(off)) return;
    seen.add(off);
    const cw = node.nodeAt(off)?.attrs.colwidth as number[] | null;
    if (cw) cw.forEach((w, k) => { const c = (i % map.width) + k; if (w && out[c] === null) out[c] = w; });
  });
  return out;
}

export function updateCols(node: any, colgroup: HTMLElement, table: HTMLElement, override?: number[]) {
  const ws = override || colWidthsOf(node);
  while (colgroup.children.length > ws.length) colgroup.lastChild!.remove();
  while (colgroup.children.length < ws.length) colgroup.appendChild(document.createElement("col"));
  ws.forEach((w, i) => { const v = w ? w + "px" : ""; const c = colgroup.children[i] as HTMLElement; if (c.style.width !== v) c.style.width = v; });
  const full = ws.every((w) => w);
  table.style.width = full ? ws.reduce((a: number, b) => a + (b as number), 0) + "px" : "";
}

export class AwTableView {
  dom: HTMLElement;
  table: HTMLTableElement;
  colgroup: HTMLElement;
  contentDOM: HTMLElement;
  constructor(public node: any) {
    this.dom = document.createElement("div");
    this.dom.className = "tableWrapper";
    this.table = this.dom.appendChild(document.createElement("table"));
    this.colgroup = this.table.appendChild(document.createElement("colgroup"));
    updateCols(node, this.colgroup, this.table);
    this.contentDOM = this.table.appendChild(document.createElement("tbody"));
  }
  update(node: any) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    updateCols(node, this.colgroup, this.table);
    return true;
  }
  ignoreMutation(m: any) {
    return (m.type === "attributes" && (m.target === this.table || this.colgroup.contains(m.target))) || (m.type === "childList" && m.target === this.colgroup);
  }
}

type Hit =
  | { kind: "col"; edge: number; tpos: number; table: HTMLTableElement; x: number }
  | { kind: "left"; edge: 0; tpos: number; table: HTMLTableElement; x: number }
  | { kind: "row"; rpos: number; tpos: number; table: HTMLTableElement; tr: HTMLElement; y: number };

function tablePosOf(view: any, td: HTMLElement): { tpos: number; cell: number; row: number } | null {
  const $p = view.state.doc.resolve(view.posAtDOM(td, 0));
  let cell = -1, row = -1;
  for (let d = $p.depth; d > 0; d--) {
    const n = $p.node(d).type.name;
    if (cell < 0 && (n === "tableCell" || n === "tableHeader")) cell = $p.before(d);
    else if (row < 0 && n === "tableRow") row = $p.before(d);
    else if (n === "table") return cell < 0 ? null : { tpos: $p.before(d), cell, row };
  }
  return null;
}

function hitTest(view: any, x: number, y: number): Hit | null {
  const tables = Array.from(view.dom.querySelectorAll(".tableWrapper > table")) as HTMLTableElement[];
  for (let i = tables.length - 1; i >= 0; i--) {
    const t = tables[i], r = t.getBoundingClientRect();
    if (x < r.left - 6 || x > r.right + 6 || y < r.top - 3 || y > r.bottom + 5) continue;
    let row: Hit | null = null;
    for (const tr of Array.from(t.rows)) {
      if (tr.classList.contains("aw-gaprow")) continue;
      for (const td of Array.from(tr.cells)) {
        const c = td.getBoundingClientRect();
        if (x < c.left - 6 || x > c.right + 6 || y < c.top - 3 || y > c.bottom + 5) continue;
        if (y >= c.top && y <= c.bottom) {
          const right = Math.abs(x - c.right) <= 4, left = Math.abs(x - c.left) <= 4;
          if (right || left) {
            const p = tablePosOf(view, td);
            if (!p) continue;
            const T = view.state.doc.nodeAt(p.tpos);
            const map = TableMap.get(T);
            const c0 = map.colCount(p.cell - p.tpos - 1);
            const edge = right ? c0 + (Number(T.nodeAt(p.cell - p.tpos - 1)?.attrs.colspan) || 1) : c0;
            if (edge === 0) return { kind: "left", edge: 0, tpos: p.tpos, table: t, x: c.left };
            return { kind: "col", edge, tpos: p.tpos, table: t, x: right ? c.right : c.left };
          }
        }
        if (!row && x > c.left && x < c.right && Math.abs(y - c.bottom) <= 4) {
          // dikey birleştirilmiş hücrede son satır boyutlanır
          let last: any = tr;
          for (let k = 1; k < td.rowSpan && last.nextElementSibling; k++) last = last.nextElementSibling;
          const f = last.cells?.[0];
          const p = f && tablePosOf(view, f);
          if (p) row = { kind: "row", rpos: p.row, tpos: p.tpos, table: t, tr: last, y: c.bottom };
        }
      }
    }
    if (row) return row;
  }
  return null;
}

/** Genişliği eksik sütunları ekrandan ölçerek tamamlar. */
function fullWidths(node: any, table: HTMLTableElement, scale: number): number[] {
  const ws = colWidthsOf(node);
  if (ws.every((w) => w)) return ws as number[];
  const known = ws.reduce((a: number, b) => a + (b || 0), 0), miss = ws.filter((w) => !w).length;
  const total = table.getBoundingClientRect().width / scale;
  // eşit dağıtılmış (genişliksiz) sütunlar
  return ws.map((w) => w || Math.max(MIN, (total - known) / miss));
}

function writeWidths(tr: any, tpos: number, node: any, widths: number[]) {
  const map = TableMap.get(node);
  const seen = new Set<number>();
  map.map.forEach((off, i) => {
    if (seen.has(off)) return;
    seen.add(off);
    const cell = node.nodeAt(off);
    const c = i % map.width;
    const cw = widths.slice(c, c + (Number(cell.attrs.colspan) || 1)).map((w) => Math.round(w * 100) / 100);
    if (JSON.stringify(cw) !== JSON.stringify(cell.attrs.colwidth)) tr.setNodeMarkup(tpos + 1 + off, undefined, { ...cell.attrs, colwidth: cw });
  });
}

const key = new PluginKey("awTableResize");
export const LinkedColumns = Extension.create({
  name: "awTableResize",
  addProseMirrorPlugins() {
    const editor: any = this.editor;
    const scaleOf = (view: any) => { const d = view.dom as HTMLElement; return d.getBoundingClientRect().width / (d.offsetWidth || 1) || 1; };
    return [
      new Plugin({
        key,
        // sütun eklenince yeni sütun ölçüsüz kalmasın; tablo da sayfadan taşmasın
        appendTransaction(trs, old, state) {
          if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta("history$"))) return null;
          let tr: any = null;
          state.doc.descendants((n: any, pos: number) => {
            if (n.type.name !== "table") return !n.isTextblock;
            const ws = colWidthsOf(n);
            const have = ws.filter((w) => w) as number[];
            if (!have.length || have.length === ws.length) return true;
            const avg = have.reduce((a, b) => a + b, 0) / have.length;
            let full = ws.map((w, i) => w || ws[i - 1] || ws[i + 1] || avg) as number[];
            const before = have.reduce((a, b) => a + b, 0), sum = full.reduce((a, b) => a + b, 0);
            const max = Math.max(before, editor.storage.pagination?.textWidth || before);
            if (sum > max) full = full.map((w) => (w * max) / sum);
            tr ||= state.tr;
            writeWidths(tr, pos, n, full);
            return true;
          });
          void old;
          return tr;
        },
        view(view: any) {
          const root = view.dom as HTMLElement;
          const line = document.createElement("div");
          line.className = "aw-tline";
          line.style.display = "none";
          document.body.appendChild(line);
          let hot = false;
          const guide = (h: { x?: number; y?: number } | null, t?: HTMLElement) => {
            if (!h || !t) { line.style.display = "none"; return; }
            const r = t.getBoundingClientRect();
            const w = root.closest(".aw-scroll")?.getBoundingClientRect() || { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
            line.style.display = "block";
            if (h.x !== undefined) { const a = Math.max(r.top, w.top), b = Math.min(r.bottom, w.bottom); line.style.cssText = `display:block;left:${h.x - 1}px;top:${a}px;width:2px;height:${Math.max(0, b - a)}px`; }
            else line.style.cssText = `display:block;left:${Math.max(r.left, w.left)}px;top:${h.y! - 1}px;width:${Math.min(r.right, w.right) - Math.max(r.left, w.left)}px;height:2px`;
          };
          const over = (e: PointerEvent) => {
            if (e.buttons || e.pointerType === "touch") return;
            const h = hitTest(view, e.clientX, e.clientY);
            if (h) { root.style.cursor = h.kind === "row" ? "row-resize" : "col-resize"; hot = true; guide(h.kind === "row" ? { y: h.y } : { x: h.x }, h.table); }
            else if (hot) { root.style.cursor = ""; hot = false; guide(null); }
          };
          const leave = () => { if (hot) { root.style.cursor = ""; hot = false; guide(null); } };
          const down = (e: MouseEvent) => {
            if (e.button !== 0 || !view.editable) return;
            const h = hitTest(view, e.clientX, e.clientY);
            if (!h) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            const scale = scaleOf(view);
            if (e.detail >= 2) {
              guide(null);
              if (h.kind === "row") {
                const n = view.state.doc.nodeAt(h.rpos);
                view.dispatch(closeHistory(view.state.tr.setNodeMarkup(h.rpos, undefined, { ...n.attrs, height: null, exact: null })));
              } else fitColumnToContent(editor, h.tpos, h.kind === "left" ? 0 : h.edge - 1);
              return;
            }
            view.focus();
            const x0 = e.clientX, y0 = e.clientY;
            const finish = (move: (m: MouseEvent) => void, commit: () => void) => {
              const up = () => { window.removeEventListener("mousemove", move, true); window.removeEventListener("mouseup", up, true); window.removeEventListener("keydown", esc, true); guide(null); document.body.classList.remove("aw-resizing"); commit(); };
              let cancelled = false;
              const esc = (k: KeyboardEvent) => { if (k.key === "Escape") { cancelled = true; const c = commit; commit = () => { void c; }; up(); } };
              void cancelled;
              window.addEventListener("mousemove", move, true);
              window.addEventListener("mouseup", up, true);
              window.addEventListener("keydown", esc, true);
              document.body.classList.add("aw-resizing");
            };
            if (h.kind === "row") {
              const h0 = h.tr.getBoundingClientRect().height / scale;
              const css0 = h.tr.style.height;
              let nh = h0;
              finish((m) => { nh = Math.max(8, Math.round(h0 + (m.clientY - y0) / scale)); h.tr.style.height = nh + "px"; guide({ y: h.tr.getBoundingClientRect().bottom }, h.table); }, () => {
                h.tr.style.height = css0;
                const n = view.state.doc.nodeAt(h.rpos);
                if (n?.type.name === "tableRow" && Math.abs(nh - h0) >= 1) view.dispatch(closeHistory(view.state.tr.setNodeMarkup(h.rpos, undefined, { ...n.attrs, height: nh })));
              });
              return;
            }
            const node = view.state.doc.nodeAt(h.tpos);
            const w0 = fullWidths(node, h.table, scale);
            const n = w0.length, k = h.edge;
            const cg = h.table.querySelector("colgroup") as HTMLElement;
            const left0 = h.table.getBoundingClientRect().left;
            const ind0 = Number(node.attrs.indent) || 0;
            let w = w0, dInd = 0;
            finish((m) => {
              const d = (m.clientX - x0) / scale;
              w = [...w0];
              if (h.kind === "left") {
                dInd = Math.min(d, w0[0] - MIN);
                w[0] = w0[0] - dInd;
                h.table.style.marginLeft = dInd + "px";
              } else if (m.ctrlKey || m.metaKey) {
                const each = Math.max(MIN, (m.clientX - left0) / scale / k);
                w = w0.map(() => each);
              } else if (m.shiftKey || k === n) w[k - 1] = Math.max(MIN, w0[k - 1] + d);
              else {
                const dd = Math.max(MIN - w0[k - 1], Math.min(w0[k] - MIN, d));
                w[k - 1] = w0[k - 1] + dd;
                w[k] = w0[k] - dd;
              }
              updateCols(node, cg, h.table, w);
              guide({ x: h.kind === "left" ? h.table.getBoundingClientRect().left : left0 + w.slice(0, k).reduce((a, b) => a + b, 0) * scale }, h.table);
            }, () => {
              h.table.style.marginLeft = "";
              const cur = tableAt(view.state, h.tpos);
              if (!cur || w === w0 || w.every((v, i) => Math.abs(v - w0[i]) < 0.5)) { if (cur) updateCols(cur.node, cg, h.table); return; }
              const tr = view.state.tr;
              // bağlı tablolar aynı çizgide kalsın (yalnız kullanıcı bağladıysa)
              const acc = (a: number[]) => { let s = 0; return [0, ...a.map((v) => (s += v))]; };
              const e0 = acc(w0), e1 = acc(w);
              for (const g of linkedGroup(view.state.doc, h.tpos)) {
                if (g.pos === h.tpos) continue;
                const gw = colWidthsOf(g.node);
                if (!gw.every((v) => v)) continue;
                const ge = acc(gw as number[]);
                let sh = 0;
                const ne = ge.map((v) => { const j = e0.findIndex((o, q) => q > 0 && Math.abs(o - v) <= 3); if (j > 0) sh = e1[j] - e0[j]; return v + (v ? sh : 0); });
                writeWidths(tr, g.pos, g.node, ne.slice(1).map((v, i) => Math.max(MIN, v - ne[i])));
              }
              writeWidths(tr, h.tpos, cur.node, w);
              if (h.kind === "left") tr.setNodeMarkup(h.tpos, undefined, { ...cur.node.attrs, indent: Math.round(ind0 + dInd) || null, align: null });
              view.dispatch(closeHistory(tr));
            });
          };
          const host = (root.closest(".aw-sheetarea") as HTMLElement) || root;
          host.addEventListener("pointermove", over);
          host.addEventListener("pointerleave", leave);
          host.addEventListener("mousedown", down, true);
          return { destroy() { host.removeEventListener("pointermove", over); host.removeEventListener("pointerleave", leave); host.removeEventListener("mousedown", down, true); line.remove(); } };
        },
      }),
    ];
  },
});
export { autoFitTable };
