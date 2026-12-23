import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * Görsel sayfalama.
 * Belge tek bir akış olarak tutulur; sayfa sınırlarına gelen satır/blok/tablo satırı, araya eklenen
 * boşluk parçalarıyla (widget) bir sonraki sayfanın başına itilir. Böylece hiçbir metin sayfa dışına
 * taşmaz. Ölçüm, boşluklar gizlenerek yapıldığından kararlıdır ve döngüye girmez.
 */

export interface PageLayout {
  contentH: number; // sayfa içerik yüksekliği (px)
  marginTop: number;
  marginBottom: number;
  gap: number; // sayfalar arası boşluk (px)
  firstTop?: number; // 1. sayfanın üst boşluğu (farklıysa)
  firstBottom?: number;
  scale: number; // görünüm yakınlaştırması
}

interface Brk {
  kind: "block" | "inline" | "row" | "gaprow" | "split";
  pos: number;
  end: number;
  h: number;
}
export interface Plan {
  brks: Brk[];
  pages: number;
  sig: string;
}

export const paginationKey = new PluginKey<{ plan: Plan; deco: DecorationSet }>("awPagination");
const EMPTY: Plan = { brks: [], pages: 1, sig: "" };

function spacer(h: number, inline: boolean): HTMLElement {
  const el = document.createElement(inline ? "span" : "div");
  el.className = inline ? "aw-pbi" : "aw-pb";
  el.style.height = h + "px";
  el.setAttribute("contenteditable", "false");
  el.setAttribute("aria-hidden", "true");
  return el;
}

/** Tablo satırları arasına sayfa boşluğu: önceki satırın altı ve sonraki satırın üstü kenarlıklı kalır. */
function gapRow(h: number): HTMLElement {
  const tr = document.createElement("tr");
  tr.className = "aw-gaprow";
  tr.setAttribute("contenteditable", "false");
  const td = document.createElement("td");
  td.colSpan = 1000;
  td.style.height = h + "px";
  tr.appendChild(td);
  return tr;
}

function buildDeco(doc: any, plan: Plan): DecorationSet {
  const decos = plan.brks.map((b) =>
    b.kind === "split"
      ? Decoration.node(b.pos, b.end, { class: "aw-rowsplit" })
      : b.kind === "gaprow"
      ? Decoration.widget(b.pos, () => gapRow(b.h), { side: -1, key: `g:${b.pos}:${b.h}`, ignoreSelection: true })
      : b.kind === "row"
      ? Decoration.node(b.pos, b.end, { class: "aw-rowbrk", style: `--aw-h:${b.h}px` })
      : Decoration.widget(b.pos, () => spacer(b.h, b.kind === "inline"), { side: -1, key: `${b.kind}:${b.pos}:${b.h}`, ignoreSelection: true })
  );
  return DecorationSet.create(doc, decos);
}

interface Unit {
  el: HTMLElement;
  pos: number;
  end: number;
  kind: "text" | "row" | "block" | "break";
  breakPos: number;
  node?: any;
  keepNext?: boolean;
  clean?: boolean; // satırın üstünden geçen dikey birleştirme yok
  splittable?: boolean;
}

function collect(view: any): Unit[] {
  const units: Unit[] = [];
  const dom = (pos: number): HTMLElement | null => {
    try {
      const d = view.nodeDOM(pos);
      return d && d.nodeType === 1 ? (d as HTMLElement) : null;
    } catch {
      return null;
    }
  };
  const visit = (node: any, pos: number) => {
    const name = node.type.name;
    if (name === "table") {
      let span = 0; // önceki satırlardan sarkan dikey birleştirme
      node.forEach((row: any, off: number) => {
        const rp = pos + 1 + off;
        const el = dom(rp);
        const clean = span <= 0;
        let mx = 1, simple = true, kn = row.childCount > 0;
        row.forEach((c: any) => {
          mx = Math.max(mx, c.attrs.rowspan || 1);
          c.forEach((b: any) => { if (b.type.name === "table" || b.type.name === "shape") simple = false; });
          if (!c.firstChild?.attrs?.keepNext) kn = false;
        });
        span = Math.max(span - 1, mx - 1);
        if (el) units.push({ el, pos: rp, end: rp + row.nodeSize, kind: "row", breakPos: rp, node: row, clean, keepNext: kn, splittable: clean && mx === 1 && simple && !row.attrs.cantSplit && !row.attrs.exact });
      });
      return;
    }
    if (name === "bulletList" || name === "orderedList") {
      node.forEach((li: any, off: number) => item(li, pos + 1 + off));
      return;
    }
    if (name === "blockquote") {
      node.forEach((c: any, off: number) => visit(c, pos + 1 + off));
      return;
    }
    const el = dom(pos);
    if (!el) return;
    if (name === "pageBreak") {
      units.push({ el, pos, end: pos + node.nodeSize, kind: "break", breakPos: pos });
      return;
    }
    units.push({ el, pos, end: pos + node.nodeSize, kind: node.isTextblock ? "text" : "block", breakPos: pos, node, keepNext: !!node.attrs.keepNext });
  };
  const item = (li: any, pos: number) => {
    let first = true;
    li.forEach((c: any, off: number) => {
      const cp = pos + 1 + off;
      const n = c.type.name;
      if (n === "bulletList" || n === "orderedList") {
        c.forEach((li2: any, o2: number) => item(li2, cp + 1 + o2));
      } else {
        const el = dom(cp);
        if (el) units.push({ el, pos: cp, end: cp + c.nodeSize, kind: c.isTextblock ? "text" : "block", breakPos: first ? pos : cp, node: c, keepNext: !!c.attrs.keepNext });
      }
      first = false;
    });
  };
  view.state.doc.forEach((node: any, off: number) => visit(node, off));
  return units;
}

export interface Line {
  top: number; // doğal koordinat (kök üstüne göre)
  bottom: number;
  vTop: number; // ekran koordinatı
  vBottom: number;
  left: number;
}

function getLines(el: HTMLElement, base: number, k: number): Line[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 2);
  rects.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Line[] = [];
  for (const r of rects) {
    const last = lines[lines.length - 1];
    if (last && r.top < last.vBottom - 2) {
      last.vBottom = Math.max(last.vBottom, r.bottom);
      last.vTop = Math.min(last.vTop, r.top);
      last.left = Math.min(last.left, r.left);
    } else lines.push({ top: 0, bottom: 0, vTop: r.top, vBottom: r.bottom, left: r.left });
  }
  for (const l of lines) {
    l.top = (l.vTop - base) / k;
    l.bottom = (l.vBottom - base) / k;
  }
  return lines;
}

export interface GUnit {
  kind: "text" | "row" | "block" | "break";
  natTop: number;
  natBottom: number;
  pos: number;
  end: number;
  breakPos: number;
  getLines?: () => Line[];
  keepNext?: boolean;
  keepLines?: boolean;
  /** Word'ün sayfa başlattığı yer: 0 = birimin başı, >0 = metin içi konum */
  hint?: number;
  empty?: boolean; // boş paragraf
  clean?: boolean;
  /** satırı bölmek için hücre içi satırlar: her hücrenin blokları */
  getCells?: () => { padBottom: number; blocks: { pos: number; end: number; top: number; bottom: number; lines: Line[] }[] }[];
}

const HINT_UNDER = 80; // Word sayfayı bizden en çok bu kadar (px) erken bitirdiyse ona uy
const HINT_BLANK = 100;
const HINT_OVER = 45; // Word sayfaya bizden en çok bu kadar fazla sığdırdıysa ona uy

/** Saf sayfalama algoritması (DOM'dan bağımsız, test edilebilir). */
export function layoutPlan(units: GUnit[], L: PageLayout, posAt: (u: GUnit, line: Line) => number | null): Plan {
  if (!units.length) return EMPTY;
  const mt = L.marginTop;
  const mt1 = L.firstTop ?? mt;
  const stride = L.contentH + L.marginTop + L.marginBottom + L.gap;
  const sheetH = stride - L.gap;
  const pageTop = (p: number) => p * stride + (p === 0 ? mt1 : mt);
  const pageBottom = (p: number) => p * stride + sheetH - (p === 0 ? L.firstBottom ?? L.marginBottom : L.marginBottom);
  const pageOf = (y: number) => Math.max(0, Math.floor((y - Math.min(mt, mt1) + 0.75) / stride));
  const EPS = 0.75;

  let shift = 0;
  let p = 0;
  let force = false;
  let maxBottom = 0;
  const brks: Brk[] = [];

  const saved: { shift: number; p: number; n: number; force: boolean; top: number }[] = [];
  const forced = new Set<number>(); // 'sonrakiyle birlikte tut' nedeniyle yeni sayfada başlayacak birimler
  let steps = 0;
  for (let ui = 0; ui < units.length; ui++) {
    const u = units[ui];
    saved[ui] = { shift, p, n: brks.length, force, top: u.natTop + shift };
    const natTop = u.natTop;
    const natBottom = u.natBottom;
    let top = natTop + shift;
    let bottom = natBottom + shift;

    if (u.kind === "break") {
      force = true;
      maxBottom = Math.max(maxBottom, bottom);
      continue;
    }

    p = Math.max(p, pageOf(top));

    const pushBlock = () => {
      const h = Math.round(pageTop(p + 1) - top);
      if (h > 0) {
        brks.push({ kind: u.kind === "row" ? (u.clean ? "gaprow" : "row") : "block", pos: u.kind === "row" ? u.pos : u.breakPos, end: u.end, h });
        shift += h;
        top += h;
        bottom += h;
      }
      p++;
    };

    // Word'ün kaydettiği sayfa başlangıcına birkaç satır farkla ulaşıldıysa Word'e uyulur
    let lim = pageBottom(p);
    let blankOnly = true; // sayfaya sığmayanlar yalnız boş satırsa daha geniş tolerans: boş satır alt boşlukta görünmez
    for (let j = ui; j < units.length && units[j].kind !== "break"; j++) {
      const t = units[j].natTop + shift;
      if (t > lim + (blankOnly ? HINT_BLANK : HINT_OVER)) break;
      if (units[j].hint === 0 && t > lim) { lim = t + 0.5; break; }
      if (units[j].natBottom + shift > lim + EPS && !units[j].empty) blankOnly = false;
    }
    if (u.hint === 0 && !force && top > pageTop(p) + 1 && pageBottom(p) - top <= HINT_UNDER) force = true;

    // keepNext: bu birim yeni sayfaya geçiyorsa ona bağlı önceki birimler de birlikte geçer
    const pullBack = (): boolean => {
      let j = ui;
      while (j > 0 && units[j - 1].keepNext && units[j - 1].kind !== "break" && saved[j - 1].top > pageTop(p) + 1 && saved[j - 1].p === p) j--;
      if (j === ui || forced.has(j) || steps++ > 500) return false;
      if (saved[j].top <= pageTop(p) + 1) return false;
      forced.add(j);
      const st = saved[j];
      shift = st.shift; p = st.p; force = true; brks.length = st.n;
      ui = j - 1;
      return true;
    };
    if (top > lim - 1) { if (pullBack()) continue; pushBlock(); }
    if (force) {
      force = false;
      if (top > pageTop(p) + 1) pushBlock();
    }

    if (bottom <= lim + EPS) {
      maxBottom = Math.max(maxBottom, bottom);
      continue;
    }

    if (u.kind === "row" && u.getCells) {
      // Word gibi: satır sayfaya sığmıyorsa sığan metin satırları kalır, kalanı sonraki sayfaya geçer
      const cells = u.getCells();
      const lim = pageBottom(p);
      const enough = cells.some((c) => c.blocks.some((b) => b.lines.length > 1 || c.blocks.length > 1));
      const firstOk = cells.every((c) => { const l = c.blocks[0]?.lines[0]; return !l || l.bottom + shift <= lim; });
      if (enough && firstOk) {
        const add: Brk[] = [];
        let newBottom = bottom, lastP = p, ok = true;
        for (const c of cells) {
          let extra = 0, cp = p, end = top;
          for (const b of c.blocks) {
            const ls = b.lines.length ? b.lines : [{ top: b.top, bottom: b.bottom, vTop: 0, vBottom: 0, left: 0 } as Line];
            for (let k = 0; k < ls.length; k++) {
              if (ls[k].bottom + shift + extra > pageBottom(cp) + EPS) {
                const h = Math.round(pageTop(cp + 1) - (ls[k].top + shift + extra));
                if (h <= 0) { ok = false; break; }
                const at = k === 0 ? b.pos : posAt({ ...u, pos: b.pos, end: b.end }, ls[k]);
                if (at === null || at < b.pos || at >= b.end) { ok = false; break; }
                add.push({ kind: k === 0 ? "block" : "inline", pos: at, end: at, h });
                extra += h;
                cp++;
              }
              end = ls[k].bottom + shift + extra;
            }
            if (!ok) break;
          }
          newBottom = Math.max(newBottom, end + c.padBottom);
          lastP = Math.max(lastP, cp);
          if (!ok) break;
        }
        if (ok && add.length) {
          brks.push({ kind: "split", pos: u.pos, end: u.end, h: 0 }, ...add);
          shift += newBottom - bottom;
          p = lastP;
          maxBottom = Math.max(maxBottom, newBottom);
          continue;
        }
      }
    }

    const lines = u.kind === "text" && !u.keepLines && u.getLines ? u.getLines() : [];
    if (u.kind !== "text" || lines.length < 2) {
      // bölünemeyen birim: sığıyorsa bir sonraki sayfaya it, sayfadan büyükse taşmasına izin ver
      if (bottom - top <= L.contentH && top > pageTop(p) + 1) { if (pullBack()) continue; pushBlock(); }
      else p = Math.max(p, pageOf(bottom - 2));
      maxBottom = Math.max(maxBottom, bottom);
      continue;
    }

    // satır düzeyinde bölme
    const n = lines.length;
    const edge = (i: number) => (i === 0 ? natTop : i === n ? natBottom : (lines[i - 1].bottom + lines[i].top) / 2);
    let k0 = 0;
    let lastSplitPos = u.pos;
    let guard = 0;
    let pulled = false;
    while (guard++ < 400) {
      let kk = -1;
      for (let i = k0; i < n; i++) {
        if (edge(i + 1) + shift > pageBottom(p) + EPS) {
          kk = i;
          break;
        }
      }
      if (kk < 0) break;
      const atTop = edge(k0) + shift <= pageTop(p) + 1;
      let s = kk;
      let hinted = false;
      if (u.hint && !atTop) {
        // paragraf ortasında Word'ün böldüğü satır, bizimkinden en çok 3 satır farklıysa
        let best = -1;
        for (let i = Math.max(k0 + 1, kk - 3); i <= Math.min(n - 1, kk + 2) && (i <= kk || edge(i) + shift <= pageBottom(p) + HINT_OVER); i++) {
          const q = posAt(u, lines[i]);
          if (q !== null && Math.abs(q - (u.pos + 1 + u.hint)) <= 12) best = i;
        }
        if (best > 0) { s = best; hinted = true; }
      }
      if (!hinted && n - k0 >= 4 && !atTop) {
        if (s - k0 < 2) s = k0;
        else if (n - s < 2) {
          s = n - 2;
          if (s - k0 < 2) s = k0;
        }
      }
      if (atTop && s <= k0) s = Math.max(kk, k0 + 1);
      if (s >= n) break;

      if (s === k0) {
        // tüm kalan kısım bir sonraki sayfaya
        if (k0 === 0 && pullBack()) { pulled = true; break; }
        const h = Math.round(pageTop(p + 1) - (edge(k0) + shift));
        if (h > 0) {
          if (k0 === 0) brks.push({ kind: "block", pos: u.breakPos, end: u.end, h });
          else break;
          shift += h;
        }
        p++;
        continue;
      }
      const pos = posAt(u, lines[s]);
      if (pos === null || pos <= lastSplitPos || pos >= u.end - 1) break; // güvenli bölünemedi: taşmaya izin ver
      const h = Math.round(pageTop(p + 1) - (edge(s) + shift));
      if (h <= 0) break;
      brks.push({ kind: "inline", pos, end: pos, h });
      lastSplitPos = pos;
      shift += h;
      p++;
      k0 = s;
    }
    if (pulled) continue;
    maxBottom = Math.max(maxBottom, natBottom + shift);
  }

  const pages = Math.max(p + 1, pageOf(maxBottom - 2) + 1, 1);
  const sig = brks.map((b) => `${b.kind[0]}${b.pos}:${b.h}`).join("|") + "#" + pages;
  return { brks, pages, sig };
}

const rowHint = (row: any) => { let h = false; row.forEach((c: any) => { if (c.firstChild?.attrs?.wbreak === 0) h = true; }); return h; };

function computePlan(view: any, L: PageLayout): Plan | null {
  const root = view.dom as HTMLElement;
  root.classList.add("aw-measuring");
  try {
    const units = collect(view);
    if (!units.length) return EMPTY;
    const base = root.getBoundingClientRect().top;
    const k = L.scale || 1;
    const g: GUnit[] = units.map((u) => {
      const r = u.el.getBoundingClientRect();
      return {
        kind: u.kind,
        natTop: (r.top - base) / k,
        natBottom: (r.bottom - base) / k,
        pos: u.pos,
        end: u.end,
        breakPos: u.breakPos,
        keepNext: u.keepNext,
        empty: u.kind === "text" && !!u.node && u.node.content.size === 0,
        hint: u.kind === "row" ? (rowHint(u.node) ? 0 : undefined) : u.node?.attrs?.wbreak ?? undefined,
        keepLines: !!u.node?.attrs?.keepLines,
        clean: u.clean,
        getCells: u.splittable
          ? () => {
              const cells: any[] = [];
              const rowTop = u.el.getBoundingClientRect().top;
              u.node.forEach((c: any, off: number) => {
                const cpos = u.pos + 1 + off;
                const cel = view.nodeDOM(cpos) as HTMLElement;
                const cs = getComputedStyle(cel);
                const blocks: any[] = [];
                const visit = (n: any, at: number) => {
                  if (n.isTextblock || n.isAtom) {
                    const el = view.nodeDOM(at) as HTMLElement;
                    const q = el.getBoundingClientRect();
                    blocks.push({ pos: at, end: at + n.nodeSize, top: (q.top - base) / k, bottom: (q.bottom - base) / k, lines: n.isTextblock ? getLines(el, base, k) : [] });
                  } else n.forEach((x: any, o: number) => visit(x, at + 1 + o));
                };
                c.forEach((x: any, o: number) => visit(x, cpos + 1 + o));
                // dikey ortalı/alta dayalı hücre bölününce üste dayanır: ölçümü ona göre kaydır
                const dy = blocks.length ? blocks[0].top - ((rowTop - base) / k + parseFloat(cs.paddingTop)) : 0;
                if (dy > 1) for (const b of blocks) { b.top -= dy; b.bottom -= dy; for (const l of b.lines) { l.top -= dy; l.bottom -= dy; } }
                cells.push({ padBottom: parseFloat(cs.paddingBottom) || 0, blocks });
              });
              return cells;
            }
          : undefined,
        getLines: u.kind === "text" ? () => getLines(u.el, base, k) : undefined,
      };
    });
    return layoutPlan(g, L, (_u, line) => {
      const hit = view.posAtCoords({ left: line.left + 1, top: (line.vTop + line.vBottom) / 2 });
      return hit ? hit.pos : null;
    });
  } finally {
    root.classList.remove("aw-measuring");
  }
}

export const Pagination = Extension.create({
  name: "pagination",
  addStorage() {
    return {
      layout: null as PageLayout | null,
      onPages: null as ((n: number) => void) | null,
      refresh: (() => {}) as () => void,
      pages: 1,
    };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        key: paginationKey,
        state: {
          init: () => ({ plan: EMPTY, deco: DecorationSet.empty }),
          apply(tr, value) {
            const meta = tr.getMeta(paginationKey) as Plan | undefined;
            if (meta) return { plan: meta, deco: buildDeco(tr.doc, meta) };
            if (tr.docChanged) return { plan: value.plan, deco: value.deco.map(tr.mapping, tr.doc) };
            return value;
          },
        },
        props: {
          decorations(state) {
            return paginationKey.getState(state)?.deco;
          },
        },
        view(view) {
          let raf = 0;
          let guard = 0;
          const run = () => {
            raf = 0;
            const L = storage.layout as PageLayout | null;
            if (!L || !view.dom.isConnected) return;
            let plan: Plan | null = null;
            try {
              plan = computePlan(view, L);
            } catch (e) {
              console.error("Sayfalama hatası", e);
              return;
            }
            if (!plan) return;
            if (storage.pages !== plan.pages) {
              storage.pages = plan.pages;
              storage.onPages?.(plan.pages);
            }
            const cur = paginationKey.getState(view.state)?.plan;
            if (!cur || cur.sig !== plan.sig) {
              if (++guard > 8) return; // olası titreşim: dur
              view.dispatch(view.state.tr.setMeta(paginationKey, plan).setMeta("addToHistory", false).setMeta("aw-skip", true));
            } else guard = 0;
          };
          const schedule = () => {
            if (!raf) raf = requestAnimationFrame(run);
          };
          storage.refresh = () => {
            guard = 0;
            schedule();
          };
          const onResize = () => schedule();
          window.addEventListener("resize", onResize);
          view.dom.addEventListener("load", onResize, true);
          (document as any).fonts?.ready?.then(schedule);
          schedule();
          return {
            update(v, prev) {
              if (v.state.doc !== prev.doc) guard = 0;
              schedule();
            },
            destroy() {
              if (raf) cancelAnimationFrame(raf);
              window.removeEventListener("resize", onResize);
              view.dom.removeEventListener("load", onResize, true);
            },
          };
        },
      }),
    ];
  },
});
